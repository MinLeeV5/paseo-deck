import { workspaceSchema, validBindings } from "./workspace-schema.ts";
import { z } from "zod";
import { legacyPreviewPath } from "./file-preview.ts";
import { mobilePageUrl } from "./mobile-deck.ts";
import {
  reconcileSplitTree,
  splitGroupIds,
  splitNodeSchema,
} from "./split-tree.ts";

export const MAX_SPLITS = 8;
export const AUTO_MAX_HORIZONTAL_SPLITS = 4;
export const SPLIT_LIMIT_MESSAGE = `最多显示 ${MAX_SPLITS} 个分屏，请先关闭一个分屏。`;
export const deckDestinationSchema = z.enum(["auto", "current", "new"]);
export type DeckDestination = z.infer<typeof deckDestinationSchema>;
const webUrl = z.string().refine((url) => mobilePageUrl(url) === url);

export const targetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("agent"), agentId: z.string().min(1) }),
  z.object({
    kind: z.literal("draft"),
    draftId: z.string().min(1),
    // Native forks carry their provider/model settings on the draft target.
    setup: z.record(z.string(), z.json()).optional(),
  }),
  z.object({ kind: z.literal("terminal"), terminalId: z.string().min(1) }),
  z.object({ kind: z.literal("browser"), browserId: z.string().min(1) }),
  z.object({
    kind: z.literal("web_link"),
    url: webUrl,
  }),
  z
    .object({
      kind: z.literal("plugin"),
      pluginId: z.string().min(1),
      panelId: z.string().min(1),
      context: z.enum(["workspace", "agent"]),
      agentId: z.string().min(1).optional(),
    })
    .refine(
      (target) => target.context !== "agent" || Boolean(target.agentId),
      "Agent 面板缺少会话 ID",
    ),
  z.object({
    kind: z.literal("file"),
    path: z.string().min(1),
    // The workspace file survives a host restart. Its browser and URL do not.
    preview: z.literal(true).optional(),
    lineStart: z.number().optional(),
    lineEnd: z.number().optional(),
  }),
  z.object({ kind: z.literal("files") }),
  z.object({
    kind: z.literal("working_diff"),
    focusPath: z.string().optional(),
  }),
  z.object({
    kind: z.literal("provider_subagent"),
    parentAgentId: z.string(),
    subagentId: z.string(),
  }),
]);

const storedPane = z.object({
  id: z.string().min(1),
  serverId: z.string().min(1),
  workspaceId: z.string().min(1),
  workspaceName: z.string(),
  title: z.string(),
  target: targetSchema,
  followedBy: z.string().min(1).optional(),
  // Moving a native private tab to a free split must not expose its native ID.
  privateTarget: z.literal(true).optional(),
  state: z.json().optional(),
  deviceId: z.string().min(1).optional(),
  sharedUrl: webUrl.optional(),
  presentation: z.enum(["tab", "inspector"]).optional(),
  openerTabId: z.string().optional(),
});
export const paneSchema = storedPane.transform(
  (pane): z.infer<typeof storedPane> => {
    if (pane.target.kind !== "browser" || !pane.sharedUrl) return pane;
    const path = legacyPreviewPath(pane.sharedUrl, pane.workspaceId);
    if (!path) return pane;
    const { sharedUrl, deviceId, state, ...rest } = pane;
    return { ...rest, target: { kind: "file", path, preview: true } };
  },
);
export const bindingSchema = workspaceSchema(targetSchema);
export type WorkspaceBinding = z.infer<typeof bindingSchema>;
export type SourceEntry = WorkspaceBinding["entries"][number];
export const groupSchema = z.object({
  binding: bindingSchema.optional(),
  id: z.string().min(1),
  tabIds: z.array(z.string().min(1)),
  activeTabId: z.string().nullable(),
});
const layoutShape = {
  panes: z.array(paneSchema),
  direction: z.enum(["row", "column"]),
  ratio: z.number().min(0.2).max(0.8),
  layout: z.enum(["auto", "two", "three", "four", "grid"]).optional(),
  columnWeights: z.array(z.number().positive().max(1)).min(1).max(8).optional(),
  rowWeights: z.array(z.number().positive().max(1)).min(1).max(8).optional(),
  splitTree: splitNodeSchema.optional(),
};
export const legacyBoardSchema = z.object({
  version: z.literal(1),
  ...layoutShape,
  // Each resource in v1 becomes a separate split during migration.
  panes: layoutShape.panes.max(MAX_SPLITS),
});
export const boardSchema = z
  .object({
    version: z.literal(3),
    ...layoutShape,
    groups: z.array(groupSchema).min(1).max(MAX_SPLITS),
  })
  .superRefine((board, context) => {
    const ids = new Set(board.panes.map((pane) => pane.id));
    const assigned = board.groups.flatMap((group) => group.tabIds);
    const leaves = board.splitTree ? splitGroupIds(board.splitTree) : null;
    if (
      !validBindings(board) ||
      ids.size !== board.panes.length ||
      new Set(assigned).size !== assigned.length ||
      assigned.length !== ids.size ||
      assigned.some((id) => !ids.has(id)) ||
      new Set(board.groups.map((group) => group.id)).size !==
        board.groups.length ||
      board.groups.some((group) =>
        group.tabIds.length
          ? !group.activeTabId || !group.tabIds.includes(group.activeTabId)
          : group.activeTabId !== null,
      ) ||
      (leaves &&
        (leaves.length !== board.groups.length ||
          new Set(leaves).size !== leaves.length ||
          leaves.some((id) => !board.groups.some((group) => group.id === id))))
    )
      context.addIssue({
        code: "custom",
        message: "分屏与 Tab 的资源身份无效",
      });
  });
