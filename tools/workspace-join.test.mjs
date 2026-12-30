import test from "node:test";
import assert from "node:assert/strict";
import {
  workspaceMembership,
  workspaceBadgeLabel,
} from "../plugin/client/workspace-join.ts";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";
import { addPane, emptyBoard } from "../plugin/shared/model.ts";
import { join, pane } from "./workspace-fixture.mjs";
test("partial and empty bound groups have different badges", () => {
  const board = bindWorkspace(addPane(emptyBoard, pane("a")), {
    ...join,
    entries: [],
  });
  assert.deepEqual(workspaceMembership(board, "host", "w"), {
    groups: [1],
    bound: 2,
  });
});

test("only the bound position appears even after moving a tab to another split", async () => {
  const { moveTab } = await import("../plugin/shared/model.ts");
  const mixed = addPane(emptyBoard, pane("a"));
  assert.equal(workspaceBadgeLabel(emptyBoard, "host", "w"), "");
  assert.equal(workspaceBadgeLabel(mixed, "host", "w"), "Deck 1");
  const bound = bindWorkspace(mixed, join);
  assert.equal(workspaceBadgeLabel(bound, "host", "w"), "Deck 2");
  assert.equal(
    workspaceBadgeLabel(moveTab(bound, "b", "group-main"), "host", "w"),
    "Deck 2",
  );
});
