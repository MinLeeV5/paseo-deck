import { mobileCardKind, type MobileKind } from "../../shared/mobile-deck.ts";
import {
  addPane,
  moveTab,
  resourceKey,
  type Board,
  type Pane,
} from "../../shared/model.ts";
import type { Directory } from "../directory";
import { cardDetails, cardForPane, paneIdentity } from "./data.ts";

export type HomeStatus = "all" | "pending" | "running";
export type HomeFilters = {
  groupId?: string;
  projectId?: string;
  kind?: MobileKind;
};
export type HomeView = HomeFilters & {
  status: HomeStatus;
  query: string | null;
  folded: string[];
};
export const defaultHome: HomeView = { status: "all", query: null, folded: [] };

export function homeItem(pane: Pane, directory?: Directory) {
  const source = cardForPane(pane, directory);
  const card = source && cardDetails(source, directory);
  const identity = card ?? paneIdentity(pane, directory);
  const title = card?.title || pane.title || identity.workspaceName;
  const kind = card ? mobileCardKind(card) : pane.target.kind;
  const status = card?.activity?.group;
  return { pane, card, identity, title, kind, status };
}

export type HomeItem = ReturnType<typeof homeItem>;

export function homeSections(
  board: Board,
  items: ReadonlyMap<string, HomeItem>,
  view: HomeView,
) {
  const counts = { all: 0, pending: 0, running: 0 };
  const pending: string[] = [];
  const terms = view.query?.trim().toLowerCase().split(/\s+/);
  const projects = new Map<string, string>();
  for (const { identity } of items.values())
    if (identity.projectId)
      projects.set(identity.projectId, identity.projectName);
  // Split IDs survive reordering. A split closed on another device must not
  // leave an invisible filter blocking all the remaining tabs.
  const groupId = board.groups.find((g) => g.id === view.groupId)?.id;
  const projectId =
    view.projectId && projects.has(view.projectId) ? view.projectId : undefined;
  const sections = board.groups.flatMap((group, index) => {
    const data: HomeItem[] = [];
    if (!terms && groupId && groupId !== group.id) return [];
    for (const id of group.tabIds) {
      const item = items.get(id);
      if (!item) continue;
      const { identity, kind, card, status } = item;
      if (terms) {
        const text = [
          item.title,
          identity.projectName,
          identity.workspaceName,
          card?.detail,
          kind,
        ]
          .join(" ")
          .toLowerCase();
        if (terms.every((term) => text.includes(term))) data.push(item);
        continue;
      }
      if (
        (projectId && identity.projectId !== projectId) ||
        (view.kind && kind !== view.kind)
      )
        continue;
      counts.all++;
      if (status === "needs_input") {
        counts.pending++;
        pending.push(id);
      }
      if (status === "running") counts.running++;
      if (
        view.status === "all" ||
        status === (view.status === "pending" ? "needs_input" : "running")
      )
        data.push(item);
    }
    const empty =
      !terms &&
      !group.tabIds.length &&
      board.groups.length > 1 &&
      !projectId &&
      !view.kind &&
      view.status === "all";
    if (!empty && !data.length) return [];
    const folded = !terms && view.folded.includes(group.id);
    return [
      {
        key: group.id,
        index,
        count: data.length,
        activeTabId: group.activeTabId,
        folded,
        data: folded ? [] : data,
      },
    ];
  });
  return { sections, counts, pending, projects, groupId, projectId };
}
export type HomeResult = ReturnType<typeof homeSections>;

// New requests wait for the next pass. A request resolved elsewhere can be
// skipped, but missing status metadata is not evidence of a resolution.
export function reviewStep(
  ids: readonly string[],
  items: ReadonlyMap<string, HomeItem>,
) {
  const current = items.get(ids[0]);
  const remaining = ids
    .slice(1)
    .filter((id) => items.get(id)?.status === "needs_input");
  const resolved =
    !current || (!!current.status && current.status !== "needs_input");
  return { remaining, resolved };
}

export type RemovedTab = {
  pane: Pane;
  groupId: string;
  index: number;
  active: boolean;
};

export function canRestoreTab(board: Board, { pane, groupId }: RemovedTab) {
  const key = resourceKey(pane);
  return (
    board.groups.some((g) => g.id === groupId) &&
    !board.panes.some(
      (other) => other.id === pane.id || resourceKey(other) === key,
    )
  );
}

// Replay only the removed tab against the latest synced layout. Never put back
// an old board snapshot over edits from the desktop.
export function restoreRemovedTab(board: Board, removed: RemovedTab) {
  if (!canRestoreTab(board, removed)) return board;
  const { pane, groupId, index, active } = removed;
  const added = addPane(board, pane, { groupId, background: !active });
  return moveTab(added, pane.id, groupId, false, index);
}
