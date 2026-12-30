import { workspaceDeckGroups } from "./deck-entry.ts";
import type { Board } from "../shared/model.ts";
export function workspaceMembership(
  board: Board,
  hostId: string,
  workspaceId: string,
) {
  const index = board.groups.findIndex(
    (g) => g.binding?.workspaceId === workspaceId,
  );
  const bound = index >= 0 ? index + 1 : undefined;
  return {
    groups: workspaceDeckGroups(board, hostId, workspaceId).filter(
      (n) => n !== bound,
    ),
    bound,
  };
}

export function workspaceBadgeLabel(
  board: Board,
  hostId: string,
  workspaceId: string,
) {
  const { groups, bound } = workspaceMembership(board, hostId, workspaceId);
  return bound
    ? "Deck " + bound
    : groups.length
      ? "Deck " + groups.join(", ")
      : "";
}
