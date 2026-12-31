import {
  applyLayoutPreset,
  minimumSlots,
  canSplitTab,
  type LayoutPreset,
  type SplitEdge,
} from "../shared/layout.ts";
import { equalizeSplitTree } from "../shared/split-tree.ts";
import {
  closeBoardTabs,
  type Board,
  type Pane,
  type TabGroup,
} from "../shared/model.ts";

const edges = [
  ["right", "新分屏", "PanelRightOpen"],
  ["left", "左侧分屏", "PanelLeftOpen"],
  ["top", "上方分屏", "ArrowUp"],
  ["bottom", "下方分屏", "ArrowDown"],
] as const;
const presets = [
  ["two", "两分屏", "Columns2"],
  ["three", "三分屏（横向）", "Columns3"],
  ["four", "四分屏（横向）", "PanelsTopLeft"],
  ["grid", "四宫格", "Grid2x2"],
  ["column", "上下排列", "Rows2"],
  ["equal", "均分", "Equal"],
] as const;
export type LayoutCommand = LayoutPreset | "column" | "equal";
export type MoveCommand =
  | { kind: "reorder"; index: number }
  | { kind: "split"; edge: SplitEdge }
  | { kind: "move"; destination: string };
type MoveChoice = {
  label: string;
  icon: string;
  disabled?: boolean;
  command: MoveCommand;
};

// A mobile card can be a background tab. Always use the explicit tab, never
// substitute the split's active one when the menu was opened on a card.
export function moveChoices(
  board: Board,
  group: TabGroup,
  tabId: string,
  title: (pane: Pane) => string,
) {
  const index = group.tabIds.indexOf(tabId);
  const choices: MoveChoice[] = [];
  if (index < 0) return choices;
  if (index > 0)
    choices.push({
      label: "将当前 Tab 向左移动",
      icon: "ArrowLeft",
      command: { kind: "reorder", index: index - 1 },
    });
  if (index < group.tabIds.length - 1)
    choices.push({
      label: "将当前 Tab 向右移动",
      icon: "ArrowRight",
      command: { kind: "reorder", index: index + 1 },
    });
  const disabled = !canSplitTab(board.groups, tabId, group.id);
  for (const [edge, label, icon] of edges)
    choices.push({
      label: "将当前 Tab 移到" + label,
      icon,
      disabled,
      command: { kind: "split", edge },
    });
  for (const dest of board.groups) {
    if (
      dest.id === group.id ||
      (dest.binding &&
        dest.binding.workspaceId !==
          board.panes.find((p) => p.id === tabId)?.workspaceId)
    )
      continue;
    const pane = board.panes.find((p) => p.id === dest.activeTabId);
    choices.push({
      label: `移到「${pane ? title(pane) : "空分屏"}」`,
      icon: "ArrowRightToLine",
      command: { kind: "move", destination: dest.id },
    });
  }
  return choices;
}

export function layoutChoices(board: Board) {
  return presets.map(([command, label, icon]) => ({
    command,
    ...((command === "two"
      ? 2
      : command === "three"
        ? 3
        : command === "grid" || command === "four"
          ? 4
          : Infinity) < minimumSlots(board)
      ? { disabled: true, label: label + " · 分屏不足" }
      : { label }),
    icon,
    selected:
      command === "column"
        ? board.direction === "column" &&
          !board.splitTree &&
          (!board.layout || board.layout === "auto")
        : command !== "equal" && board.layout === command,
  }));
}

export function changeLayout(
  board: Board,
  command: LayoutCommand,
  tabId?: string,
): Board {
  if (command === "column")
    return {
      ...board,
      direction: "column",
      layout: "auto",
      splitTree: undefined,
      columnWeights: undefined,
      rowWeights: undefined,
    };
  if (command === "equal")
    return {
      ...board,
      ratio: 0.5,
      splitTree: board.splitTree
        ? equalizeSplitTree(board.splitTree)
        : undefined,
      columnWeights: undefined,
      rowWeights: undefined,
    };
  return applyLayoutPreset(board, command, tabId);
}

// Bulk close only removes Deck tabs. Preserve tabs added on another device
// while the confirmation dialog was open and always leave a valid split.
export function closeConfirmedTabs(
  board: Board,
  ids: readonly string[],
): Board {
  const next = closeBoardTabs(board, ids);
  if (next.panes.length || next.groups.some((g) => g.binding)) return next;
  return {
    ...next,
    groups: [{ id: board.groups[0].id, tabIds: [], activeTabId: null }],
    layout: "auto",
    ratio: 0.5,
    splitTree: undefined,
    columnWeights: undefined,
    rowWeights: undefined,
  };
}
