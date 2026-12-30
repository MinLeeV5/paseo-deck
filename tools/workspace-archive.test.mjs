import test from "node:test";
import assert from "node:assert/strict";
import { observeWorkspaceArchives } from "../plugin/client/workspace-archives.ts";
import { registerWorkspaceArchives } from "../plugin/server/workspace-archives.ts";
import { watchWorkspaceArchives } from "../plugin/shared/board-sync.ts";
import {
  removeTab,
  removeWorkspaceTabs,
  emptyBoard,
  addPane,
  boardSchema,
} from "../plugin/shared/model.ts";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";
import { join, pane } from "./workspace-fixture.mjs";

function setup(t) {
  let onArchive, listen;
  const dispose = registerWorkspaceArchives({
    addHook(name, hook) {
      assert.equal(name, "workspace.archive.after");
      onArchive = hook;
      return () => {
        onArchive = undefined;
      };
    },
    handle(contract, handler) {
      assert.equal(contract, watchWorkspaceArchives);
      listen = handler;
    },
  });
  t.after(dispose);
  return {
    archive(id, archivedAt = "today") {
      return onArchive({ workspace: { id, archivedAt } });
    },
    watch(workspaceIds, workspaces = {}, push = () => {}) {
      const controller = new AbortController();
      t.after(() => controller.abort());
      listen(
        { workspaceIds },
        {
          signal: controller.signal,
          push: async ({ workspaceId }) => push(workspaceId),
          paseo: { workspaces },
        },
      );
      return controller;
    },
  };
}

test("an archive closes the bound split, its hidden entries and standalone tabs, keeping unrelated splits", async (t) => {
  const host = setup(t);
  const mixed = addPane(
    addPane(emptyBoard, pane("remaining", "other")),
    pane("a"),
  );
  let board = bindWorkspace(mixed, join);
  board = removeTab(board, "b");
  const original = board;
  const stop = host.watch(
    ["w"],
    {},
    (id) => (board = removeWorkspaceTabs(board, "host", id)),
  );
  await host.archive("other");
  await host.archive("w", null);
  assert.equal(board, original);
  await host.archive("w");
  assert.equal(board.groups.length, 1);
  assert.equal(board.groups[0].binding, undefined);
  assert.deepEqual(board.groups[0].tabIds, ["remaining"]);
  assert.deepEqual(board.panes, [pane("remaining", "other")]);
  boardSchema.parse(board);
  stop.abort();
  board = original;
  await host.archive("w");
  assert.equal(board, original);
});

test("offline archive catch-up requires a matching archive record, even for empty bindings", async (t) => {
  const host = setup(t);
  const archived = [];
  const checks = [];
  host.watch(
    ["active", "missing", "offline", "other-page", "not-yet", "w"],
    {
      async list() {
        return { entries: [{ id: "active" }] };
      },
      async listArchived({ workspaceId }) {
        checks.push(workspaceId);
        if (workspaceId === "offline") throw Error("offline");
        if (workspaceId === "missing") return { workspaces: [] };
        if (workspaceId === "other-page")
          return {
            workspaces: [{ workspaceId: "different", archivedAt: "today" }],
          };
        return {
          workspaces: [
            {
              workspaceId,
              archivedAt: workspaceId === "not-yet" ? null : "today",
            },
          ],
        };
      },
    },
    (id) => archived.push(id),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(archived, ["w"]);
  assert.ok(!checks.includes("active"));
  const bound = bindWorkspace(emptyBoard, { ...join, entries: [] });
  const next = removeWorkspaceTabs(bound, "host", archived[0]);
  assert.equal(next.groups[0].binding, undefined);
  assert.equal(next.groups.length, 1);
  boardSchema.parse(next);
});

test("live archive and delayed startup scan emit once and never notify a disposed view", async (t) => {
  const host = setup(t);
  let finish;
  const wait = new Promise((resolve) => (finish = resolve));
  const seen = [];
  const api = {
    async list() {
      return { entries: [] };
    },
    async listArchived({ workspaceId }) {
      await wait;
      return { workspaces: [{ workspaceId, archivedAt: "now" }] };
    },
  };
  host.watch(["a"], api, (id) => seen.push(id));
  const stop = host.watch(["b"], api, (id) => seen.push(id));
  await host.archive("a");
  stop.abort();
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(seen, ["a"]);
});

test("client watches empty bindings and manual tabs once per workspace, and ignores old subscriptions", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const manual = addPane(emptyBoard, pane("other", "other"));
  let board = bindWorkspace(manual, { ...join, entries: [] });
  const subscriptions = [];
  const client = {
    subscribe(contract, input, deliver, { onClosed }) {
      assert.equal(contract, watchWorkspaceArchives);
      const record = { ...input, deliver, onClosed, released: false };
      subscriptions.push(record);
      return Object.assign(
        () => {
          record.released = true;
          onClosed();
        },
        { ready: Promise.resolve() },
      );
    },
  };
  let update;
  const stop = observeWorkspaceArchives(
    client,
    "host",
    () => board,
    (cb) => {
      update = cb;
      return () => {
        update = null;
      };
    },
    (edit) => {
      board = edit(board);
      update();
    },
    () => true,
  );
  t.after(stop);
  await Promise.resolve();
  const [first] = subscriptions;
  assert.deepEqual(first.workspaceIds, ["other", "w"]);
  board = addPane(board, pane("another", "other"));
  update();
  assert.equal(subscriptions.length, 1);
  first.onClosed();
  t.mock.timers.tick(5000);
  assert.equal(subscriptions.length, 2);
  first.deliver({ workspaceId: "w" });
  assert.ok(board.groups[1].binding);
  subscriptions[1].deliver({ workspaceId: "w" });
  assert.equal(board.groups.length, 2);
  assert.equal(board.groups[1].binding, undefined);
  assert.equal(subscriptions[1].released, true);
  assert.deepEqual(subscriptions[2].workspaceIds, ["other"]);
  const retained = board;
  stop();
  subscriptions[2].deliver({ workspaceId: "other" });
  assert.equal(board, retained);
  assert.equal(update, null);
});
