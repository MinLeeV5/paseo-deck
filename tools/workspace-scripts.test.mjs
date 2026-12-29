import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "../plugin/node_modules/typescript/lib/typescript.js";
import { createDeckScriptOperations } from "../plugin/client/script-operations.ts";

const source = await readFile(
  new URL("../plugin/client/official-menus.tsx", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.ReactJSX,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const jsx = (type, props) => ({ type, props });
const module = { exports: {} };
vm.runInNewContext(`(function(require,module,exports){${compiled}\n})`)(
  (id) => {
    if (id === "react/jsx-runtime") return { jsx, jsxs: jsx };
    if (id === "react") return {};
    if (id === "react-native") return { View: "view", Text: "text" };
    if (id === "@getpaseo/plugin/client/ui") return { Icon: "icon" };
    if (id === "./compact-ui") return { IconButton: "icon-button" };
    throw new Error(`Unexpected import: ${id}`);
  },
  module,
  module.exports,
);
const { ScriptButton, ScriptMenu } = module.exports;

const legacyLinkActions = {
  resolveLinks: () => ({ selected: null, targets: [] }),
  selectRoute: () => {},
};

function harness(lifecycle = "idle", linkActions = legacyLinkActions) {
  const calls = [];
  const client = { host: "script-host" };
  const script = {
    scriptName: "dev",
    lifecycle,
    terminalId: lifecycle === "running" ? "terminal" : null,
    exitCode: null,
  };
  const props = {
    serverId: "script-host",
    workspaceId: "workspace",
    scripts: [script],
    liveTerminalIds: ["terminal"],
    hideLabels: true,
    onScriptTerminalStarted: (id) => calls.push(["started", id]),
    onViewTerminal: (id) => calls.push(["view", id]),
    onOpenUrlInBrowserTab: (url) => calls.push(["open", url]),
  };
  let actions;
  const bridge = {
    useHostRuntimeClient(id) {
      assert.equal(id, props.serverId);
      return client;
    },
    useWorkspaceScriptActions(input) {
      assert.equal(
        input.client,
        client,
        "actions need the selected host client",
      );
      assert.equal(input.workspaceId, props.workspaceId);
      assert.equal(input.scripts, props.scripts);
      actions = {
        start: (name) => {
          calls.push(["start", name]);
          input.onScriptTerminalStarted("terminal");
        },
        stop: (name) => calls.push(["stop", name]),
        restart: (name) => calls.push(["restart", name]),
        ...linkActions,
        copyUrl: (link) => calls.push(["copy", link]),
        isStartPending: false,
        isStopPending: false,
      };
      return actions;
    },
    WorkspaceScriptsButton(input) {
      // The native menu first consumes actions when it opens its script rows.
      assert.equal(input.actions, actions);
      for (const script of input.scripts) input.actions.resolveLinks(script);
      input.actions.start("dev");
    },
    MenuItem: "menu-item",
  };
  const theme = { colors: { foregroundMuted: "gray" } };
  return { props, bridge, theme, calls };
}

function descendants(node) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(descendants);
  return [node, ...descendants(node.props?.children)];
}

test("the native script button opens with actions bound to its host and opens the started terminal", () => {
  const { props, bridge, calls } = harness();
  const button = ScriptButton({ ...props, bridge });
  assert.equal(button.type, bridge.WorkspaceScriptsButton);
  assert.equal(button.props.hideLabels, true);
  button.type(button.props);
  assert.deepEqual(calls, [
    ["start", "dev"],
    ["started", "terminal"],
  ]);
});

for (const [name, linkActions] of [
  ["route links", legacyLinkActions],
  ["local links", { resolveLocalLink: () => null }],
]) {
  test(`the More menu starts scripts using the selected host client with ${name}`, () => {
    const { props, bridge, theme, calls } = harness("idle", linkActions);
    const menu = ScriptMenu({ ...props, bridge, theme });
    const row = descendants(menu).find((node) => node.type === "menu-item");
    row.props.onSelect();
    assert.deepEqual(calls, [
      ["start", "dev"],
      ["started", "terminal"],
    ]);
  });
}

test("the More menu opens and copies the local service link", () => {
  const link = { label: "localhost:3000", url: "http://localhost:3000" };
  const { props, bridge, theme, calls } = harness("running", {
    resolveLocalLink: () => link,
  });
  const nodes = descendants(ScriptMenu({ ...props, bridge, theme }));
  nodes
    .find((node) => node.props?.children === `打开 dev · ${link.label}`)
    .props.onSelect();
  nodes
    .find((node) => node.props?.children === "复制 dev 地址")
    .props.onSelect();
  assert.deepEqual(calls, [
    ["open", link.url],
    ["copy", link],
  ]);
});

test("the More menu still selects routes on hosts with route links", () => {
  const link = { kind: "direct", label: "host:3000", url: "http://host:3000" };
  const { props, bridge, theme, calls } = harness("running", {
    resolveLinks: () => ({ selected: link, targets: [link] }),
    selectRoute: (kind) => calls.push(["selectRoute", kind]),
  });
  const nodes = descendants(ScriptMenu({ ...props, bridge, theme }));
  nodes
    .find((node) => node.props?.children === `打开 dev · ${link.label}`)
    .props.onSelect();
  nodes
    .find((node) => node.props?.children === "复制 dev 地址")
    .props.onSelect();
  assert.deepEqual(calls, [
    ["selectRoute", link.kind],
    ["open", link.url],
    ["copy", link],
  ]);
});

test("running scripts in More can be viewed, stopped, and restarted", () => {
  const { props, bridge, theme, calls } = harness("running");
  const nodes = descendants(ScriptMenu({ ...props, bridge, theme }));
  nodes.find((node) => node.type === "menu-item").props.onSelect();
  nodes.find((node) => node.props?.label === "停止 dev").props.onPress();
  nodes.find((node) => node.props?.label === "重启 dev").props.onPress();
  assert.deepEqual(calls, [
    ["view", "terminal"],
    ["stop", "dev"],
    ["restart", "dev"],
  ]);
});

test("hosts without script operations keep the legacy script hook", () => {
  const bridge = { createWorkspaceHostPort: () => assert.fail("unused") };
  assert.equal(
    createDeckScriptOperations(bridge, "host", "workspace"),
    undefined,
  );
});

test("0.23 opens script terminals in Deck and shares operations between both menus", () => {
  const { props, bridge, theme, calls } = harness("running", {
    resolveLocalLink: () => null,
  });
  const operationsState = { pending: false };
  const operations = { getSnapshot: () => operationsState };
  bridge.createWorkspaceHostPort = (options) => options;
  bridge.createScriptOperations = (workspace, host, tabs, pending) => {
    assert.deepEqual(workspace, {
      serverId: props.serverId,
      workspaceId: props.workspaceId,
      key: "script-host:workspace",
    });
    pending.trackScriptTerminal("terminal");
    tabs.open({ kind: "terminal", terminalId: "terminal" });
    host.reportScriptFailure("failure");
    return operations;
  };
  const current = createDeckScriptOperations(
    bridge,
    props.serverId,
    props.workspaceId,
    props.onScriptTerminalStarted,
    (error) => calls.push(["error", error]),
  );
  const useActions = bridge.useWorkspaceScriptActions;
  bridge.useWorkspaceScriptActions = (input) => {
    assert.equal(input.operations, operations);
    assert.equal(input.operationsState, operationsState);
    return useActions(input);
  };
  const shared = {
    ...props,
    bridge,
    operations: current,
    operationsState: current.getSnapshot(),
  };
  ScriptButton(shared);
  const nodes = descendants(ScriptMenu({ ...shared, theme }));
  nodes.find((node) => node.props?.label === "停止 dev").props.onPress();
  nodes.find((node) => node.props?.label === "重启 dev").props.onPress();
  assert.deepEqual(calls, [
    ["started", "terminal"],
    ["error", "failure"],
    ["stop", props.scripts[0]],
    ["restart", props.scripts[0]],
  ]);
});
