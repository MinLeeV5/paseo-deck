import type { Board, SourceEntry, TabGroup } from "./model.ts";
export type StripItem =
  | { kind: "tab"; id: string }
  | { kind: "locate" | "placeholder"; entry: SourceEntry; number?: number };
export function workspaceStrip(board: Board, group: TabGroup): StripItem[] {
  const items: StripItem[] = group.tabIds.map((id) => ({ kind: "tab", id }));
  for (const entry of group.binding?.entries ?? []) {
    if (entry.hidden || (entry.paneId && group.tabIds.includes(entry.paneId)))
      continue;
    const i = items.findIndex(
      (it) => it.kind === "tab" && it.id === entry.beforeId,
    );
    const target = entry.paneId
      ? board.groups.findIndex((g) => g.tabIds.includes(entry.paneId!))
      : -1;
    items.splice(
      i < 0 ? items.length : i,
      0,
      target < 0
        ? { kind: "placeholder", entry }
        : { kind: "locate", entry, number: target + 1 },
    );
  }
  return items;
}
export function stripLabel(row: StripItem) {
  return row.kind === "tab"
    ? row.id
    : row.kind === "locate"
      ? "↗ Deck " + row.number
      : row.entry.reason === "device"
        ? "仅来源设备可用"
        : "在原工作区打开";
}
