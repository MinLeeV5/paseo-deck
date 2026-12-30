import {
  useNewWorkspace,
  type PluginButtonRegistration,
  type PluginClientContext,
  type PluginComposerItemProps,
  type PluginNewWorkspaceItemProps,
  type PluginWorkspaceRowBadgeItemProps,
} from "@getpaseo/plugin/client";
import * as PluginUi from "@getpaseo/plugin/client/ui";
import { useEffect, useSyncExternalStore, type ComponentType } from "react";
import {
  MAX_SPLITS,
  removeWorkspaceTabs,
  type DeckDestination,
} from "../shared/model";
import { DeckIcon } from "./deck-icon";
import { isAgentInDeck, workspaceDeckGroups } from "./deck-entry";
import { createWorkspaceAutoTitles } from "./workspace-auto-title";
import type { PaseoAgent, PaseoWorkspace } from "./paseo-types";
import {
  editBoard,
  joinAgentToDeck,
  readBoardSnapshot,
  subscribeBoardSnapshot,
} from "./board-state";
import {
  NATIVE_DECK_JOIN,
  createNativeWorkspaceJoins,
  readNativeDeckJoin,
} from "./native-entry-state";

import { readDeckSettings, subscribeDeckSettings } from "./settings-state";

const { Select, WorkspaceRowBadge, useToast } = PluginUi;
type ComposerPillItemProps = {
  host: { id: string; label?: string };
  workspaceId: string;
  agentId: string;
};
type ComposerPillItemClient = PluginClientContext & {
  addComposerPillItem?: (contribution: {
    id: string;
    title: string;
    Component: ComponentType<ComposerPillItemProps>;
  }) => () => void;
};
const ComposerPill = (
  PluginUi as typeof PluginUi & {
    ComposerPill?: ComponentType<{
      icon: unknown;
      label: string;
      title?: string;
      onPress(): void | Promise<void>;
    }>;
  }
).ComposerPill;

