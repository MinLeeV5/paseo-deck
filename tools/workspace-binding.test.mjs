import test from "node:test";
import assert from "node:assert/strict";
import { join, pane, entries } from "./workspace-fixture.mjs";
import { addPane, emptyBoard, boardSchema } from "../plugin/shared/model.ts";
import {
  bindWorkspace,
  previewWorkspace,
} from "../plugin/shared/workspace-binding.ts";
test("one group, reuse independent Agent, preserve original ID on opt-in move", () => {
  const initial = addPane(emptyBoard, { ...pane("a"), state: { draft: true } });
  const next = bindWorkspace(initial, join);
  assert.deepEqual(
    next.groups.map((g) => g.tabIds),
    [["a"], ["b", "c", "d"]],
  );
  assert.equal(next.groups[1].activeTabId, "b");
  assert.equal(next.groups[1].binding.entries[0].paneId, "a");
  assert.equal(bindWorkspace(next, join), next);
  assert.ok(boardSchema.safeParse(next).success);
  const moved = bindWorkspace(initial, { ...join, moveExisting: true });
  assert.deepEqual(moved.groups.at(-1).tabIds, ["a", "b", "c", "d"]);
  assert.equal(
    moved.panes.find((p) => p.id === "a"),
    initial.panes[0],
  );
  assert.equal(previewWorkspace(initial, join).movable.length, 1);
  assert.throws(() =>
    bindWorkspace(initial, {
      ...join,
      signature: previewWorkspace(emptyBoard, join).signature,
    }),
  );
});
test("empty bindings and placeholders take one slot each, cannot overwrite full Deck", () => {
  let board = emptyBoard;
  for (let i = 0; i < 8; i++)
    board = bindWorkspace(board, {
      ...join,
      bindingId: "id" + i,
      workspaceId: "w" + i,
      groupId: "g" + i,
      entries: [],
    });
  assert.equal(board.groups.length, 8);
  assert.equal(previewWorkspace(board, join).kind, "blocked");
  assert.throws(() => bindWorkspace(board, join));
  const b = bindWorkspace(emptyBoard, {
    ...join,
    entries: [
      { id: "x", sourceIds: ["x"], reason: "unsupported" },
      ...entries("a", "a"),
    ],
  });
  assert.deepEqual(b.groups[0].tabIds, ["a"]);
  assert.equal(b.groups[0].binding.entries[0].beforeId, "a");
  boardSchema.parse(b);
});

test("a delayed locator hide cannot close a manual tab that moved into the bound group", async () => {
  const { moveTab } = await import("../plugin/shared/model.ts");
  const { hideEntry } = await import("../plugin/shared/workspace-actions.ts");
  const original = bindWorkspace(addPane(emptyBoard, pane("a")), join);
  const moved = moveTab(original, "a", "right");
  assert.equal(hideEntry(moved, join.bindingId, "entry-a"), moved);
});

test("sidebar upgrades the original split in place even at the split cap and preserves the selected tab", () => {
  const saved = { ...pane("b"), state: { scroll: 99 } };
  let start = addPane(emptyBoard, saved);
  for (let i = 1; i < 8; i++)
    start = bindWorkspace(start, {
      ...join,
      entries: [],
      workspaceId: "other" + i,
      bindingId: "other" + i,
      groupId: "slot" + i,
    });
  const fromSidebar = { ...join, upgrade: true, focusedEntry: "entry-d" };
  const result = bindWorkspace(start, fromSidebar);
  assert.equal(result.groups.length, 8);
  assert.equal(result.groups[0].id, start.groups[0].id);
  assert.equal(result.groups[0].binding.workspaceId, "w");
  assert.equal(result.groups[0].activeTabId, "b");
  assert.equal(
    result.panes.find((p) => p.id === "b"),
    start.panes[0],
  );
  assert.equal(result.panes.length, 4);
  assert.deepEqual(result.groups.slice(1), start.groups.slice(1));
  assert.equal(bindWorkspace(result, fromSidebar), result);
  boardSchema.parse(result);
});
test("mixed splits keep other workspaces while moving this workspace's manual tabs, including tabs absent in the native snapshot", () => {
  const first = addPane(
    addPane(addPane(emptyBoard, pane("a")), pane("history")),
    pane("other", "other-workspace"),
  );
  const next = bindWorkspace(first, { ...join, upgrade: true });
  assert.deepEqual(next.groups[0].tabIds, ["other"]);
  assert.equal(next.groups[0].activeTabId, "other");
  assert.equal(next.groups[0].binding, undefined);
  assert.deepEqual(
    new Set(next.groups[1].tabIds),
    new Set(["a", "b", "c", "d", "history"]),
  );
  assert.equal(next.panes.length, 6);
  assert.equal(next.groups[1].binding.entries[0].paneId, "a");
  assert.equal(next.panes.find((p) => p.id === "a").followedBy, undefined);
  boardSchema.parse(next);
});
test("a mixed workspace cannot displace any tab when no free split is available", () => {
  let start = addPane(addPane(emptyBoard, pane("a")), pane("other", "other"));
  for (let i = 1; i < 8; i++)
    start = bindWorkspace(start, {
      ...join,
      entries: [],
      workspaceId: "w" + i,
      bindingId: "b" + i,
      groupId: "g" + i,
    });
  const before = structuredClone(start);
  assert.throws(
    () => bindWorkspace(start, { ...join, upgrade: true }),
    /自由分屏/,
  );
  assert.deepEqual(start, before);
});
