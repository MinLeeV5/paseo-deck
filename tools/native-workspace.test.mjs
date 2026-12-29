import test from "node:test";
import assert from "node:assert/strict";
import {
  createPaneWorkspace,
  scopePaneWorkspace,
} from "../plugin/client/native-workspace.ts";

const workspace = { serverId: "host", workspaceId: "ws", key: "host:ws" };

test("retained panes leave the host's pending terminal registration intact", () => {
  assert.equal(createPaneWorkspace({}, workspace), null);
  const bind = () => assert.fail("must not claim real workspace terminals");
  const port = { tabs: { bindPendingTerminals: bind, close() {} } };
  const model = { dispose() {} };
  const bridge = {
    WorkspaceProvider() {},
    WorkspaceScreenModelProvider() {},
    createWorkspaceHostPort: () => port,
    createWorkspaceScreenModel(ref, host) {
      assert.equal(ref, workspace);
      assert.equal(host.tabs.bindPendingTerminals, undefined);
      assert.equal(host.tabs.close, port.tabs.close);
      return model;
    },
  };
  assert.equal(createPaneWorkspace(bridge, workspace), model);
  assert.equal(port.tabs.bindPendingTerminals, bind);
  const legacyPort = {};
  bridge.createWorkspaceHostPort = () => legacyPort;
  bridge.createWorkspaceScreenModel = (_, host) => {
    assert.equal(host, legacyPort);
    return model;
  };
  assert.equal(createPaneWorkspace(bridge, workspace), model);
});

test("0.23 workspace commands keep opens, draft handoff, file links and state in the originating Deck tab", async () => {
  const calls = [];
  const record =
    (key) =>
    (...args) =>
      calls.push([key, ...args]);
  const original = {
    workspace,
    diffDocuments: {},
    dialogs: { openImportSheet: record("host import") },
    commands: {
      tabs: {
        open: record("host open"),
        replace: record("sheet replace"),
        setState: record("sheet state"),
        close: record("sheet close"),
      },
      files: { openFromPane: record("host file") },
    },
  };
  const model = scopePaneWorkspace(original, {
    tab: { tabId: "deck" },
    onOpenTab: record("open"),
    onOpenPreferredTarget: record("preferred"),
    onOpenTargetToSide: record("side"),
    onRetargetCurrentTab: record("replace"),
    onSetCurrentTabState: record("state"),
    onCloseCurrentTab: record("close"),
    onOpenWorkspaceFile: record("file"),
    onOpenImportSheet: record("import"),
  });
  assert.equal(model.diffDocuments, original.diffDocuments);
  const { tabs, files } = model.commands;
  const agent = { kind: "agent", agentId: "agent" };
  const file = { kind: "file", path: "test.txt" };
  const request = {
    location: { path: "test.txt", lineStart: 4 },
    disposition: "side",
  };
  assert.equal(tabs.open(agent, { parentTabId: "deck" }), undefined);
  tabs.openPreview(file, "explorerFiles");
  tabs.openBeside(file, "deck");
  tabs.replace("deck", agent);
  tabs.setState("deck", { line: 4 });
  files.openFromPane({ request, parentTabId: "deck" });
  model.dialogs.openImportSheet();
  await tabs.close("deck");
  tabs.replace("sheet", agent);
  tabs.setState("sheet", null);
  await tabs.close("sheet");
  original.commands.tabs.open(file);
  assert.deepEqual(calls, [
    ["open", agent],
    ["preferred", file],
    ["side", file],
    ["replace", agent],
    ["state", { line: 4 }],
    ["file", request],
    ["import"],
    ["close"],
    ["sheet replace", "sheet", agent],
    ["sheet state", "sheet", null],
    ["sheet close", "sheet"],
    ["host open", file],
  ]);
});
