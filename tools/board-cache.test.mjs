import test from "node:test";
import assert from "node:assert/strict";
import { boardCache } from "../plugin/client/board-cache.ts";
import { emptyBoard } from "../plugin/shared/model.ts";
test("local and shared migrate separately and corrupt values block writes", () => {
  const raw = new Map([
    ["paseo-deck:board:h", JSON.stringify({ ...emptyBoard, version: 2 })],
  ]);
  const cache = boardCache((k, v) => {
    if (v !== undefined) raw.set(k, v);
    return raw.get(k) ?? null;
  });
  assert.deepEqual(cache.read("h", "local"), emptyBoard);
  assert.equal(cache.read("h", "shared"), null);
  cache.save("h", "shared", { ...emptyBoard, ratio: 0.63 });
  assert.equal(cache.read("h", "local").ratio, 0.5);
  assert.equal(cache.read("h", "shared").ratio, 0.63);
  raw.set("paseo-deck:v3:local:h", "{bad");
  assert.throws(() => cache.read("h", "local"));
  assert.throws(() => cache.save("h", "local", emptyBoard));
  assert.equal(raw.get("paseo-deck:v3:local:h"), "{bad");
});

test("a local panel update replays only against the same resource and never revives a detached binding", async () => {
  const { paneStateEdit } = await import("../plugin/client/board-cache.ts");
  const { bindWorkspace } = await import(
    "../plugin/shared/workspace-binding.ts"
  );
  const { detachWorkspace } = await import(
    "../plugin/shared/workspace-actions.ts"
  );
  const { join, pane } = await import("./workspace-fixture.mjs");
  const original = bindWorkspace(emptyBoard, join);
  const edit = paneStateEdit(original.panes[0], { scroll: 34 });
  const detached = detachWorkspace(original, join.bindingId);
  assert.equal(edit(detached), detached);
  const replaced = { ...detached, panes: [{ ...pane("z"), id: "a" }] };
  assert.equal(edit(replaced), replaced);
  const resized = { ...original, ratio: 0.57 };
  const next = edit(resized);
  assert.equal(next.ratio, 0.57);
  assert.deepEqual(next.panes[0].state, { scroll: 34 });
  assert.equal(next.groups, resized.groups);
});
