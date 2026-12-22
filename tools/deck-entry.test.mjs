import test from "node:test";
import assert from "node:assert/strict";
import {
  addDeckAgent,
  createBoardStore,
  workspaceDeckGroups,
} from "../plugin/client/deck-entry.ts";
import {
  emptyBoard,
  moveTab,
  removeTab,
  boardSchema,
  SPLIT_LIMIT_MESSAGE,
} from "../plugin/shared/model.ts";
import {
  addPanesToDestination,
  applyLayoutPreset,
  boardGeometry,
  resolveDeckDestination,
} from "../plugin/shared/layout.ts";

const entry = {
  serverId: "host",
  workspaceId: "workspace",
  agentId: "agent",
  title: "Task",
  workspaceName: "Project / Worktree",
  destination: "current",
};
const empty = () => structuredClone(emptyBoard);

test("native entry joins the last focused split and keeps its source identity", () => {
  const board = {
    ...empty(),
    groups: [
      { id: "left", tabIds: [], activeTabId: null },
      { id: "right", tabIds: [], activeTabId: null },
    ],
  };
  const result = addDeckAgent(board, entry, "right");
  assert.equal(result.groupId, "right");
  assert.equal(result.board.groups[1].activeTabId, result.paneId);
  assert.deepEqual(result.board.panes[0].target, {
    kind: "agent",
    agentId: "agent",
  });
  assert.equal(result.board.panes[0].workspaceId, "workspace");
  assert.equal(board.panes.length, 0);
});

test("native re-adding locates an existing Agent even when a new split is requested", () => {
  const first = addDeckAgent(empty(), entry);
  const again = addDeckAgent(first.board, { ...entry, destination: "new" });
  assert.equal(again.paneId, first.paneId);
  assert.equal(again.board.panes.length, 1);
  assert.equal(again.board.groups.length, first.board.groups.length);
});

test("native additions use an available group and respect the eight-split limit", () => {
  const initial = empty();
  assert.equal(
    addDeckAgent(initial, entry, "removed").groupId,
    initial.groups[0].id,
  );
  let board = initial;
  while (board.groups.length < 8) {
    board = addDeckAgent(board, {
      ...entry,
      agentId: `agent-${board.groups.length}`,
      destination: "new",
    }).board;
  }
  assert.throws(
    () =>
      addDeckAgent(board, { ...entry, agentId: "ninth", destination: "new" }),
    /分屏/,
  );
  assert.equal(
    addDeckAgent(board, { ...entry, agentId: "current" }).board.panes.length,
    board.panes.length + 1,
  );
});

test("native additions before screen mount and later Deck edits share the same host layout", () => {
  let loads = 0,
    updates = 0;
  const store = createBoardStore(() => {
    loads++;
    return empty();
  });
  const remove = store.subscribe(() => updates++);
  const first = addDeckAgent(store.read("host"), entry);
  store.publish("host", first.board);
  store.rememberFocus("host", first.groupId);
  const second = addDeckAgent(
    store.read("host"),
    { ...entry, agentId: "second" },
    store.readFocus("host"),
  );
  store.publish("host", second.board);
  store.publish("host", second.board);
  assert.equal(store.read("host").panes.length, 2);
  assert.equal(loads, 1);
  assert.equal(updates, 2);
  assert.equal(store.read("other-host").panes.length, 0);
  assert.equal(store.readFocus("other-host"), undefined);
  remove();
  store.publish("host", empty());
  assert.equal(updates, 2);
});

test("workspace badges follow the dragged Tab's split instead of its tab count", () => {
  let board = empty();
  for (const [agentId, workspaceId, destination] of [
    ["moving", "workspace", "current"],
    ["stay", "other", "current"],
    ["middle", "other", "new"],
    ["right", "other", "new"],
  ])
    board = addDeckAgent(board, {
      ...entry,
      agentId,
      workspaceId,
      destination,
    }).board;
  const moving = board.panes.find((pane) => pane.target.agentId === "moving");
  const store = createBoardStore(() => board);
  const seen = [];
  store.subscribe(() =>
    seen.push(workspaceDeckGroups(store.read("host"), "host", "workspace")),
  );
  assert.deepEqual(workspaceDeckGroups(board, "host", "workspace"), [1]);
  store.publish("host", moveTab(board, moving.id, board.groups[2].id));
  board = store.read("host");
  assert.deepEqual(seen, [[3]]);
  assert.deepEqual(workspaceDeckGroups(board, "host", "other"), [1, 2, 3]);
  assert.deepEqual(
    workspaceDeckGroups(board, "different-host", "workspace"),
    [],
  );
  board = removeTab(board, moving.id);
  assert.deepEqual(workspaceDeckGroups(board, "host", "workspace"), []);
});

