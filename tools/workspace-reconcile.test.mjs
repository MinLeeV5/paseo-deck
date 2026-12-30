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

test("draft conversion keeps one agent and manual ownership in either event order", async () => {
  const { addPane } = await import("../plugin/shared/model.ts");
  const { retargetWorkspacePane } = await import(
    "../plugin/shared/workspace-reconcile.ts"
  );
  const draft = {
    ...pane("draft"),
    target: { kind: "draft", draftId: "native" },
    deviceId: "desk",
  };
  const item = { ...entries("draft")[0], pane: draft };
  const agent = pane("result");
  const source = {
    ...join,
    entries: [{ ...item, id: "converted", pane: agent }],
  };
  for (const existing of [true, false])
    for (const manual of [true, false])
      for (const callbackFirst of [true, false]) {
        let board = bindWorkspace(
          existing ? addPane(emptyBoard, agent) : emptyBoard,
          { ...join, entries: [item] },
        );
        if (manual) board = moveTab(board, "draft", "free", true);
        const apply = (b) =>
          retargetWorkspacePane(b, "draft", agent.target, agent.title);
        const sync = (b) => reconcileWorkspace(b, stamp, source);
        board = callbackFirst ? sync(apply(board)) : apply(sync(board));
        boardSchema.parse(board);
        assert.equal(board.panes.length, 1);
        const only = board.panes[0];
        assert.equal(only.id, existing ? "result" : "draft");
        assert.equal(only.deviceId, undefined);
        assert.deepEqual(only.target, agent.target);
        assert.equal(
          only.followedBy,
          manual || existing ? undefined : stamp.bindingId,
        );
        const entry = board.groups.find((g) => g.binding).binding.entries[0];
        assert.equal(entry.paneId, only.id);
        assert.equal(entry.hidden, false);
      }
});
test("replacing the target of a hidden source ID starts a fresh visible tab", async () => {
  const { closeBoardTabs } = await import("../plugin/shared/model.ts");
  const hidden = closeBoardTabs(b, ["a"]);
  const next = reconcileWorkspace(hidden, stamp, {
    ...join,
    entries: [{ ...entries("z")[0], sourceIds: ["source-a"] }],
  });
  assert.deepEqual(next.groups[0].tabIds, ["z"]);
  assert.equal(next.groups[0].binding.entries[0].hidden, false);
  boardSchema.parse(next);
});
