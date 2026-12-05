import assert from "node:assert/strict";
import test from "node:test";
import {
  browserDestination,
  browserTabBridge,
  createDeckBrowserTab,
  observeBrowserTabs,
  workspaceBrowserTabs,
} from "../plugin/client/browser-tabs.ts";
import { addPane, emptyBoard } from "../plugin/shared/model.ts";

function nativeTabs() {
  const listeners = new Set();
  const browsersById = {};
  const state = {
    layoutByWorkspace: {},
    focusRequest: null,
    openTab({ workspaceKey, target, intent }) {
      const tabId = `tab-${target.browserId}`;
      const before = { ...state };
      const existing = state.layoutByWorkspace[workspaceKey]?.root ?? [];
      state.layoutByWorkspace = {
        ...state.layoutByWorkspace,
        [workspaceKey]: { root: [...existing, { tabId, target }] },
      };
      if (intent === "reveal") state.focusRequest = { workspaceKey, tabId };
      for (const listener of listeners) listener(state, before);
      return tabId;
    },
    closeTab(workspaceKey, tabId) {
      const layout = state.layoutByWorkspace[workspaceKey];
      state.layoutByWorkspace[workspaceKey] = {
        root: layout.root.filter((tab) => tab.tabId !== tabId),
      };
    },
  };
  return {
    state,
    browsersById,
    bridge: {
      getIsElectron: () => true,
      hasPanel: () => true,
      buildWorkspaceTabPersistenceKey: ({ serverId, workspaceId }) =>
        `${serverId}:${workspaceId}`,
      collectAllTabs: (root) => root,
      createWorkspaceBrowser() {
        browsersById.created = { title: "", url: "about:blank" };
        return { browserId: "created" };
      },
      useBrowserStore: {
        subscribe: () => () => {},
        getState: () => ({
          browsersById,
          removeBrowser(browserId) {
            delete browsersById[browserId];
          },
        }),
      },
      useWorkspaceLayoutStore: {
        getState: () => state,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
    },
  };
}

const browser = (browserId) => ({ kind: "browser", browserId });

test("native browser observation scopes new tabs and keeps background intent", () => {
  const { state, bridge } = nativeTabs();
  const workspaceKey = "host:alpha";
  state.openTab({
    workspaceKey,
    target: browser("already-open"),
    intent: "background",
  });
  const opened = [];
  const stop = observeBrowserTabs(
    bridge,
    "host",
    () => ["alpha"],
    (...args) => opened.push(args),
  );
  state.openTab({
    workspaceKey: "other:alpha",
    target: browser("wrong-host"),
    intent: "reveal",
  });
  state.openTab({
    workspaceKey: "host:beta",
    target: browser("wrong-workspace"),
    intent: "reveal",
  });
  state.openTab({
    workspaceKey,
    target: browser("agent"),
    intent: "background",
  });
  state.openTab({ workspaceKey, target: browser("link"), intent: "reveal" });
  state.openTab({ workspaceKey, target: browser("link"), intent: "reveal" });
  stop();
  state.openTab({
    workspaceKey,
    target: browser("later"),
    intent: "background",
  });
  assert.deepEqual(opened, [
    [browser("agent"), "alpha", true],
    [browser("link"), "alpha", false],
  ]);
});

test("direct creation registers the exact browser once and rolls back an unsuccessful add", () => {
  const workspaceKey = "host:alpha";
  const { state, bridge, browsersById } = nativeTabs();
  const removed = observeBrowserTabs(
    bridge,
    "host",
    () => ["alpha"],
    () => {
      assert.fail("direct creation should only use the selected destination");
    },
  );
  createDeckBrowserTab(bridge, workspaceKey, () => false);
  assert.deepEqual(
    workspaceBrowserTabs(bridge, state.layoutByWorkspace[workspaceKey]),
    [],
  );
  assert.deepEqual(browsersById, {});
  createDeckBrowserTab(bridge, workspaceKey, (target) => {
    assert.deepEqual(target, browser("created"));
    assert.deepEqual(
      workspaceBrowserTabs(bridge, state.layoutByWorkspace[workspaceKey]),
      [{ tabId: "tab-created", target }],
    );
    return true;
  });
  removed();
  assert.equal(browsersById.created.url, "about:blank");
});

test("browser controls require a desktop app with both native stores", () => {
  const { bridge } = nativeTabs();
  assert.ok(browserTabBridge(bridge));
  assert.equal(
    browserTabBridge({ ...bridge, getIsElectron: () => false }),
    undefined,
  );
  assert.equal(
    browserTabBridge({
      ...bridge,
      useWorkspaceLayoutStore: {
        ...bridge.useWorkspaceLayoutStore,
        getState: () => ({ layoutByWorkspace: {} }),
      },
    }),
    undefined,
  );
});

test("a session's browser opens behind its active tab and does not duplicate", () => {
  const makePane = (
    id,
    workspaceId,
    target = { kind: "agent", agentId: id },
  ) => ({
    id,
    serverId: "host",
    workspaceId,
    workspaceName: workspaceId,
    title: id,
    target,
  });
  const first = addPane(emptyBoard, makePane("agent-alpha", "alpha"));
  const two = addPane(first, makePane("agent-beta", "beta"), {
    groupId: "group-main",
    newGroupId: "group-two",
  });
  const groupId = browserDestination(two, "host", "alpha", "group-two");
  assert.equal(groupId, "group-main");
  assert.equal(
    browserDestination(two, "host", "unused", "group-two"),
    undefined,
  );
  const pane = makePane("browser-alpha", "alpha", browser("shared"));
  const withBrowser = addPane(two, pane, { groupId, background: true });
  assert.equal(withBrowser.groups[0].activeTabId, "agent-alpha");
  assert.deepEqual(withBrowser.groups[0].tabIds, [
    "agent-alpha",
    "browser-alpha",
  ]);
  assert.equal(
    addPane(withBrowser, pane, { groupId, background: true }),
    withBrowser,
  );
  const reveal = addPane(
    withBrowser,
    { ...pane, id: "different" },
    { groupId: "group-two" },
  );
  assert.equal(reveal.panes.length, 3);
  assert.equal(reveal.groups[0].activeTabId, "browser-alpha");
});
