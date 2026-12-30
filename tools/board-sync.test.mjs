import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { createDeckBoardSync } from "../plugin/client/board-sync.ts";
import { deckBoardSettings } from "../plugin/shared/board-sync.ts";
import { addPane, emptyBoard, moveTab } from "../plugin/shared/model.ts";

const hostId = "host";
const pane = (id, target = { kind: "agent", agentId: id }) => ({
  id,
  serverId: hostId,
  workspaceId: "workspace",
  workspaceName: "Project / Workspace",
  title: id,
  target,
});

function createHost(t, legacyCards = []) {
  const subscribers = new Set();
  let snapshot = {
    status: "ready",
    revision: "missing",
    values: deckBoardSettings.schema.parse({}),
    legacyCards,
  };
  let conflicts = 0;
  return {
    read: () => structuredClone(snapshot),
    conflicts: () => conflicts,
    client(deviceId, legacyBoard = null) {
      let current = legacyBoard ?? emptyBoard;
      let status;
      let online = true;
      const client = createDeckBoardSync({
        hostId,
        deviceId,
        legacyBoard,
        async read() {
          if (!online) throw new Error("offline");
          return structuredClone(snapshot);
        },
        async write(input) {
          await delay(15);
          if (!online) throw new Error("offline");
          if (input.revision !== snapshot.revision) {
            conflicts++;
            return { status: "conflict", error: "revision changed" };
          }
          const values = deckBoardSettings.schema.parse(input.values);
          snapshot = {
            status: "ready",
            revision: String(values.sequence),
            values,
          };
          for (const notify of subscribers) notify(structuredClone(snapshot));
          return { ...structuredClone(snapshot), status: "saved" };
        },
        current: () => current,
        publish: (board) => {
          current = board;
        },
        status: (value) => {
          status = value;
        },
        reportEditError: (error) => assert.fail(String(error)),
      });
      const notify = (state) => {
        if (online) client.receive(state);
      };
      subscribers.add(notify);
      notify(structuredClone(snapshot));
      t.after(() => {
        subscribers.delete(notify);
        client.dispose();
      });
      return {
        ...client,
        board: () => current,
        status: () => status,
        setOnline(value) {
          online = value;
          if (online) notify(structuredClone(snapshot));
        },
      };
    },
  };
}

async function waitFor(predicate) {
  const deadline = Date.now() + 3000;
  while (!predicate() && Date.now() < deadline) await delay(10);
  assert.ok(predicate(), "devices did not converge on the expected layout");
}

test("host merges edits from desktop and mobile and pushes the new layout to each", async (t) => {
  const host = createHost(t);
  const desktop = host.client("desktop");
  const mobile = host.client("mobile");
  desktop.edit((board) =>
    addPane(board, pane("desktop-tab"), {
      groupId: "group-main",
      newGroupId: "right",
    }),
  );
  mobile.edit((board) => addPane(board, pane("mobile-tab")));
  await waitFor(
    () =>
      desktop.board().panes.length === 2 && mobile.board().panes.length === 2,
  );
  assert.equal(host.read().values.sequence, 2);
  assert.equal(host.conflicts(), 1);
  mobile.edit((board) => moveTab(board, "mobile-tab", "right"));
  await waitFor(
    () =>
      desktop.board().groups.length === 1 &&
      desktop.board().groups[0].id === "right",
  );
  assert.deepEqual(desktop.board().groups[0].tabIds, [
    "desktop-tab",
    "mobile-tab",
  ]);
});

test("mobile cards migrate first and the first existing desktop keeps its split sizes", async (t) => {
  const host = createHost(t, [
    {
      workspaceId: "workspace",
      workspaceName: "Workspace",
      projectId: "project",
      projectName: "Project",
      title: "Reference",
      target: { kind: "browser", url: "https://example.com/reference" },
    },
  ]);
  const mobile = host.client("mobile");
  await waitFor(() => mobile.board().panes.length === 1);
  const draft = {
    ...pane("draft", {
      kind: "draft",
      draftId: "draft-id",
      setup: { model: "local-model" },
    }),
    state: { scroll: 100 },
  };
  const legacyBoard = {
    ...addPane(emptyBoard, draft, {
      groupId: "group-main",
      newGroupId: "right",
    }),
    ratio: 0.63,
    columnWeights: [0.63, 0.37],
  };
  const desktop = host.client("desktop", legacyBoard);
  await waitFor(() => mobile.board().groups.length === 2);
  const shared = host.read().values.board;
  assert.deepEqual(shared.columnWeights, [0.63, 0.37]);
  assert.equal(shared.panes[0].deviceId, "desktop");
  assert.equal(shared.panes[0].target.setup, undefined);
  assert.equal(shared.panes[0].state, undefined);
  assert.deepEqual(desktop.board().panes[0].target.setup, {
    model: "local-model",
  });
  assert.deepEqual(desktop.board().panes[0].state, { scroll: 100 });
  assert.equal(shared.panes[1].target.kind, "web_link");
  const other = host.client(
    "other",
    addPane(emptyBoard, pane("old-device-tab")),
  );
  assert.deepEqual(other.board().groups, shared.groups);
  assert.equal(
    other.board().panes.some(({ id }) => id === "old-device-tab"),
    false,
  );
});

