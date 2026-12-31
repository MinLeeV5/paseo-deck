import { focusOpenDeck, workspaceBadgeLabel } from "./workspace-join";
import { bridgeInfoRpc } from "../shared/bridge";
import { installWorkspaceRowButton, workspaceLocks } from "./web";
import { workspaceLabel } from "./directory";
import {
  useNewWorkspace,
  type PluginButtonRegistration,
  type PluginClientContext,
  type PluginComposerItemProps,
  type PluginNewWorkspaceItemProps,
  type PluginWorkspaceRowBadgeItemProps,
} from "@getpaseo/plugin/client";
import * as PluginUi from "@getpaseo/plugin/client/ui";
import {
  useEffect,
  useSyncExternalStore,
  useState,
  type ComponentType,
} from "react";
import { Platform } from "react-native";
import {
  MAX_SPLITS,
  removeWorkspaceTabs,
  type DeckDestination,
} from "../shared/model";
import { DeckIcon } from "./deck-icon";
import { isAgentInDeck } from "./deck-entry";
import { createWorkspaceAutoTitles } from "./workspace-auto-title";
import type { PaseoAgent, PaseoWorkspace } from "./paseo-types";
import {
  editBoard,
  joinAgentToDeck,
  readBoardSnapshot,
  rememberBoardFocus,
  subscribeBoardSnapshot,
  workspaceFor,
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
    Platform.OS !== "web" &&
    !canObserveComposer &&
    !canAddPill &&
    !canAddNewWorkspace &&
    !canAddBadge &&
    !canAddCommandCenter
  )
    return { connect: () => {}, dispose: () => {} };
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
  let latestWorkspaceRequest = "";
  const joinWorkspace = async (
    host: string,
    workspaceId: string,
    name: string,
    waitForCreation = false,
  ) => {
    const request = requestId();
    latestWorkspaceRequest = request;
    for (let n = 0; ; n++) {
      if (
        stopped ||
        host !== hostId ||
        (waitForCreation && !workspaces.has(workspaceId))
      )
        return;
      let groupId: string;
      try {
        groupId = await workspaceFor(host).join(workspaceId, name);
      } catch (error) {
        if (
          !waitForCreation ||
          n === 11 ||
          !(error instanceof Error) ||
          !/尚未就绪|正在连接/.test(error.message)
        )
          throw error;
        await new Promise((resolve) => setTimeout(resolve, 350));
        continue;
      }
      if (stopped || host !== hostId || request !== latestWorkspaceRequest)
        return;
      const binding = readBoardSnapshot(host).groups.find(
        (g) => g.id === groupId,
      )?.binding;
      if (binding?.workspaceId !== workspaceId) return;
      rememberBoardFocus(host, groupId);
      if (focusOpenDeck(host, binding.id)) return;
      client.openScreen({
        screenId: "main",
        params: { bindingId: binding.id, request },
      });
      return;
    }
  };
  const requestWorkspace = async (
    host: string,
    workspaceId: string,
    fallbackName?: string,
  ) => {
    if (stopped || host !== hostId) return;
    const workspace = workspaces.get(workspaceId);
    try {
      await joinWorkspace(
        host,
        workspaceId,
        workspace ? workspaceLabel(workspace) : (fallbackName ?? workspaceId),
      );
    } catch (error) {
      if (!stopped) notifyError(error);
    }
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
    (workspace) => {
      if (hostId)
        return joinWorkspace(
          hostId,
          workspace.id,
          workspaceLabel(workspace),
          true,
        );
    },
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
    function AddWorkspace({ workspaceId }: { workspaceId: string }) {
      const bound = useSyncExternalStore(subscribeBoardSnapshot, () =>
        readBoardSnapshot(id).groups.some(
          (g) => g.binding?.workspaceId === workspaceId,
        ),
      );
      const [busy, setBusy] = useState(false);
      if (bound || stopped) return null;
      const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
      const label = "将工作区加入 Deck";
      return (
        <button
          type="button"
          data-paseo-deck-join={workspaceId}
          aria-label={label}
          title={label}
          disabled={busy}
          onPointerDown={stop}
          onMouseDown={stop}
          onPointerUp={stop}
          onKeyDown={stop}
          onKeyUp={stop}
          onClick={(event) => {
            stop(event);
            setBusy(true);
            void requestWorkspace(id, workspaceId).finally(() =>
              setBusy(false),
            );
          }}
        >
          <DeckIcon size={18} color="currentColor" />
        </button>
      );
    }
    if (Platform.OS === "web")
      cleanups.push(
        installWorkspaceRowButton(id, AddWorkspace, () =>
          client.rpc(bridgeInfoRpc, {}),
        ),
      );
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
      const old = workspaces.get(workspace.id);
      if (
        old?.syncSeq !== undefined &&
        workspace.syncSeq !== undefined &&
        workspace.syncSeq < old.syncSeq
      )
        return;
      workspaces.set(workspace.id, workspace);
      const b = readBoardSnapshot(id).groups.find(
        (g) => g.binding?.workspaceId === workspace.id,
      )?.binding;
      const name = workspaceLabel(workspace);
      if (b && b.name !== name)
        editBoard(id, (current) => ({
          ...current,
          groups: current.groups.map((g) =>
            g.binding?.id === b.id
              ? { ...g, binding: { ...g.binding, name } }
              : g,
          ),
        }));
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
              void client.paseo.workspaces
                .ref(workspaceId)
                .refresh()
                .then((latest) => {
                  if (!stopped && hostId === id && latest === null)
                    editBoard(id, (current) =>
                      removeWorkspaceTabs(current, id, workspaceId, {
                        keepEmptyGroups:
                          readDeckSettings(id).emptySplitBehavior === "keep",
                      }),
                    );
                })
                .catch(() => {
                  /* A failed query is not a deletion. */
                });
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
          ...(Platform.OS === "web"
            ? [{ value: "workspace", label: "整个工作区（独立分屏）" }]
            : []),
        ]}
        onValueChange={async ({ value }) => {
          if (value === "workspace") {
            const groups = readBoardSnapshot(host.id).groups;
            if (!workspaceLocks())
              throw new Error("此设备不支持实时绑定，可选择仅加入首个 Agent。");
            if (
              groups.length >= MAX_SPLITS &&
              !groups.some((g) => !g.binding && !g.tabIds.length)
            )
              throw new Error("请先腾出一个自由分屏");
          }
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
    const toast = useToast();
    useEffect(() => {
      notifyError = (error) =>
        toast.error(error instanceof Error ? error.message : String(error));
      ensureHost(host.id);
    }, [host.id, toast]);
    const board = useSyncExternalStore(
      subscribeBoardSnapshot,
      () => readBoardSnapshot(host.id),
      () => readBoardSnapshot(host.id),
    );
    const label = workspaceBadgeLabel(board, host.id, workspaceId);
    return label ? (
      <WorkspaceRowBadge
        icon={DeckIcon}
        label={label}
        accessibilityLabel={label}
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
  if (canAddCommandCenter && Platform.OS === "web") {
    cleanups.push(
      client.addCommandCenterItem({
        id: "add-workspace-to-deck",
        title: "将当前工作区加入 Deck",
        icon: DeckIcon,
        context: "workspace",
        onSelect({ workspace }) {
          ensureHost(workspace.hostId);
          void requestWorkspace(
            workspace.hostId,
            workspace.id,
            workspace.title ?? workspace.name,
          );
        },
      }),
    );
  }
  return {
    connect: ensureHost,
    dispose() {
      stopped = true;
      for (const cleanup of cleanups.reverse()) cleanup();
      for (const release of releases) void release().catch(console.error);
    },
  };
}