test("workspace split locations stay unique and renumber when an empty source split closes", () => {
  let board = addDeckAgent(empty(), entry).board;
  board = addDeckAgent(board, {
    ...entry,
    agentId: "second",
    destination: "new",
  }).board;
  board = addDeckAgent(
    board,
    { ...entry, agentId: "third" },
    board.groups[1].id,
  ).board;
  assert.deepEqual(workspaceDeckGroups(board, "host", "workspace"), [1, 2]);
  board = moveTab(board, board.groups[0].tabIds[0], board.groups[1].id);
  assert.equal(board.groups.length, 1);
  assert.deepEqual(workspaceDeckGroups(board, "host", "workspace"), [1]);
});

test("auto destination fills empty splits before opening a new split", () => {
  const first = addDeckAgent(empty(), {
    ...entry,
    agentId: "ws-a-1",
    workspaceId: "ws-a",
    destination: "auto",
  });
  assert.equal(first.board.groups.length, 1);
  assert.equal(first.groupId, first.board.groups[0].id);

  // Kept empty slot should be reused, preferring focused empty slot.
  const withEmpty = {
    ...first.board,
    groups: [
      first.board.groups[0],
      { id: "empty-1", tabIds: [], activeTabId: null },
      { id: "empty-2", tabIds: [], activeTabId: null },
    ],
  };
  const intoFocused = addDeckAgent(
    withEmpty,
    {
      ...entry,
      agentId: "ws-b-1",
      workspaceId: "ws-b",
      destination: "auto",
    },
    "empty-2",
  );
  assert.equal(intoFocused.board.groups.length, 3);
  assert.equal(intoFocused.groupId, "empty-2");

  // Grid preset empty slots fill sequentially without creating a 5th split.
  let gridBoard = applyLayoutPreset(first.board, "grid");
  assert.equal(gridBoard.groups.length, 4);
  for (let i = 1; i <= 3; i++) {
    const added = addDeckAgent(gridBoard, {
      ...entry,
      agentId: `ws-grid-${i}`,
      workspaceId: `ws-grid-${i}`,
      destination: "auto",
    });
    assert.equal(added.groupId, gridBoard.groups[i].id);
    assert.equal(added.board.groups.length, 4);
    gridBoard = added.board;
  }
});

test("auto destination splits a single populated pane into two for same or different workspaces", () => {
  const initial = addDeckAgent(empty(), {
    ...entry,
    agentId: "a-1",
    workspaceId: "ws-a",
    destination: "auto",
  }).board;
  const sameWs = addDeckAgent(initial, {
    ...entry,
    agentId: "a-2",
    workspaceId: "ws-a",
    destination: "auto",
  });
  assert.equal(sameWs.board.groups.length, 2);
  assert.notEqual(sameWs.groupId, initial.groups[0].id);

  const otherWs = addDeckAgent(initial, {
    ...entry,
    agentId: "b-1",
    workspaceId: "ws-b",
    destination: "auto",
  });
  assert.equal(otherWs.board.groups.length, 2);
  assert.notEqual(otherWs.groupId, initial.groups[0].id);
});

test("auto destination groups matching workspaces and prefers focused or active matching splits", () => {
  let board = addDeckAgent(empty(), {
    ...entry,
    agentId: "a-1",
    workspaceId: "ws-a",
    destination: "auto",
  }).board;
  board = addDeckAgent(board, {
    ...entry,
    agentId: "b-1",
    workspaceId: "ws-b",
    destination: "auto",
  }).board;
  const groupA = board.groups[0].id;
  const groupB = board.groups[1].id;

  // Focused on B, adding another ws-a item still groups into A.
  const grouped = addDeckAgent(
    board,
    {
      ...entry,
      agentId: "a-2",
      workspaceId: "ws-a",
      destination: "auto",
    },
    groupB,
  );
  assert.equal(grouped.board.groups.length, 2);
  assert.equal(grouped.groupId, groupA);

  // When two splits contain ws-a, active matching split wins over background-only match.
  const bgAndActive = addDeckAgent(
    grouped.board,
    {
      ...entry,
      agentId: "b-2",
      workspaceId: "ws-b",
      destination: "current",
    },
    groupA,
  ).board;
  // groupA has [a-1, a-2, b-2], groupB has [b-1(active)].
  // When groupA's active tab is a-2 (not ws-b), adding ws-b picks groupB (active ws-b).
  const groupAFocusedOnA = {
    ...bgAndActive,
    groups: [
      {
        ...bgAndActive.groups[0],
        activeTabId: bgAndActive.groups[0].tabIds[1],
      },
      bgAndActive.groups[1],
    ],
  };
  assert.deepEqual(
    resolveDeckDestination(
      groupAFocusedOnA,
      { serverId: "host", workspaceId: "ws-b" },
      "auto",
      groupA,
    ),
    { kind: "group", groupId: groupB },
  );
  // Adding ws-b when focused on groupA which has active b-2 stays in groupA.
  assert.deepEqual(
    resolveDeckDestination(
      bgAndActive,
      { serverId: "host", workspaceId: "ws-b" },
      "auto",
      groupA,
    ),
    { kind: "group", groupId: groupA },
  );
});

