import test from "node:test";
import assert from "node:assert/strict";
import {
  workspaceMembership,
  workspaceBadgeLabel,
  workspaceEntry,
  focusOpenDeck,
  registerWorkspaceFocus,
} from "../plugin/client/workspace-join.ts";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";
import { addPane, emptyBoard } from "../plugin/shared/model.ts";
import { join, pane } from "./workspace-fixture.mjs";

test("only the active Deck on the right host handles a workspace jump in place", () => {
  const leave = registerWorkspaceFocus("host", () => false);
  const current = registerWorkspaceFocus(
    "host",
    (bindingId) => bindingId === "bound",
  );
  leave();
  assert.equal(focusOpenDeck("other", "bound"), false);
  assert.equal(focusOpenDeck("host", "missing"), false);
  assert.equal(focusOpenDeck("host", "bound"), true);
  current();
  assert.equal(focusOpenDeck("host", "bound"), false);
});

test("entering a joined workspace follows the binding and preserves the active tab after an upgrade", () => {
  const first = addPane(emptyBoard, pane("a"));
  const board = bindWorkspace(first, { ...join, upgrade: true });
  const elsewhere = addPane(board, pane("other", "other"), {
    groupId: board.groups[0].id,
    newGroupId: "left",
  });
  const reordered = elsewhere.groups.slice().reverse();
  assert.deepEqual(workspaceEntry(reordered, join.bindingId), {
    groupId: first.groups[0].id,
    tabId: "a",
    control: "split-tab-a",
  });
  assert.equal(workspaceEntry(reordered, "expired"), undefined);
  assert.equal(workspaceEntry(first.groups, undefined), undefined);
  assert.equal(workspaceEntry(first.groups, join.bindingId), undefined);
});

test("a bound split without tabs focuses its own add button, never a standalone tab", () => {
  const board = bindWorkspace(addPane(emptyBoard, pane("a")), {
    ...join,
    entries: [],
  });
  assert.deepEqual(workspaceEntry(board.groups, join.bindingId), {
    groupId: "right",
    tabId: null,
    control: "split-add-right",
  });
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