export type Target = z.infer<typeof targetSchema>;
export type Pane = z.infer<typeof paneSchema>;
export type TabGroup = z.infer<typeof groupSchema>;
export type Board = z.infer<typeof boardSchema>;
export type RelatedTabs = "before" | "after" | "others";

export function relatedTabIds(
  board: Board,
  tabId: string,
  scope: RelatedTabs,
): string[] {
  const group = board.groups.find((group) => group.tabIds.includes(tabId));
  if (!group) return [];
  const index = group.tabIds.indexOf(tabId);
  if (scope === "before") return group.tabIds.slice(0, index);
  if (scope === "after") return group.tabIds.slice(index + 1);
  return group.tabIds.filter((id) => id !== tabId);
}
export function reconcileBoardLayout(board: Board): Board {
  if (!board.splitTree) return board;
  const splitTree = reconcileSplitTree(
    board.splitTree,
    board.groups.map((group) => group.id),
    board.direction === "row" ? "x" : "y",
  );
  return splitTree === board.splitTree ? board : { ...board, splitTree };
}
export function groupInspector(
  board: Board,
  group: TabGroup,
): { panel: Pane; opener: Pane } | null {
  const panel = board.panes.find((pane) => pane.id === group.activeTabId);
  if (
    panel?.target.kind !== "plugin" ||
    panel.presentation !== "inspector" ||
    !panel.openerTabId ||
    !group.tabIds.includes(panel.openerTabId)
  )
    return null;
  const opener = board.panes.find((pane) => pane.id === panel.openerTabId);
  return opener &&
    opener.target.kind !== "plugin" &&
    opener.workspaceId === panel.workspaceId
    ? { panel, opener }
    : null;
}
export const emptyBoard: Board = {
  version: 3,
  panes: [],
  groups: [{ id: "group-main", tabIds: [], activeTabId: null }],
  direction: "row",
  ratio: 0.5,
};

