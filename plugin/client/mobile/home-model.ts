import { mobileCardKind, type MobileKind } from "../../shared/mobile-deck.ts";
import {
  activateTab,
  addPane,
  moveTab,
  workspaceResourceKey,
  type Board,
  type Pane,
  type SourceEntry,
  type WorkspaceBinding,
} from "../../shared/model.ts";
import { boundGroup } from "../../shared/workspace-binding.ts";
import { restoreEntry } from "../../shared/workspace-actions.ts";
import type { Directory } from "../directory";
import {
  workspaceStrip,
  type StripItem,
} from "../../shared/workspace-strip.ts";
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
export type VirtualItem = Exclude<StripItem, { kind: "tab" }>;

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
    const data: (HomeItem | VirtualItem)[] = [];
    if (!terms && groupId && groupId !== group.id) return [];
    const overview =
      !terms && !projectId && !view.kind && view.status === "all";
    for (const row of workspaceStrip(board, group)) {
      if (row.kind !== "tab") {
        if (overview) data.push(row);
        continue;
      }
      const id = row.id;
      const item = items.get(id);
      if (!item) continue;
      const { identity, kind, card, status } = item;
      if (terms) {
        const text = [
          item.title,
          group.binding?.name,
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
      overview &&
      !group.tabIds.length &&
      (board.groups.length > 1 || !!group.binding);
    if (!empty && !data.length) return [];
    const folded = !terms && view.folded.includes(group.id);
    return [
      {
        key: group.id,
        index,
        binding: group.binding,
        count: data.filter((row) => "pane" in row).length,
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
  bindingId?: string;
  source?: ReturnType<typeof sourceRef>;
  index: number;
  active: boolean;
};

export function sourceRef(binding: WorkspaceBinding, entry: SourceEntry) {
  return {
    bindingId: binding.id,
    entryId: entry.id,
    cycle: JSON.stringify([
      binding.workspaceId,
      binding.deviceId,
      entry.sourceIds,
      entry.target &&
        workspaceResourceKey(
          {
            serverId: "",
            workspaceId: binding.workspaceId,
            target: entry.target,
          },
          binding.deviceId,
        ),
      entry.reason,
    ]),
  };
}

export function currentEntry(
  board: Board,
  source: ReturnType<typeof sourceRef>,
) {
  const binding = board.groups.find(
    (g) => g.binding?.id === source.bindingId,
  )?.binding;
  const entry = binding?.entries.find((e) => e.id === source.entryId);
  return binding && entry && sourceRef(binding, entry).cycle === source.cycle
    ? entry
    : undefined;
}

export function removedTab(board: Board, pane: Pane): RemovedTab {
  const group = board.groups.find((g) => g.tabIds.includes(pane.id))!;
  const binding = boundGroup(board, pane.workspaceId)?.binding;
  const entry = binding?.entries.find((e) => e.paneId === pane.id);
  return {
    pane,
    groupId: group.id,
    bindingId: group.binding?.id,
    source: binding && entry ? sourceRef(binding, entry) : undefined,
    index: group.tabIds.indexOf(pane.id),
    active: group.activeTabId === pane.id,
  };
}

export function canRestoreTab(
  board: Board,
  { pane, groupId, bindingId, source }: RemovedTab,
) {
  const key = workspaceResourceKey(pane, "");
  return (
    board.groups.some((g) => g.id === groupId && g.binding?.id === bindingId) &&
    (!source || currentEntry(board, source)?.hidden === true) &&
    (!pane.followedBy || source?.bindingId === pane.followedBy) &&
    !board.panes.some(
      (other) =>
        other.id === pane.id || workspaceResourceKey(other, "") === key,
    )
  );
}

// Replay only the removed tab against the latest synced layout. Never put back
// an old board snapshot over edits from the desktop.
export function restoreRemovedTab(board: Board, removed: RemovedTab) {
  if (!canRestoreTab(board, removed)) return board;
  const { pane, groupId, index, active, source } = removed;
  let added = pane.followedBy
    ? board
    : addPane(board, pane, { groupId, background: !active });
  if (source) {
    added = restoreEntry(
      added,
      source.bindingId,
      source.entryId,
      pane.serverId,
      pane.id,
    );
    if (pane.followedBy && added.panes.some((p) => p.id === pane.id)) {
      added = {
        ...added,
        panes: added.panes.map((p) => (p.id === pane.id ? pane : p)),
      };
      if (active) added = activateTab(added, pane.id);
    }
  }
  return moveTab(added, pane.id, groupId, false, index);
}
