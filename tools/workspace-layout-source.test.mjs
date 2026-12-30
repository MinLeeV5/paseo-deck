import test from "node:test";
import assert from "node:assert/strict";
import {
  openSource,
  readMainTabs,
} from "../plugin/client/workspace-layout-source.ts";

const pane = (id, tabIds, kind = "main") => ({
  id,
  kind,
  tabIds,
  activeTabId: tabIds[0] ?? null,
});
const empty = { panes: [pane("main", [])], tabs: [], focusedTabId: null };
const agent = (id, paneId) => ({
  id,
  paneId,
  panelId: "paseo/agent",
  params: { agentId: id },
  title: id,
});
const a = agent("a", "one");
const b = agent("b", "one");
const c = agent("c", "two");
const native = {
  panes: [
    pane("one", ["a", "b"]),
    pane("side", ["d"], "explorer"),
    pane("two", ["c"]),
  ],
  tabs: [
    c,
    agent("d", "side"),
    b,
    agent("sheet", null),
    agent("hidden", "closed-explorer"),
    a,
  ],
  focusedTabId: "c",
};

test("an empty pane is conclusive only after hydration and confirmation", () => {
  assert.deepEqual(readMainTabs(empty, false), { status: "pending" });
  for (const state of [
    null,
    undefined,
    { ...empty, panes: [] },
    { ...empty, panes: [pane("side", [], "explorer")] },
  ])
    assert.deepEqual(readMainTabs(state, true), { status: "pending" });
  assert.deepEqual(readMainTabs(empty, true), {
    status: "ready",
    tabs: [],
    focusedTabId: null,
  });
});

test("the visible main panes determine order even with sheets and hidden explorer tabs", () => {
  assert.deepEqual(readMainTabs(native, true), {
    status: "ready",
    tabs: [a, b, c],
    focusedTabId: "c",
  });
  for (const focusedTabId of ["d", "sheet", "hidden", null])
    assert.equal(
      readMainTabs({ ...native, focusedTabId }, true).focusedTabId,
      null,
    );
});

test("reject malformed or partial snapshots rather than accidentally dropping open tabs", () => {
  for (const patch of [
    { panes: null },
    { tabs: {} },
    { tabs: [{}] },
    { focusedTabId: 1 },
    { panes: [pane("", [])] },
    { panes: [{ id: "one", kind: "main" }] },
    { panes: [...native.panes, pane("one", [])] },
    { panes: [pane("one", ["a", "a", "b"]), pane("two", ["c"])] },
    { panes: [pane("one", ["a", "b", "c"]), pane("two", ["c"])] },
    { panes: [pane("one", ["a"]), pane("two", ["c"])] },
    {
      panes: [
        { ...native.panes[0], activeTabId: "missing" },
        ...native.panes.slice(1),
      ],
    },
    { tabs: [...native.tabs, a] },
    { tabs: [a, b] },
    ...[null, "side", undefined, "two"].map((paneId) => ({
      tabs: [{ ...a, paneId }, b, c],
    })),
  ])
    assert.deepEqual(
      readMainTabs({ ...native, ...patch }, true),
      { status: "invalid" },
      JSON.stringify(patch),
    );
});