test("a reconnect applies pending edits on top of host changes and ignores stale updates", async (t) => {
  const host = createHost(t);
  const desktop = host.client("desktop");
  const mobile = host.client("mobile");
  const stale = host.read();
  mobile.setOnline(false);
  mobile.edit((board) => addPane(board, pane("offline-tab")));
  await waitFor(() => mobile.status()?.status === "error");
  desktop.edit((board) => addPane(board, pane("host-tab")));
  await waitFor(() => host.read().values.sequence === 1);
  mobile.setOnline(true);
  await waitFor(() => desktop.board().panes.length === 2);
  mobile.receive(stale);
  assert.deepEqual(mobile.board().groups[0].tabIds, [
    "host-tab",
    "offline-tab",
  ]);
});

test("unsupported hosts and permanent write failures isolate local from shared caches", async (t) => {
  for (const supported of [false, true]) {
    let board = addPane(emptyBoard, pane("shared")),
      count = 0;
    const sync = createDeckBoardSync({
      hostId,
      deviceId: "desk",
      legacyBoard: null,
      independent: () => addPane(emptyBoard, pane("local")),
      current: () => board,
      read: async () => ({ status: "unsupported" }),
      write: async () => {
        count++;
        return { status: "invalid", error: "old host" };
      },
      publish: (b) => {
        board = b;
      },
      status: () => {},
      reportEditError: () => {},
    });
    t.after(() => sync.dispose());
    if (supported)
      sync.receive({
        status: "ready",
        revision: "0",
        values: { sequence: 0, board, desktopLayout: true },
      });
    sync.edit((b) => addPane(b, pane("new")));
    if (!supported) sync.receive({ status: "unsupported" });
    await waitFor(() => board.panes[0]?.id === "local");
    assert.deepEqual(
      board.panes.map((p) => p.id),
      ["local", "new"],
    );
    assert.equal(count, Number(supported));
  }
});

test("shared resources strip private metadata, targets, and transient URLs", async () => {
  const { shareBoard } = await import("../plugin/shared/board-sync.ts");
  const b = addPane(
    addPane(emptyBoard, {
      ...pane("i", {
        kind: "plugin",
        pluginId: "p",
        context: "workspace",
        panelId: "p",
        params: "PRIVATE",
      }),
      sharedUrl: "https://example.com/PRIVATE",
    }),
    {
      ...pane("d", {
        kind: "draft",
        draftId: "d",
        setup: { draft: "PRIVATE" },
      }),
      title: "PRIVATE",
    },
  );
  assert.ok(!JSON.stringify(shareBoard(b)).includes("PRIVATE"));
});
test("old RPC read becomes a permanent compatibility error", async () => {
  const { readDeckBoardRpc } = await import("../plugin/shared/board-sync.ts");
  const result = readDeckBoardRpc.output.parse({
    status: "ready",
    revision: "1",
    values: {
      sequence: 2,
      desktopLayout: true,
      board: { ...emptyBoard, version: 2 },
    },
  });
  assert.equal(result.status, "invalid");
});

test("confirm acknowledges the exact revision, rejects stale replays and disposes pending writes", async (t) => {
  const host = createHost(t),
    a = host.client("a"),
    b = host.client("b");
  const result = await a.confirm((board) => addPane(board, pane("new")));
  assert.equal(result, "saved");
  assert.equal(host.read().values.board.panes[0].id, "new");
  assert.equal(await b.confirm((board) => board), "stale");
  b.setOnline(false);
  const pending = b.confirm((board) => addPane(board, pane("offline")));
  b.dispose();
  assert.equal(await pending, "disposed");
});
test("failed confirms release receipts and cannot bind later on reconnect", async (t) => {
  const host = createHost(t),
    client = host.client("offline");
  client.setOnline(false);
  const result = await Promise.race([
    client.confirm((b) => addPane(b, pane("bad"))),
    delay(400).then(() => "timeout"),
  ]);
  assert.equal(result, "rejected");
  client.setOnline(true);
  await delay(130);
  assert.equal(host.read().values.board, null);
});

