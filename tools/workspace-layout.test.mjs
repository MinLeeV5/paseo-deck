import test from "node:test";
import assert from "node:assert/strict";
import { join, pane } from "./workspace-fixture.mjs";
import { emptyBoard, boardSchema, moveTab } from "../plugin/shared/model.ts";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";
import {
  applyLayoutPreset,
  addPaneToDestination,
  canSplitTab,
  splitTab,
} from "../plugin/shared/layout.ts";
test("single joins bypass empty bindings and respect the split cap", () => {
  const b = bindWorkspace(emptyBoard, { ...join, entries: [] });
  const added = addPaneToDestination(b, pane("a"), "current").board;
  assert.equal(added.groups.length, 2);
  assert.equal(added.groups[0].binding.id, join.bindingId);
  assert.deepEqual(added.groups[0].tabIds, []);
  const next = addPaneToDestination(added, pane("b", "foreign"), "auto").board;
  assert.equal(moveTab(next, "b", b.groups[0].id), next);
  boardSchema.parse(next);
});
test("bound group uses an entire preset slot even when empty", () => {
  const b = bindWorkspace(emptyBoard, join);
  const b2 = bindWorkspace(b, {
    ...join,
    bindingId: "another",
    workspaceId: "w2",
    entries: [],
  });
  const c = addPaneToDestination(b2, pane("new"), "auto").board;
  assert.equal(applyLayoutPreset(c, "two"), c);
  const preset = applyLayoutPreset(c, "grid");
  assert.deepEqual(
    preset.groups.filter((g) => g.binding),
    b2.groups,
  );
  boardSchema.parse(preset);
});
test("can split last follower, cannot displace a binding at eight", () => {
  const b = bindWorkspace(emptyBoard, {
    ...join,
    entries: join.entries.slice(0, 1),
  });
  assert.ok(canSplitTab(b.groups, "a", "group-main"));
  const c = splitTab(b, "a", "group-main", "left", "free");
  assert.equal(c.groups.length, 2);
  assert.equal(c.panes[0].followedBy, undefined);
  assert.equal(
    canSplitTab(
      [
        ...b.groups,
        ...Array.from({ length: 7 }, (_, i) => ({
          id: String(i),
          tabIds: [],
          activeTabId: null,
        })),
      ],
      "a",
      "group-main",
    ),
    false,
  );
});
