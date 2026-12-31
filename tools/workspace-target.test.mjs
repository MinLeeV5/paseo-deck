import test from "node:test";
import assert from "node:assert/strict";
import { describeWorkspaceTab } from "../plugin/client/workspace-target.ts";
import { workspaceResourceKey } from "../plugin/shared/model.ts";
import { openSource } from "../plugin/client/workspace-layout-source.ts";
import {
  readNativeExport,
  resolveNativeModules,
  nativeExports,
} from "../plugin/shared/bridge.ts";

const tab = (panelId, params, id = "tab") => ({
  id,
  panelId,
  paneId: "main",
  params,
  title: "Same name",
});
const open = (target) => ({ kind: "open", target });
const unsupported = { kind: "placeholder", reason: "unsupported" };
const device = { kind: "placeholder", reason: "device" };
const privateValue = "PRIVATE_TEST_MARKER";
const describe = (panelId, params) =>
  describeWorkspaceTab(tab(panelId, params));

test("built-in workspace panels only expose allowlisted target fields", () => {
  for (const [panelId, params, target] of [
    ["paseo/agent", { agentId: "a" }, { kind: "agent", agentId: "a" }],
    [
      "paseo/terminal",
      { terminalId: "t" },
      { kind: "terminal", terminalId: "t" },
    ],
    ["paseo/browser", { browserId: "b" }, { kind: "browser", browserId: "b" }],
    ["paseo/draft", { draftId: "d" }, { kind: "draft", draftId: "d" }],
    [
      "paseo/subagent",
      { parentAgentId: "a", subagentId: "s" },
      { kind: "provider_subagent", parentAgentId: "a", subagentId: "s" },
    ],
    [
      "paseo/file",
      { path: "src\\main.ts", lineStart: 1, lineEnd: 2 },
      { kind: "file", path: "src/main.ts", lineStart: 1, lineEnd: 2 },
    ],
    [
      "paseo/file",
      { path: "src/main.ts", preview: true },
      { kind: "file", path: "src/main.ts", preview: true },
    ],
    ["paseo/files", {}, { kind: "files" }],
    ["paseo/diff", {}, { kind: "working_diff" }],
    [
      "paseo/diff",
      { focusPath: "one.ts" },
      { kind: "working_diff", focusPath: "one.ts" },
    ],
  ])
    assert.deepEqual(
      describe(panelId, {
        ...params,
        setup: { prompt: privateValue },
        token: privateValue,
        url: privateValue,
      }),
      open(target),
    );
  assert.deepEqual(describe("paseo/new_tab", {}), { kind: "skip" });
});

test("unrecoverable panels keep their place without inferring identity from the title or tab ID", () => {
  for (const [panelId, params] of [
    ["paseo/agent", {}],
    ["paseo/agent", { agentId: "  " }],
    ["paseo/terminal", []],
    ["paseo/subagent", { subagentId: "s" }],
    ["paseo/file", { path: "../private" }],
    ["paseo/file", { path: "/etc/hosts" }],
    ["paseo/file", { path: "a", lineStart: 0 }],
    ["paseo/file", { path: "a", lineEnd: 2 }],
    ["paseo/file", { path: "a", lineStart: 2, lineEnd: 1 }],
    ["paseo/file", { path: "a", preview: "URL" }],
    ["paseo/diff", { focusPath: "../outside" }],
    ["paseo/commit-diff", { sha: "abc" }],
    ["paseo/pull-request", {}],
    ["paseo/setup", {}],
    [
      "paseo/plugin",
      { pluginId: "fake", panelId: "fake", context: "workspace" },
    ],
    ["uninstalled/main", {}],
    ["private/unknown", { agentId: "a" }],
  ])
    assert.deepEqual(describe(panelId, params), unsupported, panelId);
  for (const id of ["draft-1", "draft-2"])
    assert.deepEqual(
      describeWorkspaceTab(
        tab("paseo/draft", { setup: { token: privateValue } }, id),
      ),
      device,
    );
  assert.deepEqual(describe("paseo/browser", { url: "about:blank" }), device);
});

