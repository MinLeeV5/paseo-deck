import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createDeckSettingsSync } from "../plugin/client/settings-sync.ts";
import { adaptBoardLayout } from "../plugin/shared/layout.ts";
import {
  addPane,
  boardSchema,
  closeBoardTabs,
  emptyBoard,
  moveTab,
} from "../plugin/shared/model.ts";
import {
  deckPreferencesSchema,
  defaultDeckPreferences,
  restoreDeckPreferences,
  shouldConfirmCloseAction,
  visibleSidebarStatuses,
} from "../plugin/shared/settings.ts";

const makePane = (id, target = { kind: "agent", agentId: id }) => ({
  id,
  serverId: "host",
  workspaceId: "workspace",
  workspaceName: "Project / Workspace",
  title: id,
  target,
});

function createSettingsHost(t) {
  const subscribers = new Set();
  let revision = 0;
  let values = defaultDeckPreferences;
  let conflicts = 0;
  const snapshot = () => ({
    status: "ready",
    revision: `rev-${revision}`,
    values: structuredClone(values),
  });
  return {
    read: snapshot,
    conflicts: () => conflicts,
    client() {
      let current = defaultDeckPreferences;
      let status;
      let online = true;
      const sync = createDeckSettingsSync({
        async read() {
          if (!online) throw new Error("offline");
          return snapshot();
        },
        async write(input) {
          await delay(10);
          if (!online) throw new Error("offline");
          if (input.revision !== `rev-${revision}`) {
            conflicts++;
            return { status: "conflict", error: "revision changed" };
          }
          values = deckPreferencesSchema.parse(input.values);
          revision++;
          for (const notify of subscribers) notify(snapshot());
          return { ...snapshot(), status: "saved" };
        },
        async reset(input) {
          await delay(10);
          if (!online) throw new Error("offline");
          if (input.revision !== `rev-${revision}`) {
            conflicts++;
            return { status: "conflict", error: "revision changed" };
          }
          values = defaultDeckPreferences;
          revision++;
          for (const notify of subscribers) notify(snapshot());
          return { ...snapshot(), status: "saved" };
        },
        current: () => current,
        publish: (next) => {
          current = next;
        },
        status: (next) => {
          status = next;
        },
      });
      const notify = (state) => {
        if (online) sync.receive(state);
      };
      subscribers.add(notify);
      notify(snapshot());
      t.after(() => {
        subscribers.delete(notify);
        sync.dispose();
      });
      return {
        ...sync,
        values: () => current,
        status: () => status,
        setOnline(next) {
          online = next;
          if (online) notify(snapshot());
        },
      };
    },
  };
}

async function waitFor(predicate) {
  const deadline = Date.now() + 3000;
  while (!predicate() && Date.now() < deadline) await delay(10);
  assert.ok(predicate(), "settings did not converge as expected");
}

test("deck preferences schema applies defaults and rejects invalid values", () => {
  assert.deepEqual(defaultDeckPreferences, {
    agentTabCloseAction: "remove",
    terminalTabCloseAction: "remove",
    confirmRemoveRunningAgentTab: true,
    destructiveCloseConfirmation: "running_only",
    emptySplitBehavior: "collapse",
    autoEqualizeSplits: true,
    subagentOpenTarget: "same_split",
    nativeJoinBehavior: "switch",
    nativeJoinDestination: "auto",
    autoOpenBrowserTabs: true,
    autoCorrectAgentTitles: true,
    autoTitleUnnamedWorkspaces: true,
    sidebarStatusBadges: "all",
  });
  assert.equal(
    deckPreferencesSchema.safeParse({ agentTabCloseAction: "delete" }).success,
    false,
  );
  assert.equal(
    deckPreferencesSchema.safeParse({ autoCorrectAgentTitles: "false" })
      .success,
    false,
  );
  for (const destination of ["auto", "current", "new"]) {
    assert.equal(
      deckPreferencesSchema.safeParse({ nativeJoinDestination: destination })
        .success,
      true,
    );
  }
  assert.equal(
    deckPreferencesSchema.safeParse({ nativeJoinDestination: "everywhere" })
      .success,
    false,
  );
  assert.deepEqual(
    restoreDeckPreferences({ agentTabCloseAction: "invalid" }),
    defaultDeckPreferences,
  );
  assert.deepEqual(
    restoreDeckPreferences({
      agentTabCloseAction: "archive",
      terminalTabCloseAction: "kill",
    }),
    {
      ...defaultDeckPreferences,
      agentTabCloseAction: "archive",
      terminalTabCloseAction: "kill",
    },
  );
});

