import assert from "node:assert/strict";
import test from "node:test";
import {
  agentPageAtRest,
  agentTabIds,
  compactHeaderOverlap,
} from "../plugin/client/mobile/agent-navigation.ts";

test("swipe follows split and tab order, skipping other resources and detached tabs", () => {
  const board = {
    panes: [
      ["a", "agent"],
      ["term", "terminal"],
      ["draft", "draft"],
      ["b", "agent"],
      ["browser", "web_link"],
      ["f", "file"],
      ["c", "agent"],
      ["detached", "agent"],
    ].map(([id, kind]) => ({ id, target: { kind } })),
    groups: [
      { tabIds: ["c", "term", "draft", "a"], activeTabId: "term" },
      { tabIds: [] },
      { tabIds: ["browser", "missing", "f", "b"], activeTabId: "b" },
    ],
  };
  assert.deepEqual(agentTabIds(board), ["c", "a", "b"]);
  board.groups.reverse();
  assert.deepEqual(agentTabIds(board), ["b", "c", "a"]);
  assert.deepEqual(agentTabIds({ panes: [], groups: [] }), []);
});

test("compact header overlap preserves the status inset and accounts for large type", () => {
  assert.equal(compactHeaderOverlap(64, 1), 64);
  assert.equal(compactHeaderOverlap(88, 1), 64);
  assert.equal(compactHeaderOverlap(88, 0.85), 64);
  assert.equal(compactHeaderOverlap(98, 1.35), 74);
  assert.equal(compactHeaderOverlap(0, 1), 0);
  assert.equal(compactHeaderOverlap(56, 1), 0);
  assert.equal(compactHeaderOverlap(220, 1), 0);
});

test("page selection waits for a snap, tolerates pixel rounding and moves one Agent at most", () => {
  assert.equal(agentPageAtRest(389.7, 390, 0, 3), 1);
  assert.equal(agentPageAtRest(390.4, 390, 2, 3), 1);
  assert.equal(agentPageAtRest(0, 390, 1, 3), 0);
  assert.equal(agentPageAtRest(780, 390, 0, 3), 1);
  assert.equal(agentPageAtRest(0, 390, 2, 3), 1);
  assert.equal(agentPageAtRest(205, 390, 0, 3), null);
  assert.equal(agentPageAtRest(390, 390, 1, 3), null);
});

test("empty, single and edge pages never swipe outside the Deck", () => {
  assert.equal(agentPageAtRest(0, 0, 0, 0), null);
  assert.equal(agentPageAtRest(390, 390, 0, 1), null);
  assert.equal(agentPageAtRest(-390, 390, 0, 3), null);
  assert.equal(agentPageAtRest(1170, 390, 2, 3), null);
  assert.equal(agentPageAtRest(NaN, 390, 2, 3), null);
});
