import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const resources =
  process.env.PASEO_DECK_APP_RESOURCES ??
  "/Applications/Paseo.app/Contents/Resources";
const executable =
  process.env.PASEO_DECK_NODE ??
  resolve(
    resources,
    "../Frameworks/Paseo Helper.app/Contents/MacOS/Paseo Helper",
  );
const pluginDirectory = fileURLToPath(new URL("../plugin", import.meta.url));
const zod = createRequire(import.meta.url)("../plugin/node_modules/zod");
const compile = `
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const server = join(process.argv[1], "app.asar/node_modules/@getpaseo/server");
const { version } = JSON.parse(readFileSync(join(server, "package.json"), "utf8"));
const { compileDirectoryPlugin } = await import(pathToFileURL(
  join(server, "dist/server/server/plugins/compiler-build.js"),
).href);
const { clientBundle } = await compileDirectoryPlugin(process.argv[2], version);
process.stdout.write(JSON.stringify({ clientBundle }));
`;

function proxyModule(overrides = {}) {
  const fallback = function () {
    return null;
  };
  return new Proxy(overrides, {
    get(target, property) {
      if (property in target) return target[property];
      if (property === "__esModule") return true;
      if (property === "then") return undefined;
      return fallback;
    },
  });
}

function nativeHost(platform, bundle, { declarative = true } = {}) {
  const agent = {
    id: "agent-a",
    workspaceId: "workspace-a",
    title: "Agent A",
    createdAt: 1,
    updatedAt: 1,
  };
  const workspace = {
    id: "workspace-a",
    projectId: "project-a",
    projectDisplayName: "Project",
    name: "main",
    title: "main",
  };
  const subscription = () => ({
    release: async () => {},
    subscribe: () => () => {},
  });
  const calls = {
    composerItems: [],
    newWorkspaceItems: [],
    rowBadges: [],
    commandCenterItems: [],
    pillItems: [],
    pills: [],
    pillUpdates: [],
    screens: [],
  };
  const client = proxyModule({
    addScreen: () => () => {},
    addSidebarHeaderItem: () => () => {},
    addSettingsScreen: () => () => {},
    addCommandCenterItem(contribution) {
      calls.commandCenterItems.push(contribution);
      return () => {};
    },
    addAction() {},
    addKeybinding() {},
    addComposerItem(contribution) {
      calls.composerItems.push(contribution);
      return () => {};
    },
    addNewWorkspaceItem(contribution) {
      calls.newWorkspaceItems.push(contribution);
      return () => {};
    },
    addWorkspaceRowBadgeItem(contribution) {
      calls.rowBadges.push(contribution);
      return () => {};
    },
    ...(declarative
      ? {
          addComposerPillItem(contribution) {
            calls.pillItems.push(contribution);
            return () => {};
          },
        }
      : {}),
    addComposerPill(contribution) {
      calls.pills.push(contribution);
      return {
        update(patch) {
          calls.pillUpdates.push(patch);
        },
        remove() {
          contribution.removed = true;
        },
      };
    },
    rpc: async () => ({ status: "unsupported" }),
    subscribe: () => undefined,
    openScreen(input) {
      calls.screens.push(input);
    },
    paseo: {
      agents: {
        list: async () => ({
          entries: [{ agent }],
          subscription: subscription(),
        }),
        subscribe: () => () => {},
        ref: () => ({ current: () => agent, refresh: async () => agent }),
      },
      workspaces: {
        list: async () => ({
          entries: [workspace],
          subscription: subscription(),
        }),
        subscribe: () => () => {},
        ref: () => ({
          refresh: async () => workspace,
          setTitle: async () => {},
          setMetadata: async () => {},
        }),
      },
    },
  });
  const react = proxyModule({
    useEffect(effect) {
      effect();
    },
    useMemo(compute) {
      return compute();
    },
    useSyncExternalStore(_subscribe, get) {
      return get();
    },
    createContext(value) {
      return { Provider: null, Consumer: null, value };
    },
    useContext: () => null,
    useState: (value) => [
      typeof value === "function" ? value() : value,
      () => {},
    ],
    useRef: (value) => ({ current: value }),
    useCallback: (callback) => callback,
  });
  const ComposerPill = function ComposerPill() {
    return null;
  };
  const pluginUi = proxyModule({
    Select: () => null,
    WorkspaceRowBadge: () => null,
    useToast: () => ({ show() {}, error() {} }),
    useNewWorkspace: () => ({}),
    usePaseo: () => client.paseo,
    useRpc: () => async () => ({}),
    ...(declarative ? { ComposerPill } : {}),
  });
  const modules = {
    react,
    "react/jsx-runtime": proxyModule({
      jsx: (type, props) => ({ type, props }),
      jsxs: (type, props) => ({ type, props }),
      Fragment: "Fragment",
    }),
    "react-native": proxyModule({
      Platform: {
        OS: platform,
        select: (options) =>
          platform in options ? options[platform] : options.default,
      },
      StyleSheet: {
        create: (styles) => styles,
        flatten: (styles) => styles,
        absoluteFill: {},
        absoluteFillObject: {},
        hairlineWidth: 1,
      },
      AppState: {
        currentState: "active",
        addEventListener: () => ({ remove() {} }),
      },
      useWindowDimensions: () => ({
        width: 390,
        height: 844,
        fontScale: 1,
      }),
      BackHandler: { addEventListener: () => ({ remove() {} }) },
    }),
    "@getpaseo/plugin": proxyModule({
      defineRpc: (input) => input,
      defineSubscription: undefined,
      defineSettings: (input) => input,
    }),
    "@getpaseo/plugin/client": proxyModule({
      usePaseo: () => client.paseo,
      useRpc: () => async () => ({}),
      useNewWorkspace: () => ({}),
      openExternalUrl: async () => {},
      useSettings: () => [undefined, { update() {} }],
    }),
    "@getpaseo/plugin/client/ui": pluginUi,
    "@tanstack/react-query": proxyModule({
      useQuery: () => ({}),
      useMutation: () => ({ mutate() {} }),
      useQueryClient: () => ({}),
      useIsMutating: () => 0,
      keepPreviousData: () => undefined,
    }),
    zod,
  };
  const inner = new Function("return " + bundle)();
  const plugin = inner((name) => {
    if (!(name in modules)) throw new Error(`Missing mock module: ${name}`);
    return modules[name];
  });
  return { plugin, client, calls, ComposerPill };
}