const requestId = () =>
  `native-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function installNativeDeckEntries(
  client: PluginClientContext,
  connectBoard: (hostId: string) => void,
  connectSettings?: (hostId: string) => void,
) {
  const canObserveComposer = typeof client.addComposerItem === "function";
  const addComposerPillItem = (client as ComposerPillItemClient)
    .addComposerPillItem;
  const canAddDeclarativePill =
    typeof addComposerPillItem === "function" &&
    typeof ComposerPill === "function";
  const useImperativePills =
    typeof client.addComposerPill === "function" && !canAddDeclarativePill;
  const canAddPill =
    typeof client.addComposerPill === "function" || canAddDeclarativePill;
  const canAddNewWorkspace =
    typeof client.addNewWorkspaceItem === "function" &&
    typeof useNewWorkspace === "function" &&
    typeof Select === "function";
  const canAddBadge =
    typeof client.addWorkspaceRowBadgeItem === "function" &&
    Boolean(WorkspaceRowBadge);
  const canAddCommandCenter = typeof client.addCommandCenterItem === "function";
  if (
    !canObserveComposer &&
    !canAddPill &&
    !canAddNewWorkspace &&
    !canAddBadge &&
    !canAddCommandCenter
  )
    return () => {};
  const clientId = requestId();
  const cleanups: (() => void)[] = [];
  const releases: (() => Promise<void>)[] = [];
  const agents = new Map<string, PaseoAgent>();
  const workspaces = new Map<string, PaseoWorkspace>();
  const agentButtons = new Map<
    string,
    {
      workspaceId: string;
      visible: boolean;
      registration: PluginButtonRegistration;
    }
  >();
  const removeAgentButton = (agentId: string) => {
    agentButtons.get(agentId)?.registration.remove();
    agentButtons.delete(agentId);
  };
  cleanups.push(() => {
    for (const agentId of agentButtons.keys()) removeAgentButton(agentId);
  });
  let hostId: string | undefined,
    stopped = false;
  let notifyError = (error: unknown) =>
    console.error("[Paseo Deck native join]", error);
  let notifyInfo = (_message: string) => {};
  const join = (
    agent: Pick<PaseoAgent, "id" | "workspaceId" | "title">,
    destination: DeckDestination,
    open: boolean,
  ) => {
    if (!hostId || !agent.workspaceId)
      throw new Error("此 Agent 尚未关联 workspace。");
    const workspace = workspaces.get(agent.workspaceId);
    const paneId = joinAgentToDeck({
      serverId: hostId,
      workspaceId: agent.workspaceId,
      agentId: agent.id,
      title: agent.title ?? "未命名 Agent",
      workspaceName: workspace
        ? `${workspace.projectCustomName ?? workspace.projectDisplayName} / ${workspace.title ?? workspace.name}`
        : agent.workspaceId,
      destination,
    });
    if (open)
      client.openScreen({
        screenId: "main",
        params: { tabId: paneId, request: requestId() },
      });
  };
  const syncAgentButton = (agent: PaseoAgent) => {
    if (!hostId || !useImperativePills) return;
    if (!agent.workspaceId || agent.archivedAt || agent.background) {
      removeAgentButton(agent.id);
      return;
    }
    const visible = !isAgentInDeck(readBoardSnapshot(hostId), hostId, agent.id);
    const existing = agentButtons.get(agent.id);
    if (existing?.workspaceId === agent.workspaceId) {
      if (existing.visible !== visible) {
        existing.visible = visible;
        existing.registration.update({ visible });
      }
      return;
    }
    removeAgentButton(agent.id);
    agentButtons.set(agent.id, {
      workspaceId: agent.workspaceId,
      visible,
      registration: client.addComposerPill({
        id: "join-deck",
        workspaceId: agent.workspaceId,
        agentId: agent.id,
        button: {
          title: "加入 Deck",
          icon: DeckIcon,
          visible,
          behavior: {
            kind: "action",
            onPress() {
              const current = agents.get(agent.id);
              if (!current || !hostId) return;
              const prefs = readDeckSettings(hostId);
              const shouldSwitch = prefs.nativeJoinBehavior === "switch";
              try {
                join(current, prefs.nativeJoinDestination, shouldSwitch);
                if (!shouldSwitch) notifyInfo("已加入 Paseo Deck");
              } catch (error) {
                notifyError(error);
              }
            },
          },
        },
      }),
    });
  };
  const automatic = createNativeWorkspaceJoins(
    clientId,
    (agent, _workspace, destination) => join(agent, destination, false),
    (error) =>
      notifyError(
        new Error(
          `加入 Deck 失败：${error instanceof Error ? error.message : String(error)}。可通过命令中心重试。`,
        ),
      ),
  );
  const automaticTitles = createWorkspaceAutoTitles(
    (id) => client.paseo.workspaces.ref(id),
    (id) =>
      !!hostId &&
      readBoardSnapshot(hostId).panes.some(
        (pane) => pane.serverId === hostId && pane.workspaceId === id,
      ),
    (error) => console.error("[Paseo Deck workspace title]", error),
    () => !!hostId && readDeckSettings(hostId).autoTitleUnnamedWorkspaces,
  );
  cleanups.push(() => automaticTitles.dispose());
  cleanups.push(subscribeDeckSettings(() => automaticTitles.board()));
  const ensureHost = (id: string) => {
    if (stopped || hostId) return;
    hostId = id;
    connectSettings?.(id);
    connectBoard(id);
    const applyAgent = (agent: PaseoAgent) => {
      if (stopped) return;
      const previous = agents.get(agent.id);
      if (previous && previous.updatedAt > agent.updatedAt) return;
      agents.set(agent.id, agent);
      automatic.agent(agent);
      automaticTitles.agent(agent);
      syncAgentButton(agent);
    };
    const applyWorkspace = (workspace: PaseoWorkspace) => {
      if (stopped) return;
      workspaces.set(workspace.id, workspace);
      automatic.workspace(workspace);
      automaticTitles.workspace(workspace);
    };
    cleanups.push(
      client.paseo.agents.subscribe((update) => {
        if (update.kind === "upsert") applyAgent(update.agent);
        else if (update.kind === "remove") {
          agents.delete(update.agentId);
          removeAgentButton(update.agentId);
          automatic.removeAgent(update.agentId);
          automaticTitles.removeAgent(update.agentId);
        }
      }),
    );
    cleanups.push(
      client.paseo.workspaces.subscribe((update) => {
        if (update.kind === "upsert") applyWorkspace(update.workspace);
        else if (update.kind === "remove") {
          workspaces.delete(update.id);
          automatic.removeWorkspace(update.id);
          automaticTitles.removeWorkspace(update.id);
        }
      }),
    );
    cleanups.push(
      subscribeBoardSnapshot(() => {
        for (const agent of agents.values()) syncAgentButton(agent);
        automaticTitles.board();
      }),
    );
    void client.paseo.agents
      .list({ page: { limit: 200 }, subscribe: {} })
      .then((result) => {
        if (result.subscription) {
          if (stopped) {
            void result.subscription.release().catch(console.error);
            return;
          }
          releases.push(() => result.subscription!.release());
          cleanups.push(
            result.subscription.subscribe({
              snapshot: ({ entries }) => {
                for (const { agent } of entries) applyAgent(agent);
              },
              update: () => {},
            }),
          );
        }
        for (const { agent } of result.entries) applyAgent(agent);
      })
      .catch((error) => {
        if (!stopped) notifyError(error);
      });
    void client.paseo.workspaces
      .list({
        filter: { includeBackground: true },
        page: { limit: 200 },
        subscribe: {},
      })
      .then((result) => {
        if (stopped) {
          void result.subscription.release().catch(console.error);
          return;
        }
        releases.push(() => result.subscription.release());
        cleanups.push(
          result.subscription.subscribe({
            snapshot: ({ entries }) => {
              for (const workspace of entries) applyWorkspace(workspace);
              automaticTitles.retry();
            },
            update: (message) => {
              if (
                message.type !== "workspace_update" ||
                message.payload.kind !== "remove"
              )
                return;
              const workspaceId = message.payload.id;
              try {
                editBoard(id, (current) =>
                  removeWorkspaceTabs(current, id, workspaceId),
                );
              } catch (error) {
                notifyError(error);
              }
            },
          }),
        );
        for (const workspace of result.entries) applyWorkspace(workspace);
      })
      .catch((error) => {
        if (!stopped) notifyError(error);
      });
  };
  function JoinDeckPill({ host, workspaceId, agentId }: ComposerPillItemProps) {
    const toast = useToast();
    const board = useSyncExternalStore(
      subscribeBoardSnapshot,
      () => readBoardSnapshot(host.id),
      () => readBoardSnapshot(host.id),
    );
    useEffect(() => {
      notifyError = (error) =>
        toast.error(error instanceof Error ? error.message : String(error));
      notifyInfo = (message) => toast.show(message, { variant: "success" });
      ensureHost(host.id);
    }, [host.id, toast]);
    if (!workspaceId || !agentId || isAgentInDeck(board, host.id, agentId))
      return null;
    if (!ComposerPill) return null;
    return (
      <ComposerPill
        icon={DeckIcon}
        label="加入 Deck"
        title="加入 Deck"
        onPress={() => {
          const current: Pick<PaseoAgent, "id" | "workspaceId" | "title"> =
            agents.get(agentId) ?? {
              id: agentId,
              workspaceId,
              title: null,
            };
          const prefs = readDeckSettings(host.id);
          const shouldSwitch = prefs.nativeJoinBehavior === "switch";
          try {
            join(current, prefs.nativeJoinDestination, shouldSwitch);
            if (!shouldSwitch) notifyInfo("已加入 Paseo Deck");
          } catch (error) {
            notifyError(error);
          }
        }}
      />
    );
  }
  function ObserveNativeHost({ host }: PluginComposerItemProps) {
    const toast = useToast();
    useEffect(() => {
      notifyError = (error) =>
        toast.error(error instanceof Error ? error.message : String(error));
      notifyInfo = (message) => toast.show(message, { variant: "success" });
      ensureHost(host.id);
    }, [host.id, toast]);
    return null;
  }
  function NewWorkspaceDeck({ host }: PluginNewWorkspaceItemProps) {
    const setup = useNewWorkspace();
    const toast = useToast();
    useEffect(() => {
      notifyError = (error) =>
        toast.error(error instanceof Error ? error.message : String(error));
      ensureHost(host.id);
    }, [host.id, toast]);
    const marker = readNativeDeckJoin(setup.metadata);
    return (
      <Select
        title="Deck"
        icon={DeckIcon}
        value={marker?.clientId === clientId ? marker.destination : "none"}
        options={[
          { value: "none", label: "不添加" },
          { value: "auto", label: "自动分配分屏" },
          { value: "current", label: "添加到当前分屏" },
          { value: "new", label: "添加到新分屏" },
        ]}
        onValueChange={async ({ value }) => {
          if (
            value === "new" &&
            readBoardSnapshot(host.id).groups.length >= MAX_SPLITS
          )
            throw new Error("Deck 已达到 8 个分屏，请选择自动或当前分屏。");
          await setup.setMetadata({
            [NATIVE_DECK_JOIN]:
              value === "none"
                ? null
                : { clientId, requestId: requestId(), destination: value },
          });
        }}
      />
    );
  }
  function DeckBadge({ host, workspaceId }: PluginWorkspaceRowBadgeItemProps) {
    useEffect(() => ensureHost(host.id), [host.id]);
    const board = useSyncExternalStore(
      subscribeBoardSnapshot,
      () => readBoardSnapshot(host.id),
      () => readBoardSnapshot(host.id),
    );
    const groups = workspaceDeckGroups(board, host.id, workspaceId);
    return groups.length ? (
      <WorkspaceRowBadge
        icon={DeckIcon}
        label={`Deck ${groups.join(", ")}`}
        accessibilityLabel={`已加入 Deck，位于分屏 ${groups.join("、")}`}
      />
    ) : null;
  }
  if (canAddDeclarativePill) {
    cleanups.push(
      addComposerPillItem!({
        id: "join-deck",
        title: "加入 Deck",
        Component: JoinDeckPill,
      }),
    );
  }
  // Render nothing in the toolbar: observing the native host must not take up space.
  if (canObserveComposer) {
    cleanups.push(
      client.addComposerItem({
        id: "deck-native-host",
        Component: ObserveNativeHost,
      }),
    );
  }
  if (canAddNewWorkspace) {
    cleanups.push(
      client.addNewWorkspaceItem({
        id: "deck-destination",
        Component: NewWorkspaceDeck,
      }),
    );
  }
  if (canAddBadge) {
    cleanups.push(
      client.addWorkspaceRowBadgeItem({
        id: "deck-membership",
        title: "Deck 分屏位置",
        icon: DeckIcon,
        Component: DeckBadge,
      }),
    );
  }
  if (canAddCommandCenter) {
    cleanups.push(
      client.addCommandCenterItem({
        id: "add-agent-to-deck",
        title: "将当前 Agent 加入 Deck",
        icon: DeckIcon,
        context: "agent",
        onSelect({ agent }) {
          ensureHost(agent.hostId);
          const prefs = readDeckSettings(agent.hostId);
          const shouldSwitch = prefs.nativeJoinBehavior === "switch";
          try {
            join(
              {
                id: agent.id,
                workspaceId: agent.workspaceId,
                title: agent.title,
              },
              prefs.nativeJoinDestination,
              shouldSwitch,
            );
            if (!shouldSwitch) notifyInfo("已加入 Paseo Deck");
          } catch (error) {
            notifyError(error);
          }
        },
      }),
    );
  }
  return () => {
    stopped = true;
    for (const cleanup of cleanups.reverse()) cleanup();
    for (const release of releases) void release().catch(console.error);
  };
}