test("private workspace tabs keep their local targets after another device moves them to a free split", async (t) => {
  const { bindWorkspace } = await import(
    "../plugin/shared/workspace-binding.ts"
  );
  const { boardSchema } = await import("../plugin/shared/model.ts");
  const { hideEntry, restoreEntry } = await import(
    "../plugin/shared/workspace-actions.ts"
  );
  const host = createHost(t),
    desk = host.client("desktop"),
    mobile = host.client("phone");
  const targets = [
    { kind: "draft", draftId: "PRIVATE-a", setup: { model: "PRIVATE-model" } },
    { kind: "browser", browserId: "PRIVATE-b" },
  ];
  const entries = targets.map((target, i) => ({
    id: "e" + i,
    sourceIds: ["s" + i],
    pane: { ...pane("p" + i, target), deviceId: "desktop" },
  }));
  assert.equal(
    await desk.confirm((b) =>
      bindWorkspace(b, {
        bindingId: "bind",
        workspaceId: "workspace",
        name: "Test",
        groupId: "bound",
        entries,
        deviceId: "desktop",
      }),
    ),
    "saved",
  );
  assert.deepEqual(
    desk.board().panes.map((p) => p.target),
    targets,
  );
  assert.ok(!JSON.stringify(host.read()).includes("PRIVATE"));
  for (const [i, target] of targets.entries()) {
    assert.equal(
      await mobile.confirm((b) => moveTab(b, "p" + i, "free", i === 0)),
      "saved",
    );
    assert.deepEqual(
      desk.board().panes.find((p) => p.id === "p" + i).target,
      target,
    );
    boardSchema.parse(desk.board());
    assert.equal(
      await desk.confirm((b) => hideEntry(b, "bind", "e" + i)),
      "saved",
    );
    assert.deepEqual(desk.board().groups[0].binding.entries[i].target, target);
    assert.equal(
      await desk.confirm((b) => restoreEntry(b, "bind", "e" + i, hostId)),
      "saved",
    );
    assert.equal(desk.board().panes.length, 2);
    assert.ok(!JSON.stringify(host.read()).includes("PRIVATE"));
  }
});

test("a newer subscription revision survives a failed confirmation with no edits left to retry", async (t) => {
  const initial = {
    status: "ready",
    revision: "0",
    values: { sequence: 0, board: emptyBoard, desktopLayout: true },
  };
  const remote = {
    ...initial,
    revision: "1",
    values: {
      ...initial.values,
      sequence: 1,
      board: addPane(emptyBoard, pane("other")),
    },
  };
  let board = emptyBoard;
  const client = createDeckBoardSync({
    hostId,
    deviceId: "A",
    legacyBoard: null,
    current: () => board,
    publish: (b) => {
      board = b;
    },
    status: () => {},
    reportEditError: (e) => assert.fail(String(e)),
    read: async () => remote,
    write: async () => {
      client.receive(remote);
      throw Error("offline");
    },
  });
  t.after(() => client.dispose());
  client.receive(initial);
  assert.equal(
    await client.confirm((b) => addPane(b, pane("unacknowledged"))),
    "rejected",
  );
  await client.refresh();
  assert.deepEqual(
    board.panes.map((p) => p.id),
    ["other"],
  );
});

test("two devices joining one workspace converge, and a namesake workspace can still bind", async (t) => {
  const { bindWorkspace } = await import(
    "../plugin/shared/workspace-binding.ts"
  );
  const host = createHost(t);
  const first = host.client("first"),
    second = host.client("second");
  const join = (deviceId, workspaceId) => (board) =>
    bindWorkspace(board, {
      workspaceId,
      deviceId,
      bindingId: deviceId + workspaceId,
      groupId: "g" + workspaceId,
      name: "same",
      entries: [],
    });
  const states = await Promise.all([
    first.confirm(join("first", "one")),
    second.confirm(join("second", "one")),
  ]);
  assert.deepEqual(states.sort(), ["saved", "stale"]);
  assert.ok(host.conflicts() > 0);
  assert.equal(host.read().values.board.groups.length, 1);
  assert.equal(await second.confirm(join("second", "two")), "saved");
  await waitFor(() => first.board().groups.length === 2);
  assert.deepEqual(
    first.board().groups.map((g) => g.binding.workspaceId),
    ["one", "two"],
  );
  assert.deepEqual(first.board().groups, second.board().groups);
});