test("mobile native hosts get the Add to Deck composer pill and native entries", async () => {
  const { stdout } = await run(
    executable,
    ["--input-type=module", "-e", compile, resources, pluginDirectory],
    {
      cwd: pluginDirectory,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  const { clientBundle } = JSON.parse(stdout);

  const assertNativeEntries = (platform, calls) => {
    assert.deepEqual(
      calls.composerItems.map(({ id }) => id),
      ["deck-native-host"],
      `${platform}: composer host observer registers`,
    );
    assert.deepEqual(
      calls.newWorkspaceItems.map(({ id }) => id),
      ["deck-destination"],
      `${platform}: New workspace Deck field registers`,
    );
    assert.deepEqual(
      calls.rowBadges.map(({ id }) => id),
      ["deck-membership"],
      `${platform}: workspace row badge registers`,
    );
    assert.ok(
      calls.commandCenterItems.some(({ id }) => id === "add-agent-to-deck"),
      `${platform}: Command Center action registers`,
    );
    assert.equal(
      calls.commandCenterItems.some(({ id }) => id === "add-workspace-to-deck"),
      false,
      `${platform}: whole-workspace binding requires a desktop layout source`,
    );
  };

  for (const platform of ["ios", "android"]) {
    const modern = nativeHost(platform, clientBundle);
    const cleanupModern = modern.plugin.default(modern.client);
    try {
      assertNativeEntries(platform, modern.calls);
      assert.equal(
        modern.calls.pillItems.length,
        1,
        `${platform}: declarative composer pill registers`,
      );
      const item = modern.calls.pillItems[0];
      assert.equal(item.id, "join-deck");
      assert.equal(item.title, "加入 Deck");
      assert.equal(typeof item.Component, "function");

      const props = {
        host: { id: "host-1", label: "Host" },
        workspaceId: "workspace-a",
        agentId: "agent-a",
      };
      const rendered = item.Component(props);
      await new Promise((resolve) => setTimeout(resolve, 20));
      const field = modern.calls.newWorkspaceItems[0].Component({
        host: props.host,
      });
      assert.deepEqual(
        field.props.options.map(({ value }) => value),
        ["none", "auto", "current", "new"],
        `${platform}: only single-Agent destinations are available`,
      );
      assert.equal(rendered.type, modern.ComposerPill);
      assert.equal(rendered.props.label, "加入 Deck");
      assert.equal(rendered.props.title, "加入 Deck");
      assert.equal(rendered.props.icon.length, 1);
      assert.equal(
        modern.calls.pills.length,
        0,
        `${platform}: imperative pill is not duplicated`,
      );

      rendered.props.onPress();
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(
        modern.calls.screens.length,
        1,
        `${platform}: join opens Deck`,
      );
      assert.equal(modern.calls.screens[0].screenId, "main");
      assert.ok(modern.calls.screens[0].params.tabId);
      assert.equal(
        item.Component(props),
        null,
        `${platform}: declarative pill hides once the Agent is in Deck`,
      );
    } finally {
      cleanupModern();
    }

    const legacy = nativeHost(platform, clientBundle, { declarative: false });
    const cleanupLegacy = legacy.plugin.default(legacy.client);
    try {
      assertNativeEntries(platform, legacy.calls);
      const observer = legacy.calls.composerItems[0].Component;
      observer({ host: { id: "host-1" } });
      await new Promise((resolve) => setTimeout(resolve, 20));

      assert.equal(
        legacy.calls.pills.length,
        1,
        `${platform}: legacy composer pill registers`,
      );
      const pill = legacy.calls.pills[0];
      assert.equal(pill.id, "join-deck");
      assert.equal(pill.workspaceId, "workspace-a");
      assert.equal(pill.agentId, "agent-a");
      assert.equal(pill.button.title, "加入 Deck");
      assert.equal(pill.button.visible, true);
      assert.equal(pill.button.behavior.kind, "action");

      pill.button.behavior.onPress();
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(
        legacy.calls.screens.length,
        1,
        `${platform}: legacy join opens Deck`,
      );
      assert.equal(legacy.calls.screens[0].screenId, "main");
      assert.ok(legacy.calls.screens[0].params.tabId);
      assert.deepEqual(
        legacy.calls.pillUpdates.at(-1),
        { visible: false },
        `${platform}: legacy pill hides once the Agent is in Deck`,
      );
    } finally {
      cleanupLegacy();
    }
  }
});