export function restoreBoard(value: unknown): Board | null {
  const current = boardSchema.safeParse(value);
  if (current.success) return current.data;
  if (
    value &&
    typeof value === "object" &&
    "version" in value &&
    value.version === 2
  ) {
    const upgraded = boardSchema.safeParse({ ...value, version: 3 });
    if (
      !upgraded.success ||
      upgraded.data.panes.some((p) => p.followedBy) ||
      upgraded.data.groups.some((g) => g.binding)
    )
      return null;
    return upgraded.data;
  }
  const legacy = legacyBoardSchema.safeParse(value);
  if (!legacy.success) return null;
  const migrated = boardSchema.safeParse({
    ...legacy.data,
    version: 3,
    groups: legacy.data.panes.length
      ? legacy.data.panes.map((pane) => ({
          id: `group:${pane.id}`,
          tabIds: [pane.id],
          activeTabId: pane.id,
        }))
      : emptyBoard.groups,
  });
  return migrated.success ? migrated.data : null;
}
export function resourceKey(
  pane: Pick<Pane, "serverId" | "workspaceId" | "target">,
): string {
  return `${pane.serverId}:${pane.workspaceId}:${JSON.stringify(pane.target)}`;
}
export function workspaceResourceKey(
  pane: Pick<Pane, "serverId" | "workspaceId" | "target" | "deviceId">,
  deviceId: string,
) {
  const parsed = targetSchema.parse(pane.target);
  const target =
    parsed.kind === "draft"
      ? { kind: "draft" as const, draftId: parsed.draftId }
      : parsed;
  const owner =
    target.kind === "draft" || target.kind === "browser"
      ? (pane.deviceId ?? deviceId)
      : null;
  return JSON.stringify([owner, pane.serverId, pane.workspaceId, target]);
}
export function activateTab(board: Board, tabId: string): Board {
  const group = board.groups.find((group) => group.tabIds.includes(tabId));
  if (!group || group.activeTabId === tabId) return board;
  return {
    ...board,
    groups: board.groups.map((item) =>
      item === group ? { ...item, activeTabId: tabId } : item,
    ),
  };
}
export function addPane(
  board: Board,
  pane: Pane,
  destination?: { groupId: string; newGroupId?: string; background?: boolean },
): Board {
  const requested = board.groups.find(
    (g) => g.id === (destination?.groupId ?? board.groups[0].id),
  );
  if (
    !destination?.newGroupId &&
    requested?.binding &&
    requested.binding.workspaceId !== pane.workspaceId
  )
    throw new Error("只能添加此工作区的资源。");
  const duplicate = board.panes.find(
    (item) =>
      workspaceResourceKey(item, pane.deviceId ?? "") ===
      workspaceResourceKey(pane, pane.deviceId ?? ""),
  );
  if (duplicate)
    return destination?.background ? board : activateTab(board, duplicate.id);
  if (destination?.newGroupId && board.groups.length >= MAX_SPLITS)
    throw new Error(SPLIT_LIMIT_MESSAGE);
  const groupId = destination?.groupId ?? board.groups[0].id;
  if (
    !destination?.newGroupId &&
    !board.groups.some((group) => group.id === groupId)
  )
    throw new Error("目标分屏已关闭，请重新选择。");
  return reconcileBoardLayout({
    ...board,
    panes: [...board.panes, pane],
    groups: destination?.newGroupId
      ? [
          ...board.groups,
          {
            id: destination.newGroupId,
            tabIds: [pane.id],
            activeTabId: pane.id,
          },
        ]
      : board.groups.map((group) =>
          group.id === groupId
            ? {
                ...group,
                ...(group.binding
                  ? {
                      binding: {
                        ...group.binding,
                        entries: group.binding.entries.map((e) =>
                          e.hidden &&
                          e.target &&
                          workspaceResourceKey(
                            {
                              ...pane,
                              target: e.target,
                              deviceId: group.binding!.deviceId,
                            },
                            "",
                          ) ===
                            workspaceResourceKey(pane, group.binding!.deviceId)
                            ? { ...e, paneId: pane.id, hidden: false }
                            : e,
                        ),
                      },
                    }
                  : {}),
                tabIds: [...group.tabIds, pane.id],
                activeTabId: destination?.background
                  ? (group.activeTabId ?? pane.id)
                  : pane.id,
              }
            : group,
        ),
  });
}
export function removeTab(board: Board, tabId: string): Board {
  const next = extractTab(board, tabId);
  if (next === board || !board.groups.some((g) => g.binding)) return next;
  return {
    ...next,
    groups: next.groups.map((g) => {
      if (!g.binding) return g;
      const entries = g.binding.entries.map((e) => {
        if (e.paneId !== tabId && e.beforeId !== tabId) return e;
        return {
          ...e,
          ...(e.paneId === tabId ? { hidden: true, paneId: undefined } : {}),
          ...(e.beforeId === tabId ? { beforeId: undefined } : {}),
        };
      });
      return { ...g, binding: { ...g.binding, entries } };
    }),
  };
}
function extractTab(board: Board, tabId: string): Board {
  const group = board.groups.find((group) => group.tabIds.includes(tabId));
  if (!group) return board;
  const index = group.tabIds.indexOf(tabId);
  const tabIds = group.tabIds.filter((id) => id !== tabId);
  return {
    ...board,
    panes: board.panes.filter((pane) => pane.id !== tabId),
    groups: board.groups.map((item) =>
      item === group
        ? {
            ...group,
            tabIds,
            activeTabId:
              group.activeTabId === tabId
                ? (tabIds[index] ?? tabIds[index - 1] ?? null)
                : group.activeTabId,
          }
        : item,
    ),
  };
}
export function removeEmptyGroup(board: Board, groupId: string): Board {
  const group = board.groups.find((group) => group.id === groupId);
  if (
    !group ||
    group.binding ||
    group.tabIds.length ||
    board.groups.length <= 1
  )
    return board;
  return reconcileBoardLayout({
    ...board,
    groups: board.groups.filter((group) => group.id !== groupId),
  });
}
export function closeBoardTabs(
  board: Board,
  tabIds: Iterable<string>,
  options?: { emptySplitBehavior?: "collapse" | "keep" },
): Board {
  const targetIds = new Set(tabIds);
  if (!targetIds.size) return board;
  const populatedBefore = new Set(
    board.groups.filter((group) => group.tabIds.length > 0).map((g) => g.id),
  );
  let next = board;
  for (const tabId of targetIds) next = removeTab(next, tabId);
  if ((options?.emptySplitBehavior ?? "collapse") === "collapse") {
    for (const group of next.groups) {
      if (populatedBefore.has(group.id) && group.tabIds.length === 0)
        next = removeEmptyGroup(next, group.id);
    }
  }
  return next;
}
export function removeWorkspaceTabs(
  board: Board,
  serverId: string,
  workspaceId: string,
  options?: { keepEmptyGroups?: boolean },
): Board {
  const tabIds = new Set(
    board.panes
      .filter(
        (pane) =>
          pane.serverId === serverId && pane.workspaceId === workspaceId,
      )
      .map((pane) => pane.id),
  );
  if (board.panes.length && !board.panes.some((p) => p.serverId === serverId))
    return board;
  const bound = board.groups.find(
    (g) => g.binding?.workspaceId === workspaceId,
  );
  if (bound)
    board = {
      ...board,
      groups: board.groups.map((g) =>
        g === bound ? { ...g, binding: undefined } : g,
      ),
    };
  if (bound && !bound.tabIds.length && !options?.keepEmptyGroups)
    board = removeEmptyGroup(board, bound.id);
  if (!tabIds.size) return board;
  return closeBoardTabs(board, tabIds, {
    emptySplitBehavior: options?.keepEmptyGroups ? "keep" : "collapse",
  });
}
export function promotePane(pane: Pane): Pane {
  if (!pane.followedBy) return pane;
  const deviceOnly =
    pane.target.kind === "draft" || pane.target.kind === "browser";
  return {
    ...pane,
    followedBy: undefined,
    ...(deviceOnly ? { privateTarget: true as const } : {}),
  };
}
export function moveTab(
  board: Board,
  tabId: string,
  destinationId: string,
  create = false,
  index?: number,
  options?: { keepEmptySource?: boolean },
): Board {
  const source = board.groups.find((group) => group.tabIds.includes(tabId));
  if (!source) return board;
  // The insertion index is measured after removing the moving Tab.
  const insert = (ids: string[]) => {
    const next = [...ids];
    const at =
      index === undefined || !Number.isFinite(index)
        ? ids.length
        : Math.max(0, Math.min(ids.length, Math.trunc(index)));
    next.splice(at, 0, tabId);
    return next;
  };
  if (source.id === destinationId) {
    if (index === undefined) return board;
    const tabIds = insert(source.tabIds.filter((id) => id !== tabId));
    if (tabIds.every((id, i) => id === source.tabIds[i])) return board;
    return {
      ...board,
      groups: board.groups.map((group) =>
        group === source ? { ...group, tabIds } : group,
      ),
    };
  }
  if (create && board.groups.some((group) => group.id === destinationId))
    return board;
  if (
    create &&
    board.groups.length >= MAX_SPLITS &&
    (source.binding || source.tabIds.length > 1 || options?.keepEmptySource)
  )
    throw new Error(SPLIT_LIMIT_MESSAGE);
  if (!create && !board.groups.some((group) => group.id === destinationId))
    return board;
  const target = board.groups.find((g) => g.id === destinationId);
  const pane = board.panes.find((p) => p.id === tabId);
  if (target?.binding && target.binding.workspaceId !== pane?.workspaceId)
    return board;
  const without = extractTab(board, tabId);
  const groups = without.groups
    .map((g) =>
      g.binding && g.binding.entries.some((e) => e.beforeId === tabId)
        ? {
            ...g,
            binding: {
              ...g.binding,
              entries: g.binding.entries.map((e) =>
                e.beforeId === tabId ? { ...e, beforeId: undefined } : e,
              ),
            },
          }
        : g,
    )
    .map((group) =>
      group.id === destinationId
        ? { ...group, tabIds: insert(group.tabIds), activeTabId: tabId }
        : group,
    );
  if (create)
    groups.push({ id: destinationId, tabIds: [tabId], activeTabId: tabId });
  return reconcileBoardLayout({
    ...board,
    panes: pane?.followedBy
      ? board.panes.map((p) => (p === pane ? promotePane(p) : p))
      : board.panes,
    groups:
      options?.keepEmptySource || source.binding
        ? groups
        : groups.filter(
            (group) => group.id !== source.id || group.tabIds.length > 0,
          ),
  });
}

// Resolve the current build, never a hard-coded Metro ID from another release.
export function findMetroModule(source: string, exportName: string): number {
  for (const pattern of [`.${exportName}=`, `\"${exportName}\"`]) {
    let offset = source.indexOf(pattern);
    while (offset !== -1) {
      const begin = source.lastIndexOf("\n__d(", offset);
      const end = source.indexOf("\n__d(", offset);
      if (begin >= 0) {
        const text = source.slice(begin, end < 0 ? undefined : end);
        const match = text.match(/},(\d+),\[[\d,]*\]\);\s*$/);
        if (match) return Number(match[1]);
      }
      offset = source.indexOf(pattern, offset + pattern.length);
    }
  }
  throw new Error(`此 Paseo 构建没有可识别的 ${exportName} 入口。`);
}
