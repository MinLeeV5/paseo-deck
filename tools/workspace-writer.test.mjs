import test from "node:test";
import assert from "node:assert/strict";
import { takeWriter, advanceEpoch } from "../plugin/client/workspace-writer.ts";
import { stamp, join } from "./workspace-fixture.mjs";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";
import { emptyBoard } from "../plugin/shared/model.ts";
test("only the lock owner can claim the next epoch, no owner when unavailable", async () => {
  let busy = false;
  const locks = {
    async request(k, o, cb) {
      if (busy) return cb(null);
      busy = true;
      try {
        return await cb({});
      } finally {
        busy = false;
      }
    },
  };
  const first = await takeWriter(locks, "desk");
  assert.ok(first.held());
  assert.equal(await takeWriter(locks, "desk"), null);
  first.release();
  await new Promise((r) => setTimeout(r, 0));
  const second = await takeWriter(locks, "desk");
  assert.ok(second.held());
  const board = bindWorkspace(emptyBoard, join);
  const next = advanceEpoch(board, stamp);
  assert.equal(next.groups[0].binding.epoch, 2);
  assert.equal(advanceEpoch(next, stamp), next);
  second.release();
  assert.equal(await takeWriter(null, "desk"), null);
});
