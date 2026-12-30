import type {
  PluginServerContext,
  PluginHookContext,
} from "@getpaseo/plugin/server";
import { watchWorkspaceArchives } from "../shared/board-sync.ts";

// Older plugin SDKs expose archive events but lack the archive listing API.
type Workspaces = PluginHookContext["paseo"]["workspaces"] & {
  listArchived?(options: {
    workspaceId: string;
    includeBackground: boolean;
    limit: number;
  }): Promise<{
    workspaces: { workspaceId: string; archivedAt: string | null }[];
  }>;
};

async function catchUp(
  api: Workspaces,
  pending: Set<string>,
  notify: (id: string) => void,
) {
  if (!api.listArchived) return;
  // An active page is only an optimization. Absence (pagination, offline,
  // permissions) is never evidence of a successful archive.
  const active = await api.list({
    filter: { includeBackground: true },
    page: { limit: 200 },
  });
  const visible = new Set(active.entries.map((w) => w.id));
  for (const workspaceId of pending) {
    if (visible.has(workspaceId)) continue;
    try {
      const result = await api.listArchived({
        workspaceId,
        includeBackground: true,
        limit: 1,
      });
      if (
        result.workspaces.some(
          (w) => w.workspaceId === workspaceId && w.archivedAt,
        )
      )
        notify(workspaceId);
    } catch {
      // Keep the entry if the host could not confirm it.
    }
  }
}

export function registerWorkspaceArchives(server: PluginServerContext) {
  if (!watchWorkspaceArchives || typeof server.addHook !== "function")
    return () => {};
  const listeners = new Set<(workspaceId: string) => void>();
  const stop = server.addHook(
    "workspace.archive.after",
    async ({ workspace }) => {
      if (workspace.archivedAt)
        for (const notify of listeners) notify(workspace.id);
    },
  );
  server.handle(
    watchWorkspaceArchives,
    ({ workspaceIds }, { paseo, signal, push }) => {
      if (signal.aborted) return;
      const pending = new Set(workspaceIds);
      const notify = (workspaceId: string) => {
        if (!listeners.has(notify) || !pending.delete(workspaceId)) return;
        void push({ workspaceId }).catch(() => {});
      };
      listeners.add(notify);
      signal.addEventListener(
        "abort",
        () => {
          pending.clear();
          listeners.delete(notify);
        },
        { once: true },
      );
      void catchUp(paseo.workspaces, pending, notify).catch(() => {});
    },
  );
  return () => {
    stop();
    listeners.clear();
  };
}