test("old preferences enable Agent titles by default and preserve an explicit opt-out", () => {
  const existing = { autoTitleUnnamedWorkspaces: false };
  assert.equal(restoreDeckPreferences(existing).autoCorrectAgentTitles, true);
  assert.equal(
    restoreDeckPreferences({ ...existing, autoCorrectAgentTitles: false })
      .autoCorrectAgentTitles,
    false,
  );
});

test("settings sync merges concurrent edits from two clients and resets to defaults", async (t) => {
  const host = createSettingsHost(t);
  const desktop = host.client();
  const laptop = host.client();

  desktop.update({
    agentTabCloseAction: "archive",
    autoCorrectAgentTitles: false,
  });
  laptop.update({
    terminalTabCloseAction: "kill",
    sidebarStatusBadges: "alerts",
  });

  await waitFor(
    () =>
      desktop.values().agentTabCloseAction === "archive" &&
      desktop.values().terminalTabCloseAction === "kill" &&
      laptop.values().agentTabCloseAction === "archive" &&
      !laptop.values().autoCorrectAgentTitles &&
      laptop.values().sidebarStatusBadges === "alerts",
  );
  assert.ok(host.conflicts() >= 1);

  desktop.reset();
  await waitFor(
    () =>
      laptop.values().agentTabCloseAction === "remove" &&
      laptop.values().terminalTabCloseAction === "remove" &&
      laptop.values().autoCorrectAgentTitles &&
      laptop.values().sidebarStatusBadges === "all",
  );
});

test("settings sync falls back to local mode on unsupported hosts", async () => {
  let current = defaultDeckPreferences;
  let status;
  const sync = createDeckSettingsSync({
    async read() {
      return { status: "unsupported" };
    },
    async write() {
      assert.fail("should not write to unsupported host");
    },
    current: () => current,
    publish: (values) => {
      current = values;
    },
    status: (next) => {
      status = next;
    },
  });
  await sync.refresh();
  assert.deepEqual(status, { status: "local" });
  sync.update({ autoOpenBrowserTabs: false });
  assert.equal(current.autoOpenBrowserTabs, false);
  sync.dispose();
});

test("ordinary close ignores legacy confirmation settings, explicit host actions honor their policy", () => {
  const runningOnly = {
    confirmRemoveRunningAgentTab: true,
    destructiveCloseConfirmation: "running_only",
  };
  assert.equal(
    shouldConfirmCloseAction("remove_agent", true, runningOnly),
    false,
  );
  assert.equal(
    shouldConfirmCloseAction("remove_agent", false, runningOnly),
    false,
  );
  assert.equal(
    shouldConfirmCloseAction("archive_agent", true, runningOnly),
    true,
  );
  assert.equal(
    shouldConfirmCloseAction("archive_agent", false, runningOnly),
    false,
  );
  assert.equal(
    shouldConfirmCloseAction("kill_terminal", false, runningOnly),
    true,
  );

  const always = {
    confirmRemoveRunningAgentTab: false,
    destructiveCloseConfirmation: "always",
  };
  assert.equal(shouldConfirmCloseAction("remove_agent", true, always), false);
  assert.equal(shouldConfirmCloseAction("archive_agent", false, always), true);
  assert.equal(shouldConfirmCloseAction("kill_terminal", false, always), true);

  const never = {
    confirmRemoveRunningAgentTab: false,
    destructiveCloseConfirmation: "never",
  };
  assert.equal(shouldConfirmCloseAction("remove_agent", true, never), false);
  assert.equal(shouldConfirmCloseAction("archive_agent", true, never), false);
  assert.equal(shouldConfirmCloseAction("kill_terminal", true, never), false);
});

