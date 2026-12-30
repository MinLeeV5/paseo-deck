import { workspaceDeckGroups } from "./deck-entry.ts";
import type { Board } from "../shared/model.ts";

// A split can move, or be reused after detaching a workspace. Resolve the
// binding when the screen is ready, using its current selection.
export function workspaceEntry(groups: Board["groups"], bindingId?: string) {
  if (!bindingId) return;
  const group = groups.find((g) => g.binding?.id === bindingId);
  if (!group) return;
  return {
    groupId: group.id,
    tabId: group.activeTabId,
    control: group.activeTabId
      ? `split-tab-${group.activeTabId}`
      : `split-add-${group.id}`,
  };
}

// Opening a second copy of the active screen remounts all its editors.
type WorkspaceFocus = (bindingId: string) => boolean;
const activeBoards = new Map<string, WorkspaceFocus>();

export function registerWorkspaceFocus(hostId: string, focus: WorkspaceFocus) {
  activeBoards.set(hostId, focus);
  return () => {
    if (activeBoards.get(hostId) === focus) activeBoards.delete(hostId);
  };
}

export function focusOpenDeck(hostId: string, bindingId: string) {
  return activeBoards.get(hostId)?.(bindingId) ?? false;
}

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