test("canonical identity retains file ranges, preview and diff focus, with only device-local targets scoped", () => {
  const key = (panelId, params, deviceId = "desktop") =>
    workspaceResourceKey(
      {
        serverId: "h",
        workspaceId: "w",
        target: describe(panelId, params).target,
      },
      deviceId,
    );
  assert.equal(
    key("paseo/agent", { agentId: "a" }),
    key("paseo/agent", { agentId: "a" }, "mobile"),
  );
  assert.notEqual(
    key("paseo/browser", { browserId: "b" }),
    key("paseo/browser", { browserId: "b" }, "mobile"),
  );
  assert.notEqual(
    key("paseo/draft", { draftId: "d" }),
    key("paseo/draft", { draftId: "d" }, "mobile"),
  );
  assert.equal(
    new Set(
      [
        { path: "one" },
        { path: "one", lineStart: 2 },
        { path: "one", lineStart: 2, lineEnd: 3 },
        { path: "one", preview: true },
      ].map((params) => key("paseo/file", params)),
    ).size,
    4,
  );
  assert.notEqual(
    key("paseo/diff", { focusPath: "one" }),
    key("paseo/diff", { focusPath: "two" }),
  );
});

const noop = () => {};
function sample(tabs, bridge) {
  const client = {
    hosts: {
      getSnapshot: () => [{ serverId: "h", status: "online" }],
      subscribe: () => noop,
    },
    paseo: {
      workspaces: { ref: (id) => ({ id, refresh: async () => ({ id }) }) },
    },
    workspaceLayout: (workspaceId) => ({
      workspaceId,
      subscribe: () => noop,
      get: () => ({
        panes: [{ id: "main", kind: "main", tabIds: tabs.map((t) => t.id) }],
        tabs,
        focusedTabId: null,
      }),
    }),
  };
  return openSource(client, "h", "w", bridge);
}

test("public tabs keep safe titles, never draft prompts, browser URLs or untrusted plugin params", async () => {
  const tabs = [
    tab("paseo/agent", { agentId: "a", token: privateValue }, "a"),
    {
      ...tab("paseo/browser", { browserId: "b", cookies: privateValue }, "b"),
      title: privateValue,
    },
    {
      ...tab(
        "paseo/draft",
        { draftId: "d", setup: { prompt: privateValue } },
        "d",
      ),
      title: privateValue,
    },
    { ...tab("custom/foo", { token: privateValue }, "p"), title: privateValue },
  ];
  const result = await sample(tabs).get();
  assert.equal(result.status, "ready");
  assert.equal(result.tabs[0].title, "Same name");
  assert.ok(!JSON.stringify(result).includes(privateValue));
  assert.deepEqual(
    result.tabs.map((t) => describeWorkspaceTab(t)),
    [
      open({ kind: "agent", agentId: "a" }),
      open({ kind: "browser", browserId: "b" }),
      open({ kind: "draft", draftId: "d" }),
      unsupported,
    ],
  );
});

test("plugins require matching host registration, context, and no custom parameters or identity", async () => {
  const tabs = [
    tab("example/report", {}, "1"),
    tab("example/chat", { agentId: "a" }, "2"),
    tab("foreign/report", {}, "3"),
    tab("example/report", { token: privateValue }, "4"),
    tab("example/chat", {}, "5"),
    tab("example/keyed", {}, "6"),
    tab("example/private", {}, "7"),
    tab("example/explorer", {}, "8"),
    tab("example/report", { agentId: "a" }, "9"),
  ];
  const panel = { id: "report", context: "workspace" };
  const installed = [
    { serverId: "other", id: "foreign", workspacePanels: [panel] },
    {
      serverId: "h",
      id: "example",
      workspacePanels: [
        panel,
        { id: "chat", context: "agent" },
        { ...panel, id: "keyed", identity: () => "" },
        { ...panel, id: "private", paramsSchema: {} },
        { ...panel, id: "explorer", locations: ["explorer"] },
      ],
    },
  ];
  const result = await sample(tabs, {
    getPluginRegistry: () => ({ getSnapshot: () => installed }),
  }).get();
  assert.equal(result.status, "ready");
  assert.ok(!JSON.stringify(result).includes(privateValue));
  assert.deepEqual(
    result.tabs.map((t) => describeWorkspaceTab(t)),
    [
      open({
        kind: "plugin",
        pluginId: "example",
        panelId: "report",
        context: "workspace",
      }),
      open({
        kind: "plugin",
        pluginId: "example",
        panelId: "chat",
        context: "agent",
        agentId: "a",
      }),
      ...Array(7).fill(unsupported),
    ],
  );
});

