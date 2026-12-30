import {
  MAX_SPLITS,
  reconcileBoardLayout,
  workspaceResourceKey,
  type Board,
  type Pane,
  type SourceEntry,
  type TabGroup,
} from "./model.ts";

export type SourceItem = Pick<SourceEntry, "id" | "sourceIds" | "reason"> & {
  pane?: Pane;
};
export type SourceSnapshot = {
  name: string;
  entries: SourceItem[];
  focusedEntry?: string | null;
};
export type WorkspaceJoin = SourceSnapshot & {
  workspaceId: string;
  deviceId: string;
  bindingId: string;
  groupId: string;
  focus?: string;
  moveExisting?: boolean;
  upgrade?: boolean;
  signature?: string;
};
export const noSpace = "请先腾出一个自由分屏";
export const boundGroup = (board: Board, id: string) =>
  board.groups.find((g) => g.binding?.workspaceId === id);

export function uniqueItems(items: SourceItem[], device: string) {
  const byKey = new Map<string, SourceItem>();
  for (const item of items) {
    const key = item.pane
      ? workspaceResourceKey(item.pane, device)
      : "placeholder:" + item.id;
    const prev = byKey.get(key);
    byKey.set(
      key,
      prev
        ? {
            ...prev,
            sourceIds: [...new Set([...prev.sourceIds, ...item.sourceIds])],
          }
        : item,
    );
  }
  return [...byKey.values()];
}
export function previewWorkspace(board: Board, input: WorkspaceJoin) {
  const existing = boundGroup(board, input.workspaceId);
  const idle = board.groups.filter((g) => !g.binding && !g.tabIds.length);
  // Use the current board on every replay. A free split can become mixed
  // while the source is being read or a write is in flight.
  const owned = new Set(
    input.upgrade
      ? board.panes
          .filter((p) => p.workspaceId === input.workspaceId && !p.followedBy)
          .map((p) => p.id)
      : [],
  );
  const dedicated = board.groups.find(
    (g) =>
      !g.binding && g.tabIds.length && g.tabIds.every((id) => owned.has(id)),
  );
  const group =
    existing ?? dedicated ?? idle.find((g) => g.id === input.focus) ?? idle[0];
  const promoted = board.groups.flatMap((g) =>
    g.tabIds.filter((id) => owned.has(id)),
  );
  const selected =
    dedicated?.activeTabId ??
    board.groups.find((g) => g.activeTabId && owned.has(g.activeTabId))
      ?.activeTabId;
  const index = group ? board.groups.indexOf(group) : board.groups.length;
  const kind = existing
    ? "locate"
    : index >= MAX_SPLITS
      ? "blocked"
      : "preview";
  const items = uniqueItems(input.entries, input.deviceId);
  const peers = new Map(
    board.panes.map((p) => [workspaceResourceKey(p, input.deviceId), p]),
  );
  const matches = items.map(
    (item) =>
      item.pane && peers.get(workspaceResourceKey(item.pane, input.deviceId)),
  );
  const ids = new Set(matches.flatMap((p) => (p ? [p.id] : [])));
  const movable = matches
    .filter(
      (p): p is Pane =>
        !!p &&
        !p.followedBy &&
        (!p.openerTabId || ids.has(p.openerTabId)) &&
        !board.panes.some((i) => i.openerTabId === p.id && !ids.has(i.id)),
    )
    .map((p) => p.id);
  const groupId = group?.id ?? input.groupId;
  const signature = JSON.stringify([
    input.workspaceId,
    groupId,
    index,
    items.map((it, i) => [
      it.sourceIds,
      it.pane ? workspaceResourceKey(it.pane, input.deviceId) : it.reason,
      matches[i]?.id,
    ]),
    movable,
    promoted,
  ]);
  return {
    kind,
    index,
    groupId,
    items,
    promoted,
    selected,
    matches,
    locations: matches.map((p) =>
      p
        ? board.groups.findIndex((g) => g.tabIds.includes(p.id)) + 1
        : undefined,
    ),
    movable,
    signature,
    added: items.filter((it, i) => it.pane && !matches[i]).length,
    placeholders: items.filter((it) => !it.pane).length,
  };
}
export function anchorEntries(entries: SourceEntry[], real: string[]) {
  let beforeId: string | undefined;
  const result: SourceEntry[] = [];
  for (const e of entries.slice().reverse()) {
    const own = e.paneId && real.includes(e.paneId);
    const anchor = own ? undefined : beforeId;
    result.push(e.beforeId === anchor ? e : { ...e, beforeId: anchor });
    if (own) beforeId = e.paneId;
  }
  return result.reverse();
}
export function bindWorkspace(board: Board, input: WorkspaceJoin): Board {
  const p = previewWorkspace(board, input);
  if (p.kind === "locate") return board;
  if (p.kind === "blocked") throw new Error(noSpace);
  if (input.signature && input.signature !== p.signature)
    throw new Error("分屏或来源已变化，请重新确认。");
  const move = new Set(
    input.upgrade ? p.promoted : input.moveExisting ? p.movable : [],
  );
  const panes = board.panes.slice();
  const tabIds: string[] = [...p.promoted];
  const entries = p.items.map((it, i): SourceEntry => {
    const match = p.matches[i];
    const pane = match ?? it.pane;
    if (pane && pane.workspaceId !== input.workspaceId)
      throw new Error("工作区不匹配");
    if (!match && pane) panes.push({ ...pane, followedBy: input.bindingId });
    if (pane && (!match || (!input.upgrade && move.has(pane.id))))
      tabIds.push(pane.id);
    return {
      id: it.id,
      sourceIds: it.sourceIds,
      target: pane?.target,
      paneId: pane?.id,
      hidden: false,
      reason: it.reason,
    };
  });
  const focus = input.entries.find((e) => e.id === input.focusedEntry);
  const active = entries.find(
    (e) =>
      e.id === input.focusedEntry ||
      focus?.sourceIds.some((id) => e.sourceIds.includes(id)),
  )?.paneId;
  const next: TabGroup = {
    id: p.groupId,
    tabIds,
    activeTabId:
      p.selected ??
      (active && tabIds.includes(active) ? active : (tabIds[0] ?? null)),
    binding: {
      id: input.bindingId,
      workspaceId: input.workspaceId,
      name: input.name,
      deviceId: input.deviceId,
      epoch: 1,
      entries: anchorEntries(entries, tabIds),
    },
  };
  const groups = board.groups.map((g) => {
    if (g.id === next.id) return next;
    const ids = g.tabIds.filter((id) => !move.has(id));
    if (ids.length === g.tabIds.length) return g;
    return {
      ...g,
      tabIds: ids,
      activeTabId:
        g.activeTabId && move.has(g.activeTabId)
          ? (ids[0] ?? null)
          : g.activeTabId,
    };
  });
  if (p.index === groups.length) groups.push(next);
  return reconcileBoardLayout({ ...board, panes, groups });
}
