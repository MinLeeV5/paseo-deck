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
    const candidates = b.entries.filter((e) =>
      e.sourceIds.some((id) => item.sourceIds.includes(id)),
    );
    const old = candidates.find((e) => {
      if (!p) return !e.target && e.reason === item.reason;
      if (e.target) return key({ ...p, target: e.target }) === key(p);
      const other = e.paneId ? panes.get(e.paneId) : undefined;
      return other
        ? key(other) === key(p)
        : e.reason === "device" && e.id === item.id;
    });
    const draft = candidates
      .map((e) => (e.paneId ? panes.get(e.paneId) : undefined))
      .find((p) => p?.target.kind === "draft");
    const oldPane = draft;
    let match = p ? byKey.get(key(p)) : undefined;
    if (match && draft && !draft.followedBy && p?.target.kind === "agent") {
      panes.delete(draft.id);
      match = { ...match, followedBy: undefined };
      panes.set(match.id, match);
    }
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
        privateTarget: undefined,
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
    next.binding.name === b.name &&
    next.activeTabId === group.activeTabId &&
    JSON.stringify(next.tabIds) === JSON.stringify(group.tabIds) &&
    entries.length === b.entries.length &&
    entries.every((e, i) => {
      const prev = b.entries[i];
      return (
        e.id === prev.id &&
        e.hidden === prev.hidden &&
        e.paneId === prev.paneId &&
        e.beforeId === prev.beforeId &&
        JSON.stringify(e.sourceIds) === JSON.stringify(prev.sourceIds) &&
        (((e.target?.kind === "browser" || e.target?.kind === "draft") &&
          prev.reason === "device") ||
          (e.reason === prev.reason &&
            JSON.stringify(e.target) === JSON.stringify(prev.target)))
      );
    })
  )
    return board;
  return {
    ...board,
    panes: [...panes.values()],
    groups: board.groups.map((g) => {
      if (g === group) return next;
      const ids = g.tabIds.filter((id) => panes.has(id));
      return ids.length === g.tabIds.length
        ? g
        : {
            ...g,
            tabIds: ids,
            activeTabId:
              g.activeTabId && panes.has(g.activeTabId)
                ? g.activeTabId
                : (ids[0] ?? null),
          };
    }),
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
  // The source may have already converted this draft before the native callback.
  if (JSON.stringify(original.target) === JSON.stringify(target)) return board;
  const next = {
    ...original,
    target,
    title,
    state: undefined,
    ...(target.kind === "draft" || target.kind === "browser"
      ? {}
      : {
          deviceId: undefined,
          privateTarget: undefined,
          sharedUrl: undefined,
        }),
  };
  const duplicate = board.panes.find(
    (p) =>
      p.id !== id &&
      workspaceResourceKey(p, "") === workspaceResourceKey(next, ""),
  );
  const actual = duplicate ?? next;
  return {
    ...board,
    panes: board.panes.flatMap((p) =>
      p === duplicate &&
      original.target.kind === "draft" &&
      !original.followedBy
        ? [{ ...p, followedBy: undefined }]
        : p !== original
          ? [p]
          : duplicate
            ? []
            : [next],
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
