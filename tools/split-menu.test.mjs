import assert from "node:assert/strict";
import test from "node:test";
import {
  changeLayout,
  closeConfirmedTabs,
  layoutChoices,
  moveChoices,
} from "../plugin/client/split-menu.ts";
import { mobileScriptRpc } from "../plugin/shared/mobile-deck.ts";
import { addPane, boardSchema, emptyBoard } from "../plugin/shared/model.ts";

function resource(id) {
  return {
    id,
    serverId: "host",
    workspaceId: "workspace",
    workspaceName: "sample",
    title: `Agent ${id}`,
    target: { kind: "agent", agentId: id },
  };
}
const board = ["a", "b", "c", "d", "e", "f"].reduce(
  (current, id) => addPane(current, resource(id)),
  emptyBoard,
);
const titleOf = (pane) => pane.title;

test("a background card moves its own tab, independently of the active one", () => {
  const [group] = board.groups;
  assert.notEqual(group.activeTabId, "b");
  const choices = moveChoices(board, group, "b", titleOf);
  assert.deepEqual(
    choices
      .filter((c) => c.command.kind === "reorder")
      .map((c) => c.command.index),
    [0, 2],
  );
  assert.deepEqual(
    choices
      .filter((c) => c.command.kind === "split" && !c.disabled)
      .map((c) => c.command.edge),
    ["right", "left", "top", "bottom"],
  );
  assert.deepEqual(moveChoices(board, group, "removed", titleOf), []);
});

test("a single tab cannot split itself, but can move to an empty split", () => {
  const layout = changeLayout(addPane(emptyBoard, resource("a")), "two");
  const [first, second] = layout.groups;
  const choices = moveChoices(layout, first, "a", titleOf);
  assert.equal(
    choices.filter((c) => c.command.kind === "split" && c.disabled).length,
    4,
  );
  assert.deepEqual(
    choices
      .filter((c) => c.command.kind === "move")
      .map((c) => c.command.destination),
    [second.id],
  );
  assert.ok(!choices.some((c) => c.command.kind === "reorder"));
});

test("the same layout choices preserve tab order and keep the selected card active", () => {
  assert.deepEqual(
    layoutChoices(board).map((c) => c.command),
    ["two", "three", "four", "grid", "column", "equal"],
  );
  for (const preset of ["two", "three", "four", "grid"]) {
    const layout = changeLayout(board, preset, "b");
    assert.deepEqual(
      layout.groups.flatMap((g) => g.tabIds),
      board.groups[0].tabIds,
    );
    assert.equal(
      layout.groups.find((g) => g.tabIds.includes("b")).activeTabId,
      "b",
    );
    assert.deepEqual(
      layoutChoices(layout)
        .filter((c) => c.selected)
        .map((c) => c.command),
      [preset],
    );
    boardSchema.parse(layout);
  }
});

test("equalize preserves split topology and switching to columns clears old sizing", () => {
  const layout = changeLayout(board, "two");
  const splitTree = {
    type: "split",
    axis: "x",
    ratio: 0.73,
    first: { type: "group", groupId: layout.groups[0].id },
    second: { type: "group", groupId: layout.groups[1].id },
  };
  const custom = {
    ...layout,
    layout: "auto",
    splitTree,
    ratio: 0.73,
    columnWeights: [0.73, 0.27],
  };
  const equal = changeLayout(custom, "equal");
  assert.deepEqual(equal.splitTree, { ...splitTree, ratio: 0.5 });
  assert.equal(equal.columnWeights, undefined);
  const column = changeLayout(custom, "column");
  assert.equal(column.splitTree, undefined);
  assert.equal(column.columnWeights, undefined);
  assert.equal(column.direction, "column");
  assert.deepEqual(
    layoutChoices(column)
      .filter((c) => c.selected)
      .map((c) => c.command),
    ["column"],
  );
  boardSchema.parse(column);
});

test("closing all affects only the tabs actually confirmed, even across devices", () => {
  const layout = changeLayout(board, "grid");
  const confirmed = layout.panes.map((p) => p.id);
  const updated = addPane(layout, resource("another-device"));
  const kept = closeConfirmedTabs(updated, confirmed);
  assert.deepEqual(
    kept.panes.map((p) => p.id),
    ["another-device"],
  );
  assert.deepEqual(
    kept.groups.flatMap((g) => g.tabIds),
    ["another-device"],
  );
  boardSchema.parse(kept);
  const empty = closeConfirmedTabs(layout, confirmed);
  assert.deepEqual(empty.groups, [
    { id: layout.groups[0].id, tabIds: [], activeTabId: null },
  ]);
  assert.equal(empty.layout, "auto");
  assert.equal(empty.panes.length, 0);
  boardSchema.parse(empty);
});

test("script RPC accepts only operations on a named workspace script", () => {
  const input = { workspaceId: "w", scriptName: "check", action: "start" };
  for (const action of ["start", "stop", "restart"]) {
    const expected = { ...input, action };
    assert.deepEqual(
      mobileScriptRpc.input.parse({
        ...expected,
        command: "ignored",
        cwd: "ignored",
      }),
      expected,
    );
  }
  for (const change of [
    { action: "exec" },
    { workspaceId: "" },
    { scriptName: "" },
  ]) {
    assert.equal(
      mobileScriptRpc.input.safeParse({ ...input, ...change }).success,
      false,
    );
  }
});
