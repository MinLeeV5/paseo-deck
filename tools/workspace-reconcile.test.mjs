import test from "node:test";
import assert from "node:assert/strict";
import { join, pane, entries, stamp } from "./workspace-fixture.mjs";
import {
  activateTab,
  moveTab,
  emptyBoard,
  boardSchema,
} from "../plugin/shared/model.ts";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";
import { reconcileWorkspace } from "../plugin/shared/workspace-reconcile.ts";
const b = bindWorkspace(emptyBoard, join);
const sync = (board, ...ids) =>
  reconcileWorkspace(board, stamp, { ...join, entries: entries(...ids) });
test("source appends without stealing focus, changes order only on user drag", () => {
  let board = moveTab(activateTab(b, "c"), "d", "group-main", false, 0);
  const result = sync(board, "b", "d", "a", "c", "e");
  assert.deepEqual(result.groups[0].tabIds, ["d", "a", "b", "c", "e"]);
  assert.equal(result.groups[0].activeTabId, "c");
  assert.equal(sync(result, "a", "b", "c", "d", "e"), result);
  assert.equal(sync(result, "a", "b", "d", "e").groups[0].activeTabId, "e");
  assert.equal(sync(result, "a", "b", "d").groups[0].activeTabId, "b");
  assert.equal(
    reconcileWorkspace(result, { ...stamp, epoch: 3 }, join),
    result,
  );
  boardSchema.parse(result);
});
test("manual tabs survive source closing and opening periods are independent", () => {
  const moved = moveTab(b, "a", "free", true);
  const result = sync(moved);
  assert.deepEqual(
    result.panes.map((p) => p.id),
    ["a"],
  );
  assert.equal(result.panes[0].followedBy, undefined);
  assert.equal(sync(result, "a", "x", "y").groups[0].activeTabId, "x");
  boardSchema.parse(sync(result, "a", "x", "y"));
});
