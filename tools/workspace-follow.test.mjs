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
test("preview is scoped to its original controller", async (t) => {
  const a = context(),
    b = context();
  t.after(() => {
    a.controller.dispose();
    b.controller.dispose();
  });
  const preview = await a.controller.prepare("w", "work");
  a.controller.dispose();
  await assert.rejects(b.controller.confirm(preview), /布局/);
  assert.equal(b.count(), 0);
});
test("automatic workspace joins accept the first agent appearing after preparation", async (t) => {
  const c = context();
  t.after(() => c.controller.dispose());
  await c.change([]);
  const preview = await c.controller.prepare("w", "work");
  await c.change(["first"]);
  await c.controller.confirm(preview, false, true);
  assert.deepEqual(
    c.read().panes.map((p) => p.target.agentId),
    ["first"],
  );
});

test("after window handoff a retry reacquires an unsupported source and rejects a synthesized empty layout", async (t) => {
  const { bindWorkspace } = await import(
    "../plugin/shared/workspace-binding.ts"
  );
  const { join } = await import("./workspace-fixture.mjs");
  let board = bindWorkspace(emptyBoard, join),
    busy = true,
    opens = 0,
    stops = 0;
  let synthesized = true;
  const controller = workspaceController({
    hostId: "host",
    deviceId: "desk",
    scope: "shared",
    read: () => board,
    watch: () => () => {},
    locks: {
      request: async (name, options, callback) => callback(busy ? null : {}),
    },
    source: async () => {
      const first = ++opens === 1;
      return {
        subscribe: () => () => {
          stops++;
        },
        get: async () =>
          first
            ? { status: "unsupported" }
            : {
                status: "ready",
                tabs: [],
                synthesizedEmpty: synthesized,
                focusedTabId: null,
              },
      };
    },
    edit: (f) => (board = f(board)),
    confirm: async (f) => {
      board = f(board);
      return "saved";
    },
  });
  t.after(() => controller.dispose());
  const until = async (f) => {
    for (let n = 0; n < 60 && !f(); n++) await wait(10);
    assert.ok(f());
  };
  await wait(30);
  assert.equal(opens, 0);
  busy = false;
  controller.retry(join.bindingId);
  await until(() => controller.failed(join.bindingId));
  assert.equal(board.groups[0].binding.epoch, 1);
  controller.retry(join.bindingId);
  await until(() => opens === 2);
  assert.equal(stops, 1);
  assert.equal(board.panes.length, 4);
  assert.equal(board.groups[0].binding.epoch, 1);
  synthesized = false;
  controller.retry(join.bindingId);
  await until(() => board.panes.length === 0);
  assert.equal(board.groups[0].binding.epoch, 2);
  assert.ok(!controller.failed(join.bindingId));
});

test("a repeated confirmation joins once and subsequent requests locate the binding", async (t) => {
  const c = context();
  t.after(() => c.controller.dispose());
  const p = await c.controller.prepare("w", "name");
  const [a, b] = await Promise.all([
    c.controller.confirm(p),
    c.controller.confirm(p),
  ]);
  assert.equal(a, b);
  assert.equal(c.count(), 1);
  assert.equal(
    (await c.controller.prepare("w", "renamed")).preview.kind,
    "locate",
  );
});
