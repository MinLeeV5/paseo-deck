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
