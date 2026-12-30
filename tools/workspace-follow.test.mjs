import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { workspaceController } from "../plugin/client/workspace-follow.ts";
import { emptyBoard } from "../plugin/shared/model.ts";
import { detachWorkspace } from "../plugin/shared/workspace-actions.ts";
function context() {
  let board = emptyBoard,
    writes = 0,
    items = ["a", "b"],
    notify = () => {},
    stops = 0;
  let online = true;
  let held = false,
    notifyBoard = () => {};
  const controller = workspaceController({
    hostId: "host",
    deviceId: "desk",
    scope: "shared",
    read: () => board,
    watch: (cb) => {
      notifyBoard = cb;
      return () => {};
    },
    edit: (f) => {
      const b = f(board);
      if (b !== board) {
        writes++;
        board = b;
        notifyBoard();
      }
      return board;
    },
    confirm: async (f) => {
      const b = f(board);
      if (b === board) return "stale";
      board = b;
      writes++;
      notifyBoard();
      return "saved";
    },
    source: async () => ({
      get: async () =>
        online
          ? {
              status: "ready",
              tabs: items.map((id) => ({
                id: "secret-" + id,
                panelId: "paseo/agent",
                params: { agentId: id },
              })),
              focusedTabId: null,
            }
          : { status: "offline" },
      subscribe: (cb) => {
        notify = cb;
        return () => {
          stops++;
        };
      },
    }),
    locks: {
      request: async (k, o, f) => {
        if (held) return f(null);
        held = true;
        try {
          await f({});
        } finally {
          held = false;
        }
      },
    },
  });
  function update() {
    notifyBoard();
  }

  return {
    controller,
    read: () => board,
    count: () => writes,
    stops: () => stops,
    update,
    change: async (next, live = true) => {
      items = next;
      online = live;
      notify();
      await wait(70);
    },
    detach: () => {
      board = detachWorkspace(board, board.groups[0].binding.id);
      update();
    },
  };
}
test("preview does not write, live following ignores offline empties and late notifications", async (t) => {
  const c = context();
  t.after(() => c.controller.dispose());
  const preview = await c.controller.prepare("w", "work");
  assert.equal(c.count(), 0);
  assert.equal(await c.controller.confirm(preview, false), "group-main");
  await c.change(["a", "b"]);
  assert.equal(c.count(), 1);
  assert.ok(!JSON.stringify(c.read()).includes("secret-"));
  await c.change([], false);
  assert.equal(c.read().panes.length, 2);
  await c.change(["b", "c", "d"]);
  assert.equal(c.read().panes.length, 3);
  c.detach();
  await c.change(["a"]);
  assert.equal(c.read().panes.length, 0);
  assert.equal(c.stops(), 1);
});
test("a changed preview never silently binds", async (t) => {
  const c = context();
  t.after(() => c.controller.dispose());
  const preview = await c.controller.prepare("w", "work");
  await c.change(["z"]);
  await assert.rejects(c.controller.confirm(preview, false), /重新确认/);
  assert.equal(c.count(), 0);
});
