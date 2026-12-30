import test from "node:test";
import assert from "node:assert/strict";
import {
  storeJoin,
  takeJoin,
  workspaceMembership,
} from "../plugin/client/workspace-join.ts";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";
import { addPane, emptyBoard } from "../plugin/shared/model.ts";
import { join, pane } from "./workspace-fixture.mjs";
test("a request can only be consumed once and by the same host", () => {
  const token = storeJoin("h", "w", "work");
  assert.equal(takeJoin("z", token), undefined);
  assert.equal(takeJoin("h", token).workspaceId, "w");
  assert.equal(takeJoin("h", token), undefined);
});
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
