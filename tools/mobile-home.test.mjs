import assert from "node:assert/strict";
import test from "node:test";
import {
  canRestoreTab,
  defaultHome,
  homeItem,
  homeSections,
  removedTab,
  restoreRemovedTab,
  reviewStep,
} from "../plugin/client/mobile/home-model.ts";
import {
  addPane,
  removeTab,
  emptyBoard,
  boardSchema,
} from "../plugin/shared/model.ts";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";
import { detachWorkspace } from "../plugin/shared/workspace-actions.ts";
import { reconcileWorkspace } from "../plugin/shared/workspace-reconcile.ts";
import { agentTabIds } from "../plugin/client/mobile/agent-navigation.ts";
import { join, stamp, pane as workspacePane } from "./workspace-fixture.mjs";

const agents = [
  {
    id: "review",
    status: "running",
    title: "核对订单金额",
    pendingPermissions: [{ id: "req" }],
  },
  { id: "failed", status: "error", title: "检查会话" },
  { id: "busy", status: "initializing", title: "重试请求" },
  { id: "idle", status: "idle", title: "未读", attentionReason: "finished" },
  {
    id: "prompt",
    status: "idle",
    attentionReason: "permission",
    title: "确认操作",
  },
];
const directory = {
  projects: [],
  terminals: [],
  agents,
  workspaces: [
    { id: "a", projectId: "deck", projectDisplayName: "Paseo", name: "main" },
    {
      id: "b",
      projectId: "harbor",
      projectDisplayName: "Harbor",
      name: "checkout",
    },
  ],
};
function pane(id, workspaceId = "a", target = { kind: "agent", agentId: id }) {
  return {
    id,
    title: id,
    serverId: "host",
    workspaceId,
    workspaceName: "Paseo / main",
    target,
  };
}
const board = {
  version: 3,
  direction: "row",
  ratio: 0.5,
  panes: [
    pane("busy"),
    pane("failed"),
    pane("review", "b"),
    pane("idle"),
    pane("prompt", "b"),
    pane("config", "b", { kind: "file", path: "src/settings.ts" }),
    pane("preview", "a", { kind: "web_link", url: "http://localhost:8080/" }),
    pane("draft", "a", { kind: "draft", draftId: "new" }),
  ],
  groups: [
    {
      id: "one",
      tabIds: ["prompt", "busy", "config", "preview"],
      activeTabId: "busy",
    },
    { id: "empty", tabIds: [], activeTabId: null },
    {
      id: "three",
      tabIds: ["idle", "review", "failed", "draft"],
      activeTabId: "review",
    },
  ],
};
const items = new Map(board.panes.map((p) => [p.id, homeItem(p, directory)]));
const result = (overrides = {}) =>
  homeSections(board, items, { ...defaultHome, ...overrides });
const ids = ({ sections }) =>
  sections.flatMap((section) => section.data.map((item) => item.pane.id));

test("overview follows split and tab order and keeps empty splits and desktop tabs", () => {
  const r = result();
  assert.deepEqual(
    ids(r),
    board.groups.flatMap((g) => g.tabIds),
  );
  assert.deepEqual(
    r.sections.map((s) => [s.key, s.count, s.activeTabId]),
    [
      ["one", 4, "busy"],
      ["empty", 0, null],
      ["three", 4, "review"],
    ],
  );
  assert.equal(items.get("draft").card, null);
  assert.deepEqual(ids(result({ kind: "browser" })), ["preview"]);
  assert.deepEqual(
    homeSections(
      { ...board, panes: [], groups: [board.groups[1]] },
      new Map(),
      defaultHome,
    ).sections,
    [],
  );
});

