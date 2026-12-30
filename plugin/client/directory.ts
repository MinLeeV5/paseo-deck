import { usePaseo } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { NativeBridge } from "./native-types";
import { sameAgentDirectoryEntry } from "./agent-picker";
import type {
  PaseoAgent,
  PaseoProject,
  PaseoWorkspace,
  PaseoTerminal,
} from "./paseo-types";

export type Directory = {
  workspaces: PaseoWorkspace[];
  projects: PaseoProject[];
  agents: PaseoAgent[];
  terminals: (PaseoTerminal & { title?: string | null })[];
};
export const directoryKey = (hostId: string) => ["split-directory-v2", hostId];
export const workspaceLabel = (workspace: PaseoWorkspace) =>
  `${workspace.projectCustomName ?? workspace.projectDisplayName} / ${workspace.title ?? workspace.name}`;
export const isRunning = (agent: Pick<PaseoAgent, "status">) =>
  agent.status === "running" || agent.status === "initializing";
export function useDirectory(
  hostId: string,
  active: boolean,
  pickerOpen: boolean,
  bridge?: NativeBridge,
  usePublicApi = false,
) {
  const paseo = usePaseo();
  const cache = useQueryClient();
  const key = directoryKey(hostId);
  const latest = useRef(new Map<string, PaseoAgent | null>());
  const latestWorkspaces = useRef(new Map<string, PaseoWorkspace>());
  const query = useQuery({
    queryKey: key,
    queryFn: async (): Promise<Directory> => {
      // The public terminal projection omits the user-assigned title.
      // Borrow the host client so renamed tabs also restore their native title.
      const client = bridge?.getHostRuntimeStore().getClient(hostId);
      const [workspaces, projects, agents, terminals] = await Promise.all([
        paseo.workspaces.list({ page: { limit: 200 } }),
        paseo.projects.list(),
        paseo.agents.list({ page: { limit: 200 } }),
        client
          ? client.listTerminals().then((result) => result.terminals)
          : paseo.terminals.list().then((result) => result.entries),
      ]);
      return {
        workspaces: workspaces.entries.map((workspace) => {
          const observed = latestWorkspaces.current.get(workspace.id);
          return observed?.syncSeq !== undefined &&
            workspace.syncSeq !== undefined &&
            observed.syncSeq > workspace.syncSeq
            ? observed
            : workspace;
        }),
        projects: projects.projects,
        agents: agents.entries.flatMap(({ agent }) => {
          const update = latest.current.get(agent.id);
          if (update === null) return [];
          const current =
            update && update.updatedAt >= agent.updatedAt ? update : agent;
          return current.archivedAt ? [] : [current];
        }),
        terminals,
      };
    },
    enabled: active && (usePublicApi || Boolean(bridge)),
    staleTime: 15000,
    refetchInterval: pickerOpen && active ? 15000 : false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let release: (() => Promise<void>) | undefined;
    let removeSnapshot: (() => void) | undefined;
    const apply = (workspace: PaseoWorkspace) => {
      latestWorkspaces.current.set(workspace.id, workspace);
      cache.setQueryData<Directory>(directoryKey(hostId), (current) => {
        if (!current) return;
        const old = current.workspaces.find(
          (value) => value.id === workspace.id,
        );
        if (
          old &&
          old.name === workspace.name &&
          old.title === workspace.title &&
          old.workspaceDirectory === workspace.workspaceDirectory &&
          old.projectDisplayName === workspace.projectDisplayName &&
          old.projectRootPath === workspace.projectRootPath &&
          old.projectCustomName === workspace.projectCustomName &&
          old.projectCustomIconRevision ===
            workspace.projectCustomIconRevision &&
          old.activityAt === workspace.activityAt &&
          old.lastUserMessageAt === workspace.lastUserMessageAt &&
          old.createdAt === workspace.createdAt &&
          old.status === workspace.status &&
          old.internal === workspace.internal &&
          old.background === workspace.background &&
          old.archivingAt === workspace.archivingAt &&
          JSON.stringify(old.scripts) === JSON.stringify(workspace.scripts)
        )
          // Returning the existing value still publishes a React Query write.
          return;
        return {
          ...current,
          workspaces: old
            ? current.workspaces.map((value) =>
                value.id === workspace.id ? workspace : value,
              )
            : [...current.workspaces, workspace].slice(0, 200),
        };
      });
    };
    const removeListener = paseo.workspaces.subscribe((update) => {
      if (update.kind === "upsert") apply(update.workspace);
      else if (update.kind === "remove") {
        latestWorkspaces.current.delete(update.id);
        cache.setQueryData<Directory>(
          directoryKey(hostId),
          (current) =>
            current && {
              ...current,
              workspaces: current.workspaces.filter(
                (workspace) => workspace.id !== update.id,
              ),
            },
        );
      }
    });
    void paseo.workspaces
      .list({ page: { limit: 200 }, subscribe: {} })
      .then((result) => {
        release = () => result.subscription.release();
        if (stopped) {
          void release().catch(console.error);
          return;
        }
        removeSnapshot = result.subscription.subscribe({
          snapshot: (snapshot) => {
            for (const workspace of snapshot.entries) apply(workspace);
          },
          update: (message) => {
            if (
              message.type === "workspace_update" &&
              message.payload.kind === "upsert"
            )
              apply(message.payload.workspace);
          },
        });
      })
      .catch((error) => {
        if (!stopped) console.error("[Paseo Deck workspace directory]", error);
      });
    return () => {
      stopped = true;
      removeListener();
      removeSnapshot?.();
      void release?.().catch(console.error);
      latestWorkspaces.current.clear();
    };
  }, [paseo, cache, hostId, active]);
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let release: (() => Promise<void>) | undefined;
    let removeSnapshot: (() => void) | undefined;
    const controller = new AbortController();
    const remove = (agentId: string) => {
      latest.current.delete(agentId);
      latest.current.set(agentId, null);
      cache.setQueryData<Directory>(
        directoryKey(hostId),
        (current) =>
          current && {
            ...current,
            agents: current.agents.filter((agent) => agent.id !== agentId),
          },
      );
    };
    const apply = (agent: PaseoAgent) => {
      if (agent.archivedAt) {
        remove(agent.id);
        return;
      }
      latest.current.delete(agent.id);
      latest.current.set(agent.id, agent);
      if (latest.current.size > 200)
        latest.current.delete(latest.current.keys().next().value!);
      cache.setQueryData<Directory>(
        ["split-directory-v2", hostId],
        (current) => {
          if (!current) return;
          const previous = current.agents.find((item) => item.id === agent.id);
          // Streaming metadata does not rebuild every Tab. Only visible directory
          // fields and lifecycle changes need to update this lightweight cache.
          if (previous && sameAgentDirectoryEntry(previous, agent)) return;
          return {
            ...current,
            agents: previous
              ? current.agents.map((item) =>
                  item.id === agent.id ? agent : item,
                )
              : [agent, ...current.agents].slice(0, 200),
          };
        },
      );
    };
    const removeListener = paseo.agents.subscribe((update) => {
      if (update.kind === "upsert") apply(update.agent);
      else if (update.kind === "remove") remove(update.agentId);
    });
    // subscribe() only listens to this API scope. Own one metadata observation
    // while the page is active; it does not request Agent timelines or tokens.
    void paseo.agents
      .list({ page: { limit: 200 }, subscribe: {}, signal: controller.signal })
      .then((result) => {
        release = result.subscription
          ? () => result.subscription!.release()
          : undefined;
        if (stopped) {
          void release?.().catch((error) =>
            console.error("[Paseo Deck directory cleanup]", error),
          );
          return;
        }
        if (result.subscription)
          removeSnapshot = result.subscription.subscribe({
            snapshot: (snapshot) => {
              for (const { agent } of snapshot.entries) apply(agent);
            },
            update: () => {},
          });
        else for (const { agent } of result.entries) apply(agent);
      })
      .catch((error) => {
        if (!stopped) console.error("[Paseo Deck agent directory]", error);
      });
    return () => {
      stopped = true;
      removeListener();
      removeSnapshot?.();
      controller.abort();
      void release?.().catch((error) =>
        console.error("[Paseo Deck directory cleanup]", error),
      );
      latest.current.clear();
    };
  }, [paseo, cache, hostId, active]);
  return query;
}
