import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  nativeExports,
  readNativeExport,
  resolveBridgeInfo,
  resolveNativeModules,
} from "../plugin/shared/bridge.ts";
import { readBridgeInfo } from "../plugin/server/bridge.ts";

function bundle(...extraModules) {
  const required = nativeExports.map((name) =>
    name === "useTranslation" ? "getI18n" : name,
  );
  const modules = [
    ...[...required, "queryClient", "pluginButtonStore"].map((name) => [name]),
    ...extraModules,
  ];
  return modules
    .map((names, index) => {
      const exports = names.map((name) => `e.${name}=function(){};`).join("");
      return `\n__d(function(g,r,i,a,m,e,d){${exports}},${index + 1},[]);`;
    })
    .join("");
}

for (const name of ["hasActiveWebOverlay", "hasActiveOverlay"]) {
  test(`Deck loads the ${name} contract and observes overlay state`, () => {
    const source = bundle(
      [name],
      ["useKeyboardActionDispatcher", "useShortcutKeys"],
    );
    const ids = resolveNativeModules(source);
    const overlayId = ids.hasActiveWebOverlay;
    assert.ok(Number.isInteger(overlayId));
    assert.ok(Number.isInteger(ids.useKeyboardActionDispatcher));
    assert.equal(ids.useActionHandler, undefined);
    let active = false;
    const module = { [name]: () => active };
    const blocked = readNativeExport(module, "hasActiveWebOverlay");
    assert.equal(blocked(), false);
    active = true;
    assert.equal(blocked(), true, "an open overlay blocks Deck shortcuts");
    active = false;
    assert.equal(blocked(), false, "closing it restores Deck shortcuts");
    assert.equal(
      ids.Composer,
      undefined,
      "optional capabilities may be absent",
    );
  });
}

test("a build without keyboard exports can still open native panes", () => {
  const ids = resolveNativeModules(bundle());
  assert.ok(Number.isInteger(ids.WorkspacePaneContent));
  assert.equal(
    ids.WorkspaceFocusProvider,
    undefined,
    "Paseo 0.22 moved pane focus into WorkspacePaneContent",
  );
  assert.equal(ids.hasActiveWebOverlay, undefined);
  assert.equal(ids.useKeyboardActionDispatcher, undefined);
  assert.equal(ids.useActionHandler, undefined);
  assert.equal(readNativeExport({}, "hasActiveWebOverlay"), undefined);
});

test("older builds may still provide the optional workspace focus wrapper", () => {
  const ids = resolveNativeModules(bundle(["WorkspaceFocusProvider"]));
  assert.ok(Number.isInteger(ids.WorkspaceFocusProvider));
});

test("v0.22 exposes the retained panel wrapper as an optional capability", () => {
  const ids = resolveNativeModules(bundle(["RetainedPanel"]));
  assert.ok(Number.isInteger(ids.RetainedPanel));
});

test("Agent rendering optimizations can be resolved independently on compatible hosts", () => {
  const names = [
    "useRevealedText",
    "visibleRevealedText",
    "convertLinkedPasteToMarkdown",
    "readPromptTokens",
    "useRetainedPanelActive",
  ];
  const legacy = resolveNativeModules(bundle());
  const current = resolveNativeModules(bundle(...names.map((name) => [name])));
  for (const name of names) {
    assert.equal(legacy[name], undefined);
    assert.ok(Number.isInteger(current[name]), name);
  }
});

test("v0.22 exposes the workspace context factories used by Deck sheets", () => {
  const ids = resolveNativeModules(
    bundle([
      "WorkspaceProvider",
      "WorkspaceScreenModelProvider",
      "createWorkspaceScreenModel",
      "createWorkspaceHostPort",
    ]),
  );
  for (const name of [
    "WorkspaceProvider",
    "WorkspaceScreenModelProvider",
    "createWorkspaceScreenModel",
    "createWorkspaceHostPort",
  ])
    assert.ok(Number.isInteger(ids[name]), `${name} is available`);
});

test("v0.20 resolves the host action hooks without the legacy dispatcher", () => {
  const ids = resolveNativeModules(
    bundle(
      ["useActionScope", "useActionHandler"], // Public plugin hooks.
      ["useActionRegistry", "useActionScope", "useActionHandler"],
    ),
  );
  assert.equal(ids.useKeyboardActionDispatcher, undefined);
  assert.equal(ids.useActionHandler, nativeExports.length + 4);
  assert.equal(ids.useActionScope, ids.useActionHandler);
});

test("the action prefix follows the client bundle even for a daemon fallback", () => {
  for (const prefix of ["paseo/workspace.", "paseo.workspace."]) {
    const info = resolveBridgeInfo(
      "index.js",
      '"' + prefix + 'tab.menu.open"' + bundle(),
    );
    assert.equal(info.workspaceActionPrefix, prefix);
  }
});

test("Deck resolves its full bridge against the installed Paseo bundle", async () => {
  const base =
    process.env.PASEO_DECK_APP_DIST ??
    "/Applications/Paseo.app/Contents/Resources/app-dist";
  const html = await readFile(`${base}/index.html`, "utf8");
  const path = html.match(
    /src="([^"]*\/_expo\/static\/js\/web\/index-[^"]+\.js)"/,
  )[1];
  const source = await readFile(`${base}${path}`, "utf8");
  const { moduleIds: ids, workspaceActionPrefix: prefix } = resolveBridgeInfo(
    path,
    source,
  );
  if (
    source.includes(".SidebarWorkspaceArchiveButton=") &&
    source.includes(".SidebarWorkspaceMenu=")
  )
    assert.ok(
      Number.isInteger(ids.SidebarWorkspaceMenu),
      "workspace row menu is available",
    );
  for (const action of [
    "tab.menu.open",
    "tab.close-current",
    "tab.next",
    "tab.previous",
    "tab.navigate.index",
    "tab.target.agent",
    "terminal.new",
    "pane.split.right",
    "pane.split.down",
  ])
    assert.ok(source.includes('"' + prefix + action + '"'), prefix + action);
  if (source.includes(".buildWorkspacePaneContentModel=")) {
    assert.ok(Number.isInteger(ids.DiffDocumentWorkspaceCacheProvider));
  } else {
    for (const name of [
      "PaneProvider",
      "PaneFocusProvider",
      "usePaneTabState",
      "createScriptOperations",
    ])
      assert.ok(Number.isInteger(ids[name]), name);
    assert.ok(source.includes(".useTabPanelRevision="));
  }
  for (const name of [...nativeExports, "queryClient", "pluginButtonStore"])
    assert.ok(Number.isInteger(ids[name]), `${name} is available`);
  for (const name of [
    "WorkspaceProvider",
    "WorkspaceScreenModelProvider",
    "createWorkspaceScreenModel",
    "createWorkspaceHostPort",
  ])
    assert.ok(Number.isInteger(ids[name]), `${name} is available in v0.22`);
});

test("readBridgeInfo resolves PluginTile from the installed Paseo chunks", async () => {
  const info = await readBridgeInfo();
  assert.ok(
    Number.isInteger(info.moduleIds.PluginTile),
    "PluginTile module ID is resolved from settings or shared chunk",
  );
});
