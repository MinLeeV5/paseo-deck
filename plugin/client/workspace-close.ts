import {
  closeBoardTabs,
  removeEmptyGroup,
  workspaceResourceKey,
  type Board,
  type TabGroup,
} from "../shared/model.ts";
import { detachWorkspace } from "../shared/workspace-actions.ts";

// A shared board edit can replay after another device changed this split.
// Only close the split and resources the user actually saw.
export function closeDeckGroup(board: Board, group: TabGroup, keep: boolean) {
  const targets = new Map(
    board.panes
      .filter((p) => group.tabIds.includes(p.id))
      .map((p) => [p.id, workspaceResourceKey(p, "")]),
  );
  return (current: Board): Board => {
    const latest = current.groups.find((g) => g.id === group.id);
    if (
      !latest ||
      latest.binding?.id !== group.binding?.id ||
      latest.tabIds.length !== targets.size ||
      !latest.tabIds.every((id) => targets.has(id)) ||
      current.panes.some(
        (p) =>
          targets.has(p.id) &&
          targets.get(p.id) !== workspaceResourceKey(p, ""),
      )
    )
      return current;
    if (latest.binding)
      return detachWorkspace(current, latest.binding.id, keep);
    if (current.groups.length <= 1) return current;
    return removeEmptyGroup(
      closeBoardTabs(current, latest.tabIds, { emptySplitBehavior: "keep" }),
      latest.id,
    );
  };
}
