import {
  workspaceResourceKey,
  type Board,
  type Pane,
  type SourceEntry,
  type Target,
} from "./model.ts";
import {
  uniqueItems,
  anchorEntries,
  type SourceSnapshot,
} from "./workspace-binding.ts";
export type Stamp = { bindingId: string; deviceId: string; epoch: number };
export function currentSource(board: Board, stamp: Stamp) {
  return board.groups.find(
    ({ binding: b }) =>
      b?.id === stamp.bindingId &&
      b.deviceId === stamp.deviceId &&
      b.epoch === stamp.epoch,
  );
}
export function reconcileWorkspace(
  board: Board,
  stamp: Stamp,
  snapshot: SourceSnapshot,
): Board {
  const group = currentSource(board, stamp);
  if (!group?.binding) return board;
  const b = group.binding;
  const key = (p: Pane) => workspaceResourceKey(p, b.deviceId);
  const panes = new Map(board.panes.map((p) => [p.id, p]));
  const byKey = new Map(board.panes.map((p) => [key(p), p]));
  const updated = new Map<string, SourceEntry>();
  const append: SourceEntry[] = [];
  const keep = new Set<string>();
  const added: string[] = [];
  for (const item of uniqueItems(snapshot.entries, b.deviceId)) {
    const p = item.pane;
    const previous = b.entries.find((e) =>
      e.sourceIds.some((id) => item.sourceIds.includes(id)),
    );
    const oldPane = previous?.paneId ? panes.get(previous.paneId) : undefined;
    const same =
      previous &&
      (p
        ? previous.target
          ? key({ ...p, target: previous.target }) === key(p)
          : oldPane
            ? key(oldPane) === key(p)
            : previous.reason === "device" && previous.id === item.id
        : previous.reason === item.reason);
    const old = same ? previous : undefined;
    let match = p ? byKey.get(key(p)) : undefined;
    if (
      !match &&
      p &&
      oldPane?.target.kind === "draft" &&
      p.target.kind === "agent"
    ) {
      match = {
        ...oldPane,
        target: p.target,
        title: p.title,
        deviceId: undefined,
        state: undefined,
      };
      panes.set(match.id, match);
    }
    if (p && !old?.hidden) {
      if (!match) {
        match = { ...p, followedBy: b.id };
        added.push(match.id);
        panes.set(match.id, match);
      } else if (
        match.followedBy === b.id &&
        (match.title !== p.title || match.workspaceName !== p.workspaceName)
      ) {
        match = { ...match, title: p.title, workspaceName: p.workspaceName };
        panes.set(match.id, match);
      }
      keep.add(match.id);
    }
    const e: SourceEntry = {
      id: old?.id ?? item.id,
      sourceIds: item.sourceIds,
      target: p?.target,
      paneId: old?.hidden ? undefined : match?.id,
      hidden: old?.hidden ?? false,
      reason: item.reason,
    };
    if (old) updated.set(old.id, e);
    else append.push(e);
  }
  for (const p of panes.values())
    if (p.followedBy === b.id && !keep.has(p.id)) panes.delete(p.id);
  const tabIds = [
    ...new Set([...group.tabIds.filter((id) => panes.has(id)), ...added]),
  ];
  const oldId = group.activeTabId;
  const i = oldId ? group.tabIds.indexOf(oldId) : -1;
  const activeTabId =
    group.tabIds.slice(Math.max(0, i)).find((id) => panes.has(id)) ??
    group.tabIds
      .slice(0, Math.max(0, i))
      .reverse()
      .find((id) => panes.has(id)) ??
    tabIds[0] ??
    null;
  const entries = anchorEntries(
    [...b.entries.flatMap((e) => updated.get(e.id) ?? []), ...append],
    tabIds,
  );
  const next = {
    ...group,
    tabIds,
    activeTabId,
    binding: { ...b, name: snapshot.name, entries },
  };
  if (
    board.panes.length === panes.size &&
    board.panes.every((p) => panes.get(p.id) === p) &&
    JSON.stringify(next) === JSON.stringify(group)
  )
    return board;
  return {
    ...board,
    panes: [...panes.values()],
    groups: board.groups.map((g) => (g === group ? next : g)),
  };
}

export function retargetWorkspacePane(
  board: Board,
  id: string,
  target: Target,
  title: string,
): Board {
  const original = board.panes.find((p) => p.id === id);
  if (!original) return board;
  const next = { ...original, target, title, state: undefined };
  const duplicate = board.panes.find(
    (p) =>
      p.id !== id &&
      workspaceResourceKey(p, "") === workspaceResourceKey(next, ""),
  );
  const actual = duplicate ?? next;
  return {
    ...board,
    panes: board.panes.flatMap((p) =>
      p !== original ? [p] : duplicate ? [] : [next],
    ),
    groups: board.groups.map((g) => {
      const tabIds = duplicate ? g.tabIds.filter((t) => t !== id) : g.tabIds;
      const activeTabId =
        g.activeTabId === id && duplicate ? (tabIds[0] ?? null) : g.activeTabId;
      if (!g.binding) return { ...g, tabIds, activeTabId };
      const b = g.binding;
      const entries = b.entries.flatMap((e) => {
        if (e.paneId !== id) return [e];
        if (original.target.kind !== "draft" && !original.followedBy)
          return [{ ...e, paneId: undefined, hidden: true }];
        if (duplicate && b.entries.some((item) => item.paneId === duplicate.id))
          return [];
        return [{ ...e, target, paneId: actual.id }];
      });
      return {
        ...g,
        tabIds,
        activeTabId,
        binding: { ...b, entries: anchorEntries(entries, tabIds) },
      };
    }),
  };
}
