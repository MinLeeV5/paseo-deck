import {
  addPane,
  removeEmptyGroup,
  closeBoardTabs,
  workspaceResourceKey,
  type Board,
  type RelatedTabs,
  type Pane,
} from "./model.ts";
import { workspaceStrip } from "./workspace-strip.ts";
export function selectionFor(
  board: Board,
  id: string,
  scope: RelatedTabs | "all" | "single",
) {
  const panes: Pane[] = [];
  const virtual: { bindingId: string; entryId: string; paneId?: string }[] = [];
  for (const g of board.groups) {
    if (scope !== "all" && !g.tabIds.includes(id)) continue;
    const items = workspaceStrip(board, g);
    const start = items.findIndex((it) => it.kind === "tab" && it.id === id);
    items.forEach((it, i) => {
      if (
        (scope === "before" && i >= start) ||
        (scope === "after" && i <= start) ||
        (scope === "others" && i === start) ||
        (scope === "single" && i !== start)
      )
        return;
      if (it.kind === "tab") {
        const pane = board.panes.find((p) => p.id === it.id);
        if (pane) panes.push(pane);
      } else if (g.binding)
        virtual.push({
          bindingId: g.binding.id,
          entryId: it.entry.id,
          paneId: it.entry.paneId,
        });
    });
  }
  return { panes, virtual };
}
export function closeSelection(
  board: Board,
  selection: ReturnType<typeof selectionFor>,
  keep = false,
) {
  let next = board;
  for (const it of selection.virtual) {
    const group = next.groups.find((g) => g.binding?.id === it.bindingId);
    if (
      group &&
      workspaceStrip(next, group).some(
        (row) =>
          row.kind !== "tab" &&
          row.entry.id === it.entryId &&
          row.entry.paneId === it.paneId,
      )
    )
      next = hideEntry(next, it.bindingId, it.entryId);
  }
  const ids = selection.panes
    .filter((p) =>
      next.panes.some(
        (current) =>
          current.id === p.id &&
          workspaceResourceKey(p, "") === workspaceResourceKey(current, ""),
      ),
    )
    .map((p) => p.id);
  return closeBoardTabs(next, ids, {
    emptySplitBehavior: keep ? "keep" : "collapse",
  });
}
export function hideEntry(
  board: Board,
  bindingId: string,
  entryId: string,
): Board {
  const g = board.groups.find((g) => g.binding?.id === bindingId);
  const entry = g?.binding?.entries.find((e) => e.id === entryId);
  if (!g?.binding || !entry || entry.hidden) return board;
  // This command only hides a virtual entry. A concurrent move can turn it into a real tab.
  if (entry.paneId && g.tabIds.includes(entry.paneId)) return board;
  const binding = {
    ...g.binding,
    entries: g.binding.entries.map((e) =>
      e === entry ? { ...entry, hidden: true, paneId: undefined } : e,
    ),
  };
  return {
    ...board,
    groups: board.groups.map((item) => (item === g ? { ...g, binding } : item)),
  };
}
export function restoreEntry(
  board: Board,
  bindingId: string,
  entryId: string,
  hostId = board.panes[0]?.serverId ?? "host",
  newId = "restored-" + entryId,
): Board {
  const group = board.groups.find((g) => g.binding?.id === bindingId);
  const b = group?.binding;
  const e = b?.entries.find((e) => e.id === entryId);
  if (!group || !b || !e?.hidden) return board;
  let paneId: string | undefined;
  if (e.target) {
    const target = e.target;
    const pane: Pane = {
      id: newId,
      serverId: hostId,
      workspaceId: b.workspaceId,
      workspaceName: b.name,
      title: target.kind === "file" ? target.path : target.kind,
      target,
      followedBy: b.id,
      ...(target.kind === "browser" || target.kind === "draft"
        ? { deviceId: b.deviceId }
        : {}),
    };
    const match = board.panes.find(
      (p) =>
        workspaceResourceKey(p, b.deviceId) ===
        workspaceResourceKey(pane, b.deviceId),
    );
    if (!match)
      board = addPane(board, pane, { groupId: group.id, background: true });
    paneId = match?.id ?? newId;
  }
  const binding = {
    ...b,
    entries: b.entries.map((item) =>
      item === e ? { ...e, paneId, hidden: false } : item,
    ),
  };
  return {
    ...board,
    groups: board.groups.map((g) =>
      g.id === group.id ? { ...g, binding } : g,
    ),
  };
}
export function detachWorkspace(
  board: Board,
  bindingId: string,
  keep = false,
): Board {
  const group = board.groups.find((g) => g.binding?.id === bindingId);
  if (!group) return board;
  const next = closeBoardTabs(
    board,
    board.panes.filter((p) => p.followedBy === bindingId).map((p) => p.id),
    { emptySplitBehavior: "keep" },
  );
  const unbound = {
    ...next,
    groups: next.groups.map((g) =>
      g.id === group.id ? { ...g, binding: undefined } : g,
    ),
  };
  return keep ? unbound : removeEmptyGroup(unbound, group.id);
}