test("the optional registry is exposed as a function to the existing web bridge", () => {
  const names = [
    ...nativeExports.map((n) => (n === "useTranslation" ? "getI18n" : n)),
    "queryClient",
    "pluginButtonStore",
    "pluginRegistry",
    "collectAllPanes",
    "selectExplorerSidebarPaneId",
  ];
  const source = names
    .map(
      (name, i) =>
        "\n__d(function(g,r,i,a,m,e,d){e." +
        name +
        "=function(){};}," +
        (i + 1) +
        ",[]);",
    )
    .join("");
  const ids = resolveNativeModules(source);
  assert.equal(ids.getPluginRegistry, names.indexOf("pluginRegistry") + 1);
  assert.ok(ids.collectAllPanes && ids.selectExplorerSidebarPaneId);
  const registry = { getSnapshot: () => [] };
  assert.equal(
    readNativeExport({ pluginRegistry: registry }, "getPluginRegistry")(),
    registry,
  );
  assert.equal(
    readNativeExport({ pluginRegistry: {} }, "getPluginRegistry"),
    undefined,
  );
});

function nativeBridge(tabs) {
  const root = [
    {
      id: "explorer",
      tabIds: ["hidden"],
      tabs: [{ tabId: "hidden", target: { kind: "agent", agentId: "hidden" } }],
      focusedTabId: "hidden",
    },
    {
      id: "main",
      tabIds: tabs.map((t) => t.tabId),
      tabs,
      focusedTabId: tabs[0]?.tabId ?? null,
    },
  ];
  const listeners = new Set();
  const layoutByWorkspace = { "h:w": { root, focusedPaneId: "main" } };
  const state = { layoutByWorkspace };
  const store = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    persist: { hasHydrated: () => true },
  };
  return {
    listeners,
    layoutByWorkspace,
    store,
    bridge: {
      useWorkspaceLayoutStore: store,
      buildWorkspaceTabPersistenceKey: ({ serverId, workspaceId }) =>
        serverId + ":" + workspaceId,
      collectAllPanes: (root) => root,
      selectExplorerSidebarPaneId: () => "explorer",
    },
  };
}
const supplemental = [
  {
    tabId: "d",
    target: {
      kind: "draft",
      draftId: "draft-id",
      setup: { prompt: privateValue },
    },
  },
  {
    tabId: "b",
    target: { kind: "browser", browserId: "browser", url: privateValue },
  },
  { tabId: "p", target: { kind: "file", path: "guide.htm", preview: true } },
  {
    tabId: "f",
    target: { kind: "working_diff", focusPath: "one.ts", focusRequestId: 123 },
  },
];

test("only an exact host, workspace, pane, tab and panel match can supply missing private IDs or file options", async () => {
  const { bridge, layoutByWorkspace, store } = nativeBridge(supplemental);
  const tabs = [
    tab("paseo/draft", {}, "d"),
    tab("paseo/browser", {}, "b"),
    tab("paseo/file", { path: "guide.htm", lineStart: 1 }, "p"),
    tab("paseo/diff", {}, "f"),
    tab("paseo/draft", {}, "different"),
  ];
  const source = sample(tabs, bridge);
  const result = await source.get();
  assert.ok(!JSON.stringify(result).includes(privateValue));
  assert.deepEqual(
    result.tabs.map((t) => describeWorkspaceTab(t)),
    [
      open({ kind: "draft", draftId: "draft-id" }),
      open({ kind: "browser", browserId: "browser" }),
      open({ kind: "file", path: "guide.htm", preview: true, lineStart: 1 }),
      open({ kind: "working_diff", focusPath: "one.ts" }),
      device,
    ],
  );
  const current = layoutByWorkspace["h:w"];
  layoutByWorkspace["other:w"] = current;
  layoutByWorkspace["h:other"] = current;
  delete layoutByWorkspace["h:w"];
  assert.deepEqual(describeWorkspaceTab((await source.get()).tabs[0]), device);
  layoutByWorkspace["h:w"] = current;
  store.persist.hasHydrated = () => false;
  assert.deepEqual(describeWorkspaceTab((await source.get()).tabs[0]), device);
  store.persist.hasHydrated = () => true;
  assert.deepEqual(
    describeWorkspaceTab(
      (await sample([tab("paseo/browser", {}, "d")], bridge).get()).tabs[0],
    ),
    device,
  );
  assert.deepEqual(
    describeWorkspaceTab(
      (
        await sample(
          [tab("paseo/file", { path: "new.htm" }, "p")],
          bridge,
        ).get()
      ).tabs[0],
    ),
    open({ kind: "file", path: "new.htm" }),
  );
  current.root[1].id = "different";
  assert.deepEqual(describeWorkspaceTab((await source.get()).tabs[0]), device);
});