test("folding and status views do not change the board or counts, waiting overrides running", () => {
  const before = structuredClone(board);
  const r = result({ folded: ["one"] });
  assert.equal(r.sections[0].data.length, 0);
  assert.equal(r.sections[0].count, 4);
  assert.deepEqual(r.counts, { all: 8, pending: 3, running: 1 });
  assert.deepEqual(r.pending, ["prompt", "review", "failed"]);
  assert.deepEqual(ids(result({ status: "pending" })), r.pending);
  assert.deepEqual(ids(result({ status: "running" })), ["busy"]);
  assert.deepEqual(board, before);
});
test("status counts follow combined filters and missing split or project scopes expire", () => {
  const r = result({ projectId: "harbor", kind: "agent", groupId: "three" });
  assert.deepEqual(r.counts, { all: 1, pending: 1, running: 0 });
  assert.deepEqual(r.pending, ["review"]);
  assert.equal(r.sections[0].index, 2);
  assert.deepEqual(
    ids(result({ projectId: "gone", groupId: "closed" })),
    ids(result()),
  );
  assert.deepEqual(ids(result({ projectId: "harbor", kind: "file" })), [
    "config",
  ]);
});
test("search spans collapsed and filtered sections and matches all terms in any order", () => {
  const view = {
    query: "  订单  HARBOR   checkout ",
    status: "running",
    kind: "file",
    groupId: "one",
    folded: ["three"],
  };
  assert.deepEqual(ids(result(view)), ["review"]);
  assert.deepEqual(ids(result({ query: "settings.TS" })), ["config"]);
  assert.deepEqual(ids(result({ query: "localhost" })), ["preview"]);
  assert.deepEqual(ids(result({ query: "" })), ids(result()));
  assert.deepEqual(ids(result({ query: "other project" })), []);
});
test("review skips requests handled elsewhere, waits on missing metadata and excludes new requests", () => {
  const queue = result().pending;
  const changed = new Map(items);
  changed.set("review", { ...items.get("review"), status: "running" });
  changed.set("busy", { ...items.get("busy"), status: "needs_input" });
  assert.deepEqual(reviewStep(queue, changed), {
    resolved: false,
    remaining: ["failed"],
  });
  changed.set("prompt", homeItem(items.get("prompt").pane));
  assert.equal(reviewStep(queue, changed).resolved, false);
  changed.set("prompt", { ...items.get("prompt"), status: "recent" });
  assert.equal(reviewStep(queue, changed).resolved, true);
  changed.delete("failed");
  assert.deepEqual(reviewStep(queue, changed), {
    resolved: true,
    remaining: [],
  });
});
test("undo reinserts in place while preserving other synced changes", () => {
  const removed = {
    pane: items.get("review").pane,
    groupId: "three",
    index: 1,
    active: true,
  };
  const next = addPane(removeTab(board, "review"), pane("desktop"), {
    groupId: "one",
  });
  const restored = restoreRemovedTab(next, removed);
  assert.deepEqual(restored.groups[2], board.groups[2]);
  assert.deepEqual(restored.groups[0], next.groups[0]);
  assert.equal(restoreRemovedTab(restored, removed), restored);
  const duplicate = addPane(
    next,
    { ...removed.pane, id: "re-added" },
    { groupId: "one" },
  );
  assert.equal(canRestoreTab(next, removed), true);
  assert.equal(canRestoreTab(duplicate, removed), false);
  assert.equal(restoreRemovedTab(duplicate, removed), duplicate);
  const closed = { ...next, groups: next.groups.slice(0, 2) };
  assert.equal(restoreRemovedTab(closed, removed), closed);
});
test("undo of an inactive tab keeps the selected tab intact", () => {
  const removed = {
    pane: items.get("prompt").pane,
    groupId: "one",
    index: 0,
    active: false,
  };
  const restored = restoreRemovedTab(removeTab(board, "prompt"), removed);
  assert.deepEqual(restored.groups, board.groups);
});

test("a lone empty binding keeps its mobile section without fake cards", () => {
  const current = bindWorkspace(emptyBoard, { ...join, entries: [] });
  const { sections, counts } = homeSections(current, new Map(), defaultHome);
  assert.equal(sections.length, 1);
  assert.equal(sections[0].binding.name, "订单");
  assert.equal(sections[0].count, 0);
  assert.equal(counts.all, 0);
  for (const filters of [
    { status: "pending" },
    { kind: "file" },
    { query: "x" },
  ]) {
    assert.equal(
      homeSections(current, new Map(), { ...defaultHome, ...filters }).sections
        .length,
      0,
    );
  }
});

