import test from "node:test";
import assert from "node:assert/strict";
import { join, pane, entries, stamp } from "./workspace-fixture.mjs";
import {
  moveTab,
  addPane,
  emptyBoard,
  boardSchema,
  closeBoardTabs,
  removeEmptyGroup,
} from "../plugin/shared/model.ts";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";
import { reconcileWorkspace } from "../plugin/shared/workspace-reconcile.ts";
import {
  restoreEntry,
  closeSelection,
  detachWorkspace,
  selectionFor,
} from "../plugin/shared/workspace-actions.ts";
import { workspaceStrip } from "../plugin/shared/workspace-strip.ts";
const b = bindWorkspace(addPane(emptyBoard, pane("a")), join);
test("virtual locations hide locally, never close another group", () => {
  const group = b.groups[1];
  assert.deepEqual(
    workspaceStrip(b, group).map((e) => e.kind),
    ["locate", "tab", "tab", "tab"],
  );
  const next = closeSelection(b, selectionFor(b, "b", "before"));
  assert.equal(next.panes.length, 4);
  assert.equal(workspaceStrip(next, next.groups[1]).length, 3);
  const restored = restoreEntry(next, stamp.bindingId, "entry-a");
  assert.equal(workspaceStrip(restored, restored.groups[1])[0].kind, "locate");
  boardSchema.parse(restored);
});
test("bulk only affects the confirmed items, does not detach or resurrect", () => {
  const selection = selectionFor(b, "", "all");
  const next = closeSelection(
    reconcileWorkspace(b, stamp, {
      ...join,
      entries: entries("a", "b", "c", "d", "e"),
    }),
    selection,
  );
  assert.deepEqual(
    next.panes.map((p) => p.id),
    ["e"],
  );
  const hidden = reconcileWorkspace(next, stamp, join);
  assert.equal(hidden.panes.length, 0);
  assert.equal(removeEmptyGroup(hidden, "right"), hidden);
  assert.equal(
    hidden.groups[0].binding.entries.every((e) => e.hidden),
    true,
  );
  const restored = restoreEntry(hidden, stamp.bindingId, "entry-b");
  assert.equal(restored.panes[0].followedBy, stamp.bindingId);
  boardSchema.parse(restored);
  const closed = reconcileWorkspace(hidden, stamp, { ...join, entries: [] });
  assert.equal(reconcileWorkspace(closed, stamp, join).panes.length, 4);
});
test("unbind retains manual tabs and removes followers, last group stays usable", () => {
  const moved = moveTab(b, "a", "right");
  const next = detachWorkspace(moved, stamp.bindingId);
  assert.deepEqual(
    next.panes.map((p) => p.id),
    ["a"],
  );
  assert.equal(next.groups[0].binding, undefined);
  boardSchema.parse(next);
  const all = closeBoardTabs(b, ["a", "b", "c", "d"]);
  assert.equal(all.groups[0].binding.id, stamp.bindingId);
  boardSchema.parse(all);
});