test("legacy bridge needs hydration, a scoped stored layout and main pane proof, never collectAllTabs alone", async () => {
  const { bridge, layoutByWorkspace, store, listeners } = nativeBridge([
    ...supplemental,
    { tabId: "t", target: { kind: "terminal", terminalId: "term" } },
    {
      tabId: "s",
      target: {
        kind: "provider_subagent",
        parentAgentId: "a",
        subagentId: "s",
      },
    },
    { tabId: "u", target: { kind: "unknown", agentId: "a" } },
    { tabId: "n", target: { kind: "new_tab" } },
  ]);
  const client = {
    hosts: {
      getSnapshot: () => [{ serverId: "h", status: "online" }],
      subscribe: () => noop,
    },
    paseo: {
      workspaces: { ref: (id) => ({ id, refresh: async () => ({ id }) }) },
    },
  };
  for (const missing of [
    "selectExplorerSidebarPaneId",
    "collectAllPanes",
    "useWorkspaceLayoutStore",
  ]) {
    const port = { ...bridge, [missing]: undefined, collectAllTabs: () => [] };
    assert.deepEqual(await openSource(client, "h", "w", port).get(), {
      status: "unsupported",
    });
  }
  const source = openSource(client, "h", "w", bridge);
  store.persist.hasHydrated = () => false;
  assert.deepEqual(await source.get(), { status: "pending" });
  store.persist.hasHydrated = () => true;
  const result = await source.get();
  assert.equal(result.focusedTabId, "d");
  assert.ok(!JSON.stringify(result).includes(privateValue));
  assert.deepEqual(
    result.tabs.map((t) => describeWorkspaceTab(t)),
    [
      open({ kind: "draft", draftId: "draft-id" }),
      open({ kind: "browser", browserId: "browser" }),
      open({ kind: "file", path: "guide.htm", preview: true }),
      open({ kind: "working_diff", focusPath: "one.ts" }),
      open({ kind: "terminal", terminalId: "term" }),
      open({ kind: "provider_subagent", parentAgentId: "a", subagentId: "s" }),
      unsupported,
      { kind: "skip" },
    ],
  );
  delete layoutByWorkspace["h:w"];
  assert.deepEqual(await source.get(), { status: "pending" });
  assert.equal(listeners.size, 0);
});

test("native-only diff focus changes wake subscribers without polling or a visible workspace", async () => {
  const { bridge, layoutByWorkspace, listeners } = nativeBridge(supplemental);
  const source = sample([tab("paseo/diff", {}, "f")], bridge);
  let calls = 0;
  const stop = source.subscribe(() => {
    calls++;
  });
  const before = { layoutByWorkspace: { ...layoutByWorkspace } };
  layoutByWorkspace["h:w"] = { ...layoutByWorkspace["h:w"] };
  for (const notify of listeners) notify({ layoutByWorkspace }, before);
  assert.equal(calls, 1);
  stop();
  assert.equal(listeners.size, 0);
});

test("an unsupported local browser remains a device placeholder", async () => {
  const result = await sample([tab("paseo/browser", { browserId: "b" })], {
    getIsElectron: () => false,
  }).get();
  assert.deepEqual(describeWorkspaceTab(result.tabs[0]), device);
});

test("an incompatible optional bridge cannot suppress a healthy host feed", async () => {
  const { bridge, store } = nativeBridge([]);
  store.subscribe = () => {
    throw new Error("unsupported");
  };
  bridge.getPluginRegistry = () => {
    throw new Error("not loaded");
  };
  const result = await sample(
    [tab("paseo/agent", { agentId: "a" }, "a"), tab("custom/widget", {}, "p")],
    bridge,
  ).get();
  assert.equal(result.status, "ready");
  assert.deepEqual(
    result.tabs.map((t) => describeWorkspaceTab(t)),
    [open({ kind: "agent", agentId: "a" }), unsupported],
  );
});