test("mobile locators and unsupported entries keep strip order without repeating agents or status", () => {
  const current = bindWorkspace(addPane(emptyBoard, workspacePane("a")), {
    ...join,
    entries: [
      join.entries[0],
      { id: "native", sourceIds: ["x"], reason: "unsupported" },
      join.entries[1],
    ],
  });
  const tabs = new Map(current.panes.map((p) => [p.id, homeItem(p)]));
  const { sections, counts, pending } = homeSections(
    current,
    tabs,
    defaultHome,
  );
  assert.deepEqual(
    sections[1].data.map((row) =>
      row.entry ? [row.kind, row.number] : row.pane.id,
    ),
    [["locate", 1], ["placeholder", undefined], "b"],
  );
  assert.deepEqual(agentTabIds(current), ["a", "b"]);
  assert.deepEqual(counts, { all: 2, pending: 0, running: 0 });
  assert.deepEqual(pending, []);
  assert.equal(sections[1].count, 1);
});

test("undo follows the original source cycle only and restores the active follower in place", () => {
  const current = bindWorkspace(emptyBoard, join);
  const removed = removedTab(current, current.panes[1]);
  const hidden = removeTab(current, "b");
  const restored = restoreRemovedTab(hidden, removed);
  assert.equal(restored.groups[0].activeTabId, "b");
  assert.deepEqual(restored.groups[0].tabIds, current.groups[0].tabIds);
  assert.equal(
    restored.panes.find((p) => p.id === "b").followedBy,
    join.bindingId,
  );
  assert.equal(restored.groups[0].binding.entries[1].hidden, false);
  boardSchema.parse(restored);
  const detached = detachWorkspace(hidden, join.bindingId);
  const rebound = bindWorkspace(detached, {
    ...join,
    bindingId: "next",
    entries: [],
  });
  const replacement = (change) =>
    reconcileWorkspace(hidden, stamp, {
      ...join,
      entries: join.entries.map((e, i) => (i === 1 ? { ...e, ...change } : e)),
    });
  for (const stale of [
    detached,
    rebound,
    replacement({ sourceIds: ["reopened"], id: "new" }),
    replacement({ pane: workspacePane("other") }),
  ]) {
    assert.equal(canRestoreTab(stale, removed), false);
    assert.equal(restoreRemovedTab(stale, removed), stale);
  }
});

test("undo of a manual tab reinstates its original locator or in-group entry without changing ownership", () => {
  for (const moveExisting of [true, false]) {
    const current = bindWorkspace(addPane(emptyBoard, workspacePane("a")), {
      ...join,
      moveExisting,
    });
    const removed = removedTab(current, current.panes[0]);
    const hidden = removeTab(current, "a");
    const restored = restoreRemovedTab(hidden, removed);
    const source = restored.groups.at(-1).binding.entries[0];
    assert.equal(source.hidden, false);
    assert.equal(source.paneId, "a");
    assert.equal(
      restored.panes.find((p) => p.id === "a").followedBy,
      undefined,
    );
    assert.equal(restored.groups[moveExisting ? 1 : 0].tabIds[0], "a");
    boardSchema.parse(restored);
  }
});

test("a hidden replacement using the previous binding, entry and pane IDs cannot be undone", () => {
  const source = bindWorkspace(emptyBoard, join);
  const removed = removedTab(source, source.panes[0]);
  const hidden = removeTab(source, "a");
  for (const replacement of [
    { sourceIds: ["new-cycle"] },
    { target: { kind: "agent", agentId: "renamed" } },
  ]) {
    const stale = structuredClone(hidden);
    Object.assign(stale.groups[0].binding.entries[0], replacement);
    assert.equal(canRestoreTab(stale, removed), false);
    assert.equal(restoreRemovedTab(stale, removed), stale);
  }
});
