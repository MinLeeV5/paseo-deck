import type { Directory } from "../directory";
import { addPanesToDestination } from "../../shared/layout.ts";
import {
  workspaceResourceKey,
  type Board,
  type Pane,
  type TabGroup,
} from "../../shared/model.ts";
import {
  closeSelection,
  detachWorkspace,
  selectionFor,
} from "../../shared/workspace-actions.ts";
import { closeConfirmedTabs } from "../split-menu.ts";
import { closeIntent } from "../workspace-close.ts";
import {
  currentEntry,
  removedTab,
  sourceRef,
  type RemovedTab,
} from "./home-model.ts";

// An omitted destination is an explicit request for a free split. A previously
// selected split that vanished or changed ownership must never fall back.
export type MobileDestination = { focusedGroupId?: string; bindingId?: string };
export function mobileDestination(group: TabGroup): MobileDestination {
  return { focusedGroupId: group.id, bindingId: group.binding?.id };
}
export function destinationGroup(board: Board, destination: MobileDestination) {
  return board.groups.find(
    (g) =>
      g.id === destination.focusedGroupId &&
      g.binding?.id === destination.bindingId,
  );
}
export function addMobilePanes(
  board: Board,
  panes: Pane[],
  destination: MobileDestination,
) {
  if (destination.focusedGroupId && !destinationGroup(board, destination))
    throw new Error("目标分屏已变化，请重新选择。");
  return addPanesToDestination(board, panes, "current", destination).board;
}

type CloseScope = "single" | "removeOnly" | "all" | "detach";
export function prepareMobileClose(
  board: Board,
  group: TabGroup,
  pane: Pane | undefined,
  scope: CloseScope,
  preferred: Parameters<typeof closeIntent>[2],
) {
  const binding = group.binding;
  const detach = scope === "detach";
  const selection = detach
    ? {
        panes: board.panes.filter(
          (p) => !!binding && p.followedBy === binding.id,
        ),
        virtual: [],
      }
    : selectionFor(board, pane?.id ?? "", scope === "all" ? "all" : "single");
  const intent =
    pane && !detach && scope !== "all"
      ? closeIntent(pane, scope, preferred)
      : "remove";
  return {
    ...selection,
    scope,
    intent,
    tabs: selection.panes.map((p) => removedTab(board, p)),
    virtual: selection.virtual.map(({ bindingId, entryId }) => {
      const b = board.groups.find((g) => g.binding?.id === bindingId)!.binding!;
      const e = b.entries.find((e) => e.id === entryId)!;
      return { ...sourceRef(b, e), paneId: e.paneId };
    }),
    detach:
      detach && binding
        ? {
            destination: mobileDestination(group),
            bindingId: binding.id,
            tabIds: group.tabIds,
          }
        : undefined,
  };
}
export type MobileClose = ReturnType<typeof prepareMobileClose>;

export function sameMobileTab(board: Board, tab: RemovedTab) {
  const group = destinationGroup(board, {
    focusedGroupId: tab.groupId,
    bindingId: tab.bindingId,
  });
  const current = board.panes.find((p) => p.id === tab.pane.id);
  return (
    !!current &&
    group?.tabIds.includes(current.id) &&
    current.followedBy === tab.pane.followedBy &&
    workspaceResourceKey(current, "") === workspaceResourceKey(tab.pane, "") &&
    (tab.source
      ? currentEntry(board, tab.source)?.paneId === current.id
      : !removedTab(board, current).source)
  );
}

// Guard both the host call and the replayable board edit. A remote retarget
// can reuse a tab ID, and a locator can turn into a real pane in this split.
export function validateMobileClose(board: Board, req: MobileClose) {
  const stale = new Error("标签或工作区已变化，请重新确认。");
  if (req.scope === "detach") {
    const g = req.detach && destinationGroup(board, req.detach.destination);
    if (
      !g ||
      !req.detach ||
      g.tabIds.length !== req.detach.tabIds.length ||
      !g.tabIds.every((id) => req.detach!.tabIds.includes(id)) ||
      board.panes.filter((p) => p.followedBy === req.detach!.bindingId)
        .length !== req.panes.length
    )
      throw stale;
  } else if (req.scope !== "all" && req.panes.length !== 1) throw stale;
  if (!req.tabs.every((t) => sameMobileTab(board, t))) throw stale;
  for (const source of req.virtual) {
    const entry = currentEntry(board, source);
    const group = board.groups.find((g) => g.binding?.id === source.bindingId);
    if (
      !entry ||
      entry.hidden ||
      entry.paneId !== source.paneId ||
      (entry.paneId && group?.tabIds.includes(entry.paneId))
    )
      throw stale;
  }
}
export async function runMobileHostClose(
  board: Board,
  req: MobileClose,
  effects: {
    archive(id: string): Promise<unknown>;
    kill(id: string): Promise<unknown>;
  },
) {
  validateMobileClose(board, req);
  if (req.scope !== "single") return;
  const [pane] = req.panes;
  if (
    req.intent === "archive" &&
    pane.target.kind === "agent" &&
    closeIntent(pane, "single", "archive") === "archive"
  )
    await effects.archive(pane.target.agentId);
  if (
    req.intent === "kill" &&
    pane.target.kind === "terminal" &&
    closeIntent(pane, "single", "kill") === "kill"
  )
    await effects.kill(pane.target.terminalId);
}

export function applyMobileClose(
  board: Board,
  req: MobileClose,
  keep: boolean,
) {
  validateMobileClose(board, req);
  if (req.detach) return detachWorkspace(board, req.detach.bindingId, keep);
  if (req.scope === "all" && !board.groups.some((g) => g.binding))
    return closeConfirmedTabs(
      board,
      req.panes.map((p) => p.id),
    );
  return closeSelection(
    board,
    req,
    req.scope === "removeOnly" || (req.scope !== "all" && keep),
  );
}

export function pickerDirectory(directory?: Directory, workspaceId?: string) {
  if (!workspaceId || !directory) return directory;
  return {
    ...directory,
    workspaces: directory.workspaces.filter((w) => w.id === workspaceId),
    agents: directory.agents.filter((a) => a.workspaceId === workspaceId),
    terminals: directory.terminals.filter((t) => t.workspaceId === workspaceId),
  };
}
