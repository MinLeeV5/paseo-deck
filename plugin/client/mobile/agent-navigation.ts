import type { Board } from "../../shared/model";

// Tab order, not insertion order or the current overview filter, defines paging.
export function agentTabIds(board: Board): string[] {
  const agents = new Set(
    board.panes
      .filter((pane) => pane.target.kind === "agent")
      .map((pane) => pane.id),
  );
  return board.groups.flatMap((group) =>
    group.tabIds.filter((id) => agents.has(id)),
  );
}

// Paseo's compact header (constants/layout.ts) has 8pt above a 56pt row.
// Never consume the status bar, or move the panel on top of a shorter host.
export function compactHeaderOverlap(bodyTop: number, fontScale: number) {
  const height = 64 + Math.ceil(28 * (Math.max(1, fontScale) - 1));
  return bodyTop >= height - 0.5 && bodyTop <= height + 100 ? height : 0;
}

// Wait for a whole page, allowing for a fractional pixel after layout.
// A fast fling can cross several snap points in a browser.
export function agentPageAtRest(
  offset: number,
  width: number,
  current: number,
  pages: number,
) {
  if (width <= 0 || !Number.isFinite(offset)) return null;
  const page = Math.round(offset / width);
  if (
    page < 0 ||
    page >= pages ||
    page === current ||
    Math.abs(offset - page * width) >= 1
  )
    return null;
  return current + Math.sign(page - current);
}
