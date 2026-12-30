import type { PluginClientContext } from "@getpaseo/plugin/client";
import { watchWorkspaceArchives } from "../shared/board-sync.ts";
import { removeWorkspaceTabs, type Board } from "../shared/model.ts";

export function observeWorkspaceArchives(
  client: Pick<PluginClientContext, "subscribe">,
  hostId: string,
  read: () => Board,
  watch: (callback: () => void) => () => void,
  edit: (change: (current: Board) => Board) => void,
  keepEmpty: () => boolean,
) {
  const contract = watchWorkspaceArchives;
  if (!contract || typeof client.subscribe !== "function") return () => {};
  let release: ReturnType<PluginClientContext["subscribe"]> | undefined;
  let key = "";
  let generation = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let supported = false;
  const update = () => {
    const { panes, groups } = read();
    const ids = new Set(
      panes.filter((p) => p.serverId === hostId).map((p) => p.workspaceId),
    );
    for (const { binding } of groups) if (binding) ids.add(binding.workspaceId);
    const workspaceIds = [...ids].sort();
    const next = JSON.stringify(workspaceIds);
    if (next === key) return;
    clearTimeout(retry);
    key = next;
    const current = ++generation;
    release?.();
    release = undefined;
    if (!workspaceIds.length) return;
    const reset = () => {
      if (current !== generation) return;
      generation++;
      key = "";
      // An independent layout may not publish any edits while disconnected.
      if (supported) retry = setTimeout(update, 5000);
    };
    try {
      release = client.subscribe(
        contract,
        { workspaceIds },
        ({ workspaceId }) => {
          if (generation !== current || !ids.has(workspaceId)) return;
          const keepEmptyGroups = keepEmpty();
          edit((board) =>
            removeWorkspaceTabs(board, hostId, workspaceId, {
              keepEmptyGroups,
            }),
          );
        },
        { onClosed: reset },
      );
      void release.ready.then(() => {
        if (current === generation) supported = true;
      }, reset);
    } catch {
      // Older hosts still deliver workspace directory removal events.
      reset();
    }
  };
  const stop = watch(update);
  update();
  return () => {
    generation++;
    clearTimeout(retry);
    stop();
    release?.();
  };
}
