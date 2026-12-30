import test from "node:test";
import assert from "node:assert/strict";
import { pane, join } from "./workspace-fixture.mjs";
import {
  workspaceStrip,
  stripLabel,
} from "../plugin/shared/workspace-strip.ts";
import { addPane, emptyBoard, restoreBoard } from "../plugin/shared/model.ts";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";

test("restored legacy and bound splits keep their real tab order, selection and layout", () => {
  const saved = bindWorkspace(addPane(emptyBoard, pane("a")), {
    ...join,
    upgrade: true,
  });
  const manual = addPane(addPane(emptyBoard, pane("a")), pane("b"));
  const legacy = { ...manual, version: 2, ratio: 0.65 };
  const empty = bindWorkspace(emptyBoard, { ...join, entries: [] });
  for (const value of [legacy, saved, empty]) {
    const board = restoreBoard(JSON.parse(JSON.stringify(value)));
    const snapshot = structuredClone(board);
    const [group] = board.groups;
    assert.deepEqual(
      workspaceStrip(board, group),
      value.groups[0].tabIds.map((id) => ({ kind: "tab", id })),
    );
    assert.equal(group.activeTabId, value.groups[0].activeTabId);
    assert.equal(board.ratio, value.ratio);
    assert.deepEqual(board, snapshot);
  }
});

test("virtual entries never mount or hold a fixed Deck number", () => {
  const board = bindWorkspace(addPane(emptyBoard, pane("a")), {
    ...join,
    entries: [
      ...join.entries,
      { id: "x", sourceIds: ["xx"], reason: "device" },
    ],
  });
  const strip = (b) => workspaceStrip(b, board.groups[1]);
  assert.deepEqual(
    strip(board).map((i) => i.kind),
    ["locate", "tab", "tab", "tab", "placeholder"],
  );
  assert.equal(stripLabel(strip(board)[0]), "↗ Deck 1");
  assert.equal(
    stripLabel(strip({ ...board, groups: board.groups.slice().reverse() })[0]),
    "↗ Deck 2",
  );
  assert.match(stripLabel(strip(board).at(-1)), /来源设备/);
});
