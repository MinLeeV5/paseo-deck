import { addPaneToDestination } from "../shared/layout.ts";
import {
  activateTab,
  addPane,
  moveTab,
  resourceKey,
  type Board,
  type Pane,
  type Target,
} from "../shared/model.ts";

export type SubagentTarget = Extract<
  Target,
  { kind: "agent" | "provider_subagent" }
>;
export type AgentAddress = { serverId: string; agentId: string };
export type SubagentTrackProps = {
  onOpenSubagent(address: AgentAddress): void;
  onOpenProviderSubagent(parentAgentId: string, subagentId: string): void;
  [key: string]: unknown;
};
export type SubagentNavigation = {
  serverId: string;
  openAgent(agentId: string): void;
  openProviderSubagent(parentAgentId: string, subagentId: string): void;
};

// Scope the native track's callbacks instead of intercepting global navigation.
// Tracks rendered outside Deck, including a different host, keep their behavior.
export function scopeSubagentTrack(
  props: SubagentTrackProps,
  navigation: SubagentNavigation | null,
): SubagentTrackProps {
  if (!navigation) return props;
  return {
    ...props,
    onOpenSubagent(address) {
      if (address.serverId === navigation.serverId)
        navigation.openAgent(address.agentId);
      else props.onOpenSubagent(address);
    },
    onOpenProviderSubagent: navigation.openProviderSubagent,
  };
}

export function openSubagentTab(
  board: Board,
  sourceId: string,
  pane: Pane,
  options?: {
    target?: "same_split" | "adjacent_split";
    makeGroupId?: () => string;
  },
) {
  const sourceIndex = board.groups.findIndex((group) =>
    group.tabIds.includes(sourceId),
  );
  if (sourceIndex < 0) return null;
  const group = board.groups[sourceIndex];
  const existing = board.panes.find(
    (item) => resourceKey(item) === resourceKey(pane),
  );
  const tabId = existing?.id ?? pane.id;
  if (board.groups.some((g) => g.binding)) {
    const dest =
      options?.target === "adjacent_split"
        ? [board.groups[sourceIndex + 1], board.groups[sourceIndex - 1]].find(
            (g) => g && !g.binding,
          )
        : group;
    const result = addPaneToDestination(
      board,
      pane,
      dest ? "current" : board.groups.length >= 8 ? "current" : "new",
      {
        focusedGroupId: dest?.id,
        makeGroupId: options?.makeGroupId,
        bindingId:
          dest?.binding?.workspaceId === pane.workspaceId
            ? dest.binding.id
            : undefined,
      },
    );
    return {
      board: result.board,
      tabId: result.paneId,
      groupId: result.groupId,
    };
  }
  if (options?.target === "adjacent_split") {
    if (existing) {
      const existingGroup = board.groups.find((item) =>
        item.tabIds.includes(existing.id),
      );
      if (existingGroup && existingGroup.id !== group.id) {
        return {
          board: activateTab(board, existing.id),
          tabId: existing.id,
          groupId: existingGroup.id,
        };
      }
      if (board.groups.length > 1) {
        const adjacent =
          board.groups[sourceIndex + 1] ?? board.groups[sourceIndex - 1];
        return {
          board: activateTab(moveTab(board, existing.id, adjacent.id), tabId),
          tabId,
          groupId: adjacent.id,
        };
      }
      if (group.tabIds.length > 1) {
        const newGroupId = options.makeGroupId?.() ?? `group-${pane.id}`;
        return {
          board: activateTab(
            moveTab(board, existing.id, newGroupId, true),
            tabId,
          ),
          tabId,
          groupId: newGroupId,
        };
      }
      return { board: activateTab(board, tabId), tabId, groupId: group.id };
    }
    if (board.groups.length > 1) {
      const adjacent =
        board.groups[sourceIndex + 1] ?? board.groups[sourceIndex - 1];
      return {
        board: addPane(board, pane, { groupId: adjacent.id }),
        tabId,
        groupId: adjacent.id,
      };
    }
    const newGroupId = options.makeGroupId?.() ?? `group-${pane.id}`;
    return {
      board: addPane(board, pane, { groupId: group.id, newGroupId }),
      tabId,
      groupId: newGroupId,
    };
  }
  // Reuse the native content instance, even when the child is in another split.
  const next = existing
    ? activateTab(moveTab(board, tabId, group.id), tabId)
    : addPane(board, pane, { groupId: group.id });
  return { board: next, tabId, groupId: group.id };
}