function sourceFixture() {
  const listeners = new Set();
  const connections = new Set();
  const calls = [];
  const fixture = {
    calls,
    listeners,
    connections,
    snapshot: empty,
    status: "online",
    workspace: {
      id: "w",
      async refresh() {
        calls.push("refresh");
        return { id: "w" };
      },
    },
    layout: {
      workspaceId: "w",
      get() {
        calls.push("get");
        return fixture.snapshot;
      },
      subscribe(listener) {
        calls.push("subscribe");
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      open() {
        assert.fail("must not open or activate the native workspace");
      },
    },
    client: {
      lifetimeSignal: { aborted: false },
      hosts: {
        getSnapshot: () => [{ serverId: "h", status: fixture.status }],
        subscribe(listener) {
          connections.add(listener);
          return () => connections.delete(listener);
        },
      },
      paseo: {
        workspaces: {
          ref(id) {
            assert.equal(id, "w");
            return fixture.workspace;
          },
        },
      },
      workspaceLayout(id) {
        assert.equal(id, "w");
        return fixture.layout;
      },
    },
    open() {
      return openSource(fixture.client, "h", "w");
    },
  };
  return fixture;
}

test("read after subscribing, read the whole snapshot on change, and release both listeners", async () => {
  const f = sourceFixture();
  const source = f.open();
  const results = [];
  const read = async () => results.push(await source.get());
  const release = source.subscribe(read);
  await read();
  assert.deepEqual(f.calls, ["subscribe", "refresh", "get"]);
  const [notify] = f.listeners;
  f.snapshot = native;
  await notify({ type: "changed" });
  assert.deepEqual(results[1], {
    status: "ready",
    tabs: [a, b, c],
    focusedTabId: "c",
  });
  f.status = "offline";
  await [...f.connections][0]();
  assert.deepEqual(results[2], { status: "offline" });
  f.status = "online";
  f.layout.get = () => {
    throw new Error("unavailable");
  };
  await notify();
  assert.deepEqual(results[3], { status: "invalid" });
  release();
  assert.equal(f.listeners.size + f.connections.size, 0);
  await notify();
  assert.equal(results.length, 4);
});

test("an unconfirmed workspace, wrong host, or lost session never authorizes clearing the board", async () => {
  const f = sourceFixture();
  const source = f.open();
  f.snapshot = null;
  assert.equal((await source.get()).status, "pending");
  f.snapshot = empty;
  f.workspace.refresh = async () => null;
  assert.equal((await source.get()).status, "pending");
  f.workspace.refresh = async () => ({ id: "different" });
  assert.equal((await source.get()).status, "invalid");
  f.workspace.refresh = async () => ({ id: "w", hostId: "other" });
  assert.equal((await source.get()).status, "invalid");
  f.workspace.refresh = async () => {
    f.status = "offline";
    return { id: "w" };
  };
  assert.equal((await source.get()).status, "offline");
  f.status = "online";
  f.workspace.refresh = async () => {
    f.client.paseo = { ...f.client.paseo };
    return { id: "w" };
  };
  assert.equal((await source.get()).status, "invalid");
  assert.equal(f.calls.filter((x) => x === "get").length, 1);
});

test("layout reads reject unavailable capabilities, broken subscriptions and mismatched handles", async () => {
  for (const change of [
    (f) => delete f.client.workspaceLayout,
    (f) => delete f.layout.subscribe,
    (f) => delete f.layout.get,
    (f) => (f.layout.subscribe = () => undefined),
    (f) =>
      (f.layout.subscribe = () => {
        throw new Error("no subscription");
      }),
  ]) {
    const f = sourceFixture();
    change(f);
    const source = f.open();
    const stop = source.subscribe(() => {});
    assert.deepEqual(await source.get(), { status: "unsupported" });
    stop();
    assert.equal(f.connections.size, 0);
  }
  for (const change of [
    (f) => (f.layout.workspaceId = "other"),
    (f) => (f.workspace.id = "other"),
    (f) => (f.client.lifetimeSignal.aborted = true),
  ]) {
    const f = sourceFixture();
    change(f);
    assert.equal((await f.open().get()).status, "invalid");
    assert.equal(f.calls.includes("get"), false);
  }
});

test("an online configured host must also match this plugin installation", async () => {
  const f = sourceFixture();
  f.client.paseo.hosts = {
    list: async () => ({ self: { serverId: "other" } }),
  };
  assert.deepEqual(await f.open().get(), { status: "invalid" });
  assert.equal(f.calls.includes("get"), false);
});

test("a disconnected session cannot resume an old read even after a rapid reconnect", async () => {
  const f = sourceFixture();
  const source = f.open();
  const stop = source.subscribe(() => {});
  const [changed] = f.connections;
  f.workspace.refresh = async () => {
    f.status = "offline";
    changed();
    f.status = "online";
    changed();
    return { id: "w" };
  };
  assert.deepEqual(await source.get(), { status: "invalid" });
  stop();
});

test("two online hosts require positive scope evidence and a released source rechecks it", async () => {
  const f = sourceFixture();
  f.client.hosts.getSnapshot = () => [
    { serverId: "h", status: "online" },
    { serverId: "other", status: "online" },
  ];
  assert.deepEqual(await f.open().get(), { status: "unsupported" });
  let host = "h";
  f.client.paseo.hosts = { list: async () => ({ self: { serverId: host } }) };
  const source = f.open();
  const stop = source.subscribe(() => {});
  assert.equal((await source.get()).status, "ready");
  stop();
  host = "other";
  assert.deepEqual(await source.get(), { status: "invalid" });
});
