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
test("removing a binding closes its manual and followed tabs but leaves external tabs alone", () => {
  const mixed = addPane(b, pane("manual"), { groupId: "right" });
  const next = detachWorkspace(mixed, stamp.bindingId);
  assert.deepEqual(next.panes, [pane("a")]);
  assert.equal(next.groups.length, 1);
  assert.deepEqual(next.groups[0], b.groups[0]);
  boardSchema.parse(next);
  const moved = moveTab(b, "a", "right");
  const last = detachWorkspace(moved, stamp.bindingId);
  assert.equal(last.panes.length, 0);
  assert.equal(last.groups.length, 1);
  assert.equal(last.groups[0].binding, undefined);
  boardSchema.parse(last);
  const all = closeBoardTabs(b, ["a", "b", "c", "d"]);
  assert.equal(all.groups[0].binding.id, stamp.bindingId);
  boardSchema.parse(all);
});
test("a virtual entry moved in during confirmation is not part of the original selection", () => {
  const selected = selectionFor(b, "b", "before");
  const moved = moveTab(b, "a", "right");
  assert.ok(closeSelection(moved, selected).panes.some((p) => p.id === "a"));
});
test("a source merging into a hidden resource preserves its opened period", () => {
  const hidden = closeBoardTabs(b, ["b"]);
  const result = reconcileWorkspace(hidden, stamp, {
    ...join,
    entries: [{ ...entries("b")[0], sourceIds: ["source-a", "source-b"] }],
  });
  assert.equal(result.groups.at(-1).binding.entries[0].hidden, true);
});
test("selecting a hidden target manually restores its reference", () => {
  const hidden = closeBoardTabs(b, ["b"]);
  const result = addPane(hidden, pane("b"), { groupId: "right" });
  const e = result.groups.at(-1).binding.entries[1];
  assert.equal(e.hidden, false);
  assert.equal(e.paneId, "b");
  boardSchema.parse(result);
});
