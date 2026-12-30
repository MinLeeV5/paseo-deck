import test from "node:test";
import assert from "node:assert/strict";
import { pane, join } from "./workspace-fixture.mjs";
import {
  workspaceStrip,
  stripLabel,
} from "../plugin/shared/workspace-strip.ts";
import { addPane, emptyBoard } from "../plugin/shared/model.ts";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";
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