test("auto destination expands new workspaces horizontally up to four equal columns", () => {
  const store = createBoardStore(() => empty());
  for (let i = 1; i <= 4; i++) {
    let seq = 0;
    const result = addDeckAgent(
      store.read("host"),
      {
        serverId: "host",
        workspaceId: `ws-${i}`,
        agentId: `agent-${i}`,
        title: `Task ${i}`,
        workspaceName: `WS ${i}`,
        destination: "auto",
      },
      store.readFocus("host"),
      () => `auto-${i}-${seq++}`,
    );
    const published = store.publish("host", result.board);
    store.rememberFocus("host", result.groupId);
    assert.equal(published.groups.length, i);
    assert.equal(boardSchema.safeParse(published).success, true);
    const geometry = boardGeometry(published, 1200, 800);
    const rects = [...geometry.rects.values()];
    assert.equal(rects.length, i);
    for (const rect of rects) {
      assert.equal(rect.height, 800);
      assert.ok(Math.abs(rect.width - 1200 / i) < 0.001);
    }
  }
  const focused = store.read("host").groups[1].id;
  const fifth = addDeckAgent(
    store.read("host"),
    {
      ...entry,
      workspaceId: "ws-5",
      agentId: "agent-5",
      destination: "auto",
    },
    focused,
  );
  assert.equal(fifth.board.groups.length, 4);
  assert.equal(fifth.groupId, focused);
});

test("auto destination respects two/three presets, eight-split cap, and deduplicates existing agents", () => {
  const twoBase = applyLayoutPreset(
    addDeckAgent(
      addDeckAgent(empty(), {
        ...entry,
        workspaceId: "ws-1",
        agentId: "a-1",
      }).board,
      { ...entry, workspaceId: "ws-2", agentId: "a-2", destination: "new" },
    ).board,
    "two",
  );
  const intoTwo = addDeckAgent(
    twoBase,
    { ...entry, workspaceId: "ws-3", agentId: "a-3", destination: "auto" },
    twoBase.groups[1].id,
  );
  assert.equal(intoTwo.board.groups.length, 2);
  assert.equal(intoTwo.groupId, twoBase.groups[1].id);

  let threeBase = applyLayoutPreset(intoTwo.board, "three");
  threeBase = addDeckAgent(
    threeBase,
    { ...entry, workspaceId: "ws-4", agentId: "a-4", destination: "auto" },
    threeBase.groups[0].id,
  ).board;
  assert.equal(threeBase.groups.length, 3);
  const intoThree = addDeckAgent(
    threeBase,
    { ...entry, workspaceId: "ws-5", agentId: "a-5", destination: "auto" },
    threeBase.groups[2].id,
  );
  assert.equal(intoThree.board.groups.length, 3);
  assert.equal(intoThree.groupId, threeBase.groups[2].id);

  let full = addDeckAgent(empty(), {
    ...entry,
    workspaceId: "ws-0",
    agentId: "agent-0",
    destination: "current",
  }).board;
  while (full.groups.length < 8) {
    full = addDeckAgent(full, {
      ...entry,
      workspaceId: `ws-${full.groups.length}`,
      agentId: `agent-${full.groups.length}`,
      destination: "new",
    }).board;
  }
  const intoFull = addDeckAgent(
    full,
    {
      ...entry,
      workspaceId: "ws-ninth",
      agentId: "ninth",
      destination: "auto",
    },
    full.groups[3].id,
  );
  assert.equal(intoFull.board.groups.length, 8);
  assert.equal(intoFull.groupId, full.groups[3].id);

  const existing = addDeckAgent(
    full,
    { ...entry, workspaceId: "ws-1", agentId: "agent-1", destination: "auto" },
    full.groups[5].id,
  );
  assert.equal(existing.board.panes.length, full.panes.length);
  assert.equal(existing.board.groups.length, 8);
  assert.equal(existing.groupId, full.groups[1].id);
});

const makeAgentPane = (id, workspaceId, agentId = id) => ({
  id,
  serverId: "host",
  workspaceId,
  workspaceName: workspaceId,
  title: id,
  target: { kind: "agent", agentId },
});