test("closeBoardTabs collapses or keeps emptied splits while preserving the last split", () => {
  let board = addPane(emptyBoard, makePane("a"));
  board = addPane(board, makePane("b"), {
    groupId: "group-main",
    newGroupId: "right",
  });

  const collapsed = closeBoardTabs(board, ["b"], {
    emptySplitBehavior: "collapse",
  });
  assert.equal(collapsed.groups.length, 1);
  assert.equal(collapsed.groups[0].id, "group-main");

  const kept = closeBoardTabs(board, ["b"], { emptySplitBehavior: "keep" });
  assert.equal(kept.groups.length, 2);
  assert.deepEqual(kept.groups[1], {
    id: "right",
    tabIds: [],
    activeTabId: null,
  });
  assert.equal(boardSchema.safeParse(kept).success, true);

  const last = closeBoardTabs(collapsed, ["a"], {
    emptySplitBehavior: "collapse",
  });
  assert.equal(last.groups.length, 1);
  assert.equal(last.groups[0].activeTabId, null);

  const movedKeep = moveTab(board, "b", "group-main", false, 0, {
    keepEmptySource: true,
  });
  assert.equal(movedKeep.groups.length, 2);
  assert.deepEqual(movedKeep.groups[1].tabIds, []);
});

test("adaptBoardLayout preserves manual ratios when autoEqualize is false", () => {
  const initial = {
    ...emptyBoard,
    panes: [makePane("a"), makePane("b"), makePane("c")],
    groups: [
      { id: "g0", tabIds: ["a"], activeTabId: "a" },
      { id: "g1", tabIds: ["b"], activeTabId: "b" },
      { id: "g2", tabIds: ["c"], activeTabId: "c" },
    ],
    splitTree: {
      type: "split",
      axis: "x",
      ratio: 0.72,
      first: { type: "group", groupId: "g0" },
      second: {
        type: "split",
        axis: "y",
        ratio: 0.35,
        first: { type: "group", groupId: "g1" },
        second: { type: "group", groupId: "g2" },
      },
    },
  };
  const removed = closeBoardTabs(initial, ["c"]);
  const preserved = adaptBoardLayout(initial, removed, { autoEqualize: false });
  assert.equal(preserved.splitTree.ratio, 0.72);
  assert.equal(preserved.splitTree.second.groupId, "g1");

  const equalized = adaptBoardLayout(initial, removed, { autoEqualize: true });
  assert.equal(equalized.splitTree.ratio, 0.5);

  const trackBoard = {
    ...emptyBoard,
    panes: [makePane("a"), makePane("b"), makePane("c")],
    groups: [
      { id: "g0", tabIds: ["a"], activeTabId: "a" },
      { id: "g1", tabIds: ["b"], activeTabId: "b" },
      { id: "g2", tabIds: ["c"], activeTabId: "c" },
    ],
    layout: "three",
    columnWeights: [0.5, 0.3, 0.2],
    rowWeights: [1],
  };
  const trackRemoved = closeBoardTabs(trackBoard, ["c"]);
  const trackPreserved = adaptBoardLayout(trackBoard, trackRemoved, {
    autoEqualize: false,
  });
  assert.ok(Math.abs(trackPreserved.columnWeights[0] - 0.625) < 0.001);
  assert.ok(Math.abs(trackPreserved.columnWeights[1] - 0.375) < 0.001);
});

test("visibleSidebarStatuses filters badge buckets accurately", () => {
  assert.deepEqual(visibleSidebarStatuses("all"), [
    "needs_input",
    "failed",
    "running",
    "attention",
  ]);
  assert.deepEqual(visibleSidebarStatuses("alerts"), ["needs_input", "failed"]);
  assert.deepEqual(visibleSidebarStatuses("hidden"), []);
});
