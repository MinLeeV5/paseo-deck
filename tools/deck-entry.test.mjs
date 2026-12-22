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
} from "../plugin/shared/model.ts";
import {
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
