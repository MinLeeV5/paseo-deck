import test from "node:test";
import assert from "node:assert/strict";
import { join, pane } from "./workspace-fixture.mjs";
import { addPane, emptyBoard, boardSchema } from "../plugin/shared/model.ts";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";
import { closeDeckGroup } from "../plugin/client/workspace-close.ts";

test("closing an upgraded split removes its original tab too and respects keep-empty", () => {
  const first = addPane(emptyBoard, pane("a"));
  const bound = bindWorkspace(first, { ...join, upgrade: true });
  const board = addPane(bound, pane("other", "elsewhere"), {
    groupId: bound.groups[0].id,
    newGroupId: "free",
  });
  const close = closeDeckGroup(board, board.groups[0], true);
  const next = close(board);
  assert.deepEqual(next.groups[0].tabIds, []);
  assert.equal(next.groups[0].binding, undefined);
  assert.deepEqual(
    next.panes.map((p) => p.id),
    ["other"],
  );
  assert.deepEqual(next.groups[1], board.groups[1]);
  assert.deepEqual(close(next), next);
  boardSchema.parse(next);
});

test("a stale group close never deletes a new tab, a retargeted resource or a replacement binding", () => {
  const board = bindWorkspace(emptyBoard, join);
  const close = closeDeckGroup(board, board.groups[0], false);
  const extra = addPane(board, pane("later"));
  const newBinding = bindWorkspace(emptyBoard, { ...join, bindingId: "new" });
  const changed = bindWorkspace(emptyBoard, {
    ...join,
    entries: join.entries.map((e) => ({
      ...e,
      pane: { ...e.pane, target: { kind: "agent", agentId: "new-" + e.id } },
    })),
  });
  for (const other of [extra, changed, newBinding])
    assert.equal(close(other), other);
});
