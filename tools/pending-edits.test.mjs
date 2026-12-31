import test from "node:test";
import assert from "node:assert/strict";
import { pane } from "./workspace-fixture.mjs";
import { pendingEdits } from "../plugin/client/pending-edits.ts";
test("replaced editor keeps its mount isolated from new callbacks until discarded", () => {
  const p = { ...pane("editor"), target: { kind: "file", path: "old" } };
  const next = { ...p, target: { kind: "file", path: "new" } };
  const registry = pendingEdits();
  const old = registry.visit(p);
  registry.transition([p], [next], () => true);
  assert.deepEqual(registry.pending(), [{ key: old, pane: p }]);
  assert.notEqual(registry.visit(next), old);
  assert.equal(registry.active(old, p.id), false);
  registry.release(old);
  assert.deepEqual(registry.pending(), []);
  registry.allow([next], () => registry.transition([next], [], () => true));
  assert.deepEqual(registry.pending(), []);
});
test("unvisited tabs and clean views are released; unknown editors are retained", () => {
  const r = pendingEdits();
  const file = { ...pane("a"), target: { kind: "file", path: "a" } };
  const other = { ...file, id: "b" };
  r.visit(file);
  r.transition([file, other], [], () => undefined);
  assert.equal(r.pending().length, 1);
});
test("unsent drafts may not publish the native modified flag", () => {
  const r = pendingEdits();
  const d = { ...pane("draft"), target: { kind: "draft", draftId: "q" } };
  r.visit(d);
  r.transition([d], [], () => false);
  assert.equal(r.pending().length, 1);
});