test("addPanesToDestination in auto mode fills empty splits, groups workspaces, caps at four equal columns, and activates first added per group", () => {
  const store = createBoardStore(() => empty());
  const emptyResult = addPanesToDestination(store.read("host"), [], "auto");
  assert.equal(emptyResult.board, store.read("host"));
  assert.deepEqual(emptyResult.paneIds, []);
  assert.equal(emptyResult.createdGroup, false);

  const withEmptySlot = {
    ...empty(),
    groups: [
      { id: "slot-1", tabIds: [], activeTabId: null },
      { id: "slot-2", tabIds: [], activeTabId: null },
    ],
  };
  let seq = 0;
  const panes = [
    makeAgentPane("p-a1", "ws-a"),
    makeAgentPane("p-a2", "ws-a"),
    makeAgentPane("p-b1", "ws-b"),
    makeAgentPane("p-b2", "ws-b"),
    makeAgentPane("p-c1", "ws-c"),
    makeAgentPane("p-d1", "ws-d"),
    makeAgentPane("p-e1", "ws-e"),
  ];
  const result = addPanesToDestination(withEmptySlot, panes, "auto", {
    focusedGroupId: "slot-1",
    makeGroupId: () => `auto-group-${seq++}`,
  });
  const published = store.publish("host", result.board);
  assert.equal(published.groups.length, 4);
  assert.equal(result.createdGroup, true);
  assert.equal(result.focusedGroupId, "slot-1");
  assert.equal(boardSchema.safeParse(published).success, true);

  const geometry = boardGeometry(published, 1200, 800);
  for (const rect of geometry.rects.values()) {
    assert.ok(Math.abs(rect.width - 300) < 0.001);
    assert.equal(rect.height, 800);
  }
  assert.deepEqual(published.groups[0].tabIds, ["p-a1", "p-d1", "p-e1"]);
  assert.equal(published.groups[0].activeTabId, "p-a1");
  assert.deepEqual(published.groups[1].tabIds, ["p-a2"]);
  assert.equal(published.groups[1].activeTabId, "p-a2");
  assert.deepEqual(published.groups[2].tabIds, ["p-b1", "p-b2"]);
  assert.equal(published.groups[2].activeTabId, "p-b1");
  assert.deepEqual(published.groups[3].tabIds, ["p-c1"]);
  assert.equal(published.groups[3].activeTabId, "p-c1");
});

test("addPanesToDestination in current mode appends all panes without splitting and activates the first added", () => {
  const initial = addDeckAgent(empty(), {
    ...entry,
    workspaceId: "ws-0",
    agentId: "existing",
  }).board;
  const panes = [makeAgentPane("p-1", "ws-a"), makeAgentPane("p-2", "ws-b")];
  const result = addPanesToDestination(initial, panes, "current", {
    focusedGroupId: initial.groups[0].id,
  });
  assert.equal(result.board.groups.length, 1);
  assert.equal(result.createdGroup, false);
  assert.equal(result.focusedGroupId, initial.groups[0].id);
  assert.deepEqual(result.board.groups[0].tabIds.slice(-2), ["p-1", "p-2"]);
  assert.equal(result.board.groups[0].activeTabId, "p-1");
});

test("addPanesToDestination in new mode opens a single split, handles leading duplicates, and enforces the eight-split limit", () => {
  const existingPane = makeAgentPane("existing-pane", "ws-0", "existing-agent");
  const initial = addDeckAgent(empty(), {
    ...entry,
    workspaceId: "ws-0",
    agentId: "existing-agent",
  }).board;
  let seq = 0;
  const result = addPanesToDestination(
    initial,
    [
      existingPane,
      makeAgentPane("new-1", "ws-a"),
      makeAgentPane("new-2", "ws-b"),
    ],
    "new",
    {
      focusedGroupId: initial.groups[0].id,
      makeGroupId: () => `batch-new-${seq++}`,
      splitDirection: "column",
    },
  );
  assert.equal(result.board.groups.length, 2);
  assert.equal(result.createdGroup, true);
  assert.equal(result.board.direction, "column");
  assert.equal(result.focusedGroupId, initial.groups[0].id);
  assert.deepEqual(result.board.groups[1].tabIds, ["new-1", "new-2"]);
  assert.equal(result.board.groups[1].activeTabId, "new-1");

  let full = addDeckAgent(empty(), {
    ...entry,
    workspaceId: "ws-0",
    agentId: "agent-0",
    destination: "current",
  }).board;
  while (full.groups.length < 8) {
    full = addDeckAgent(full, {
      ...entry,
      workspaceId: `ws-${full.groups.length}`,
      agentId: `agent-${full.groups.length}`,
      destination: "new",
    }).board;
  }
  assert.throws(
    () =>
      addPanesToDestination(
        full,
        [
          makeAgentPane("overflow-1", "ws-x"),
          makeAgentPane("overflow-2", "ws-y"),
        ],
        "new",
        {
          focusedGroupId: full.groups[0].id,
          makeGroupId: () => "overflow-group",
        },
      ),
    { message: SPLIT_LIMIT_MESSAGE },
  );
});
