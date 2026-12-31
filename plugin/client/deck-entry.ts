import {
  resourceKey,
  type Board,
  type DeckDestination,
  type Pane,
} from "../shared/model.ts";
import { adaptBoardLayout, addPaneToDestination } from "../shared/layout.ts";

export type DeckAgentEntry = {
  serverId: string;
  workspaceId: string;
  agentId: string;
  title: string;
  workspaceName: string;
  destination: DeckDestination;
};

export function isAgentInDeck(board: Board, serverId: string, agentId: string) {
  return board.panes.some(
    (pane) =>
      pane.serverId === serverId &&
      pane.target.kind === "agent" &&
      pane.target.agentId === agentId,
  );
}

export function workspaceDeckGroups(
  board: Board,
  serverId: string,
  workspaceId: string,
): number[] {
  const tabs = new Set(
    board.panes
      .filter(
        (pane) =>
          pane.serverId === serverId && pane.workspaceId === workspaceId,
      )
      .map((pane) => pane.id),
  );
  return board.groups.flatMap((group, index) =>
    group.tabIds.some((id) => tabs.has(id)) ? [index + 1] : [],
  );
}

export function addDeckAgent(
  board: Board,
  entry: DeckAgentEntry,
  focusedGroup?: string,
  makeId = () =>
    `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`,
) {
  const pane: Pane = {
    id: makeId(),
    serverId: entry.serverId,
    workspaceId: entry.workspaceId,
    workspaceName: entry.workspaceName,
    title: entry.title,
    target: { kind: "agent", agentId: entry.agentId },
  };
  const groupId = board.groups.some((group) => group.id === focusedGroup)
    ? focusedGroup!
    : board.groups[0].id;
  const result = addPaneToDestination(board, pane, entry.destination, {
    focusedGroupId: groupId,
    makeGroupId: () => `group-${makeId()}`,
  });
  const opened = result.board.panes.find(
    (item) => resourceKey(item) === resourceKey(pane),
  )!;
  return {
    board: result.board,
    paneId: opened.id,
    groupId: result.board.groups.find((group) =>
      group.tabIds.includes(opened.id),
    )!.id,
  };
}

// Screens can be retained or not mounted yet when a native page adds an Agent.
// Keep one current layout per host so a later screen commit cannot overwrite it.
export function createBoardStore(
  load: (hostId: string) => Board,
  shouldAutoEqualize: (hostId: string) => boolean = () => true,
) {
  const boards = new Map<string, Board>();
  const focus = new Map<string, string>();
  const lastFree = new Map<string, string>();
  const before = new Set<
    (hostId: string, previous: Board, next: Board) => void
  >();
  const listeners = new Set<() => void>();
  const read = (hostId: string) => {
    let board = boards.get(hostId);
    if (!board) {
      board = load(hostId);
      boards.set(hostId, board);
    }
    return board;
  };
  const replace = (hostId: string, board: Board) => {
    if (read(hostId) === board) return board;
    for (const callback of before) callback(hostId, read(hostId), board);
    boards.set(hostId, board);
    for (const listener of listeners) listener();
    return board;
  };
  return {
    read,
    beforeReplace(
      callback: (hostId: string, previous: Board, next: Board) => void,
    ) {
      before.add(callback);
      return () => {
        before.delete(callback);
      };
    },
    replace,
    publish(hostId: string, board: Board) {
      const previous = read(hostId);
      if (previous === board) return previous;
      return replace(
        hostId,
        adaptBoardLayout(previous, board, {
          autoEqualize: shouldAutoEqualize(hostId),
        }),
      );
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    readFocus: (hostId: string) => focus.get(hostId),
    lastFree: (hostId: string) => lastFree.get(hostId),
    rememberFocus: (hostId: string, groupId: string) => {
      focus.set(hostId, groupId);
      if (read(hostId).groups.some((g) => g.id === groupId && !g.binding))
        lastFree.set(hostId, groupId);
    },
  };
}
