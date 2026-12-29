import test from "node:test";
import assert from "node:assert/strict";
import {
  DECK_LISTING_ID,
  DECK_PLUGIN_ID,
  DECK_PLUGIN_NAME,
  extractSettingsBundlePaths,
  installPluginListIconPatch,
  patchPluginTileModule,
  pulseDeckPluginListCache,
  withDeckPluginIcon,
} from "../plugin/client/plugin-list-icon.ts";
import { deckIconUri } from "../plugin/client/deck-icon-data.ts";

const render = (component, props) => component(props);

function createFakeFrames() {
  let nextId = 1;
  const callbacks = new Map();
  return {
    schedule(callback) {
      const id = nextId++;
      callbacks.set(id, callback);
      return id;
    },
    cancel(id) {
      callbacks.delete(id);
    },
    flushAll() {
      const pending = [...callbacks.values()];
      callbacks.clear();
      for (const callback of pending) callback();
    },
    get pendingCount() {
      return callbacks.size;
    },
  };
}

function createFakeQueryClient(initialList) {
  let currentList = initialList;
  const history = [];
  return {
    client: {
      getQueryCache() {
        return {
          getAll() {
            return [
              {
                queryKey: ["plugins", "host-1"],
                state: { data: currentList },
              },
              {
                queryKey: ["other"],
                state: { data: "ignored" },
              },
            ];
          },
        };
      },
      setQueryData(queryKey, updater) {
        assert.deepEqual(queryKey, ["plugins", "host-1"]);
        currentList = updater(currentList);
        history.push(currentList);
      },
    },
    get current() {
      return currentList;
    },
    history,
  };
}

function createMetroHarness() {
  const modules = new Map();
  const runtime = {
    __d(factory, moduleId, dependencyMap) {
      if (modules.has(moduleId)) return;
      modules.set(moduleId, {
        factory,
        dependencyMap,
        initialized: false,
        module: { exports: {} },
      });
    },
    __r(id) {
      const entry = modules.get(id);
      if (!entry) throw new Error(`Requiring unknown module "${id}".`);
      if (!entry.initialized) {
        entry.initialized = true;
        entry.factory(
          globalThis,
          runtime.__r,
          runtime.__r,
          runtime.__r,
          entry.module,
          entry.module.exports,
          entry.dependencyMap,
        );
      }
      return entry.module.exports;
    },
  };
  return runtime;
}

function registerPluginTileModule(runtime, moduleId, tileCalls, rowCalls) {
  runtime.__d(
    (_g, _r, _i, _a, _m, exports) => {
      function PluginTile(props) {
        tileCalls.push(props);
        return { type: "PluginTile", props };
      }
      function PluginRow(props) {
        rowCalls.push(props);
        // Simulate Paseo's bundled module calling local `s` instead of exports.PluginTile.
        return {
          type: "PluginRow",
          props,
          tile: PluginTile({ name: props.name, icon: props.icon }),
        };
      }
      exports.PluginTile = PluginTile;
      exports.PluginRow = PluginRow;
    },
    moduleId,
    [],
  );
}

test("extractSettingsBundlePaths extracts unique settings-screen bundle paths", () => {
  const source =
    '__d(fn,4287,{"paths":{"4335":"/_expo/static/js/web/settings-screen-acaf3d71.js","4336":"/_expo/static/js/web/settings-screen-acaf3d71.js","4337":"/_expo/static/js/web/settings-screen-next.js"}});';
  assert.deepEqual(extractSettingsBundlePaths(source), [
    "/_expo/static/js/web/settings-screen-acaf3d71.js",
    "/_expo/static/js/web/settings-screen-next.js",
  ]);
  assert.deepEqual(extractSettingsBundlePaths("no chunks here"), []);
});

test("withDeckPluginIcon injects icon only for Paseo Deck without existing icon", () => {
  for (const testID of [
    `plugin-row-${DECK_PLUGIN_ID}`,
    `plugin-update-${DECK_PLUGIN_ID}`,
    `plugin-listing-${DECK_LISTING_ID}`,
  ]) {
    assert.deepEqual(withDeckPluginIcon({ name: "Any", testID }), {
      name: "Any",
      testID,
      icon: deckIconUri,
    });
  }

  assert.deepEqual(withDeckPluginIcon({ name: DECK_PLUGIN_NAME, size: "lg" }), {
    name: DECK_PLUGIN_NAME,
    size: "lg",
    icon: deckIconUri,
  });
  assert.deepEqual(
    withDeckPluginIcon({ name: `${DECK_PLUGIN_NAME}\u200B`, size: "lg" }),
    {
      name: `${DECK_PLUGIN_NAME}\u200B`,
      size: "lg",
      icon: deckIconUri,
    },
  );

  const existing = {
    name: DECK_PLUGIN_NAME,
    testID: `plugin-row-${DECK_PLUGIN_ID}`,
    icon: "https://example.com/custom.png",
  };
  assert.equal(withDeckPluginIcon(existing), existing);

  const impostor = {
    name: DECK_PLUGIN_NAME,
    testID: "plugin-row-impostor",
  };
  assert.equal(withDeckPluginIcon(impostor), impostor);

  const other = { name: "Other Plugin", size: "lg" };
  assert.equal(withDeckPluginIcon(other), other);
});

test("channel 1 patches lazily loaded PluginTile and PluginRow and restores on dispose", () => {
  const runtime = createMetroHarness();
  const originalDefine = runtime.__d;
  const tileCalls = [];
  const rowCalls = [];
  const frames = createFakeFrames();

  const dispose = installPluginListIconPatch({
    runtime,
    render,
    getScriptUrls: () => [],
    fetchSource: async () => undefined,
    scheduleFrame: frames.schedule,
    cancelFrame: frames.cancel,
  });

  registerPluginTileModule(runtime, 6375, tileCalls, rowCalls);
  const exports = runtime.__r(6375);

  const rowResult = exports.PluginRow({
    name: DECK_PLUGIN_NAME,
    testID: `plugin-row-${DECK_PLUGIN_ID}`,
  });
  assert.equal(rowResult.props.icon, deckIconUri);
  assert.equal(rowResult.tile.props.icon, deckIconUri);

  const detailResult = exports.PluginTile({
    name: DECK_PLUGIN_NAME,
    size: "lg",
  });
  assert.equal(detailResult.props.icon, deckIconUri);

  const otherResult = exports.PluginRow({
    name: "Other",
    testID: "plugin-row-other",
  });
  assert.equal(otherResult.props.icon, undefined);

  // Repeated patching of the same module object is idempotent.
  const second = patchPluginTileModule(exports, render);
  assert.equal(second.patched, false);

  dispose();
  assert.equal(runtime.__d, originalDefine);

  const restoredRow = exports.PluginRow({
    name: DECK_PLUGIN_NAME,
    testID: `plugin-row-${DECK_PLUGIN_ID}`,
  });
  assert.equal(restoredRow.props.icon, undefined);
  assert.equal(restoredRow.tile.props.icon, undefined);

  const restoredDetail = exports.PluginTile({
    name: DECK_PLUGIN_NAME,
    size: "lg",
  });
  assert.equal(restoredDetail.props.icon, undefined);
});

test("channel 2 patches preloaded module via fetched settings bundle and pulses queryClient", async () => {
  const runtime = createMetroHarness();
  const tileCalls = [];
  const rowCalls = [];
  const frames = createFakeFrames();
  const query = createFakeQueryClient([
    { id: "other", name: "Other" },
    { id: DECK_PLUGIN_ID, name: DECK_PLUGIN_NAME },
  ]);

  runtime.__d(
    (_g, _r, _i, _a, _m, exports) => {
      exports.queryClient = query.client;
    },
    10,
    [],
  );
  registerPluginTileModule(runtime, 6375, tileCalls, rowCalls);
  const exports = runtime.__r(6375);

  const indexUrl = "http://127.0.0.1:6767/_expo/static/js/web/index-abc.js";
  const settingsPath = "/_expo/static/js/web/settings-screen-def.js";
  const indexSource = `\n__d(function(g,r,i,a,m,e,d){e.queryClient=1;},10,[]);\n__d(function(){},{"paths":{"4335":"${settingsPath}"}});`;
  const settingsSource = `\n__d(function(g,r,i,a,m,e,d){e.PluginTile=1;e.PluginRow=1;},6375,[]);`;

  const dispose = installPluginListIconPatch({
    runtime,
    render,
    getScriptUrls: () => [indexUrl],
    fetchSource: async (url) => {
      if (url === indexUrl) return indexSource;
      if (url === `http://127.0.0.1:6767${settingsPath}`) return settingsSource;
      return undefined;
    },
    scheduleFrame: frames.schedule,
    cancelFrame: frames.cancel,
  });

  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(
    exports.PluginRow({
      name: DECK_PLUGIN_NAME,
      testID: `plugin-row-${DECK_PLUGIN_ID}`,
    }).props.icon,
    deckIconUri,
  );
  assert.equal(query.current[1].name, `${DECK_PLUGIN_NAME}\u200B`);
  assert.equal(frames.pendingCount, 1);

  frames.flushAll();
  assert.equal(query.current[1].name, DECK_PLUGIN_NAME);
  assert.equal(query.current[0].name, "Other");
  assert.equal(query.history.length, 2);

  dispose();
  assert.equal(
    exports.PluginTile({ name: DECK_PLUGIN_NAME, size: "lg" }).props.icon,
    undefined,
  );
});

test("0.23 preloaded shared chunk supplies the plugin tile without a settings reference", async () => {
  const runtime = createMetroHarness();
  registerPluginTileModule(runtime, 6809, [], []);
  const exports = runtime.__r(6809);
  const root = "https://local.test/_expo/static/js/web/";
  const common = root + "__common-hash.js";
  const dispose = installPluginListIconPatch({
    runtime,
    render,
    getScriptUrls: () => [root + "index-build.js", common],
    fetchSource: async (url) =>
      url === common
        ? "\n__d(function(g,r,i,a,m,e,d){e.PluginTile=1;e.PluginRow=1;},6809,[]);"
        : "index",
    scheduleFrame: () => 0,
    cancelFrame() {},
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    exports.PluginTile({ name: DECK_PLUGIN_NAME }).props.icon,
    deckIconUri,
  );
  dispose();
  assert.equal(
    exports.PluginTile({ name: DECK_PLUGIN_NAME }).props.icon,
    undefined,
  );
});

test("the daemon cannot supply plugin tile IDs for a different client bundle", async () => {
  const runtime = createMetroHarness();
  registerPluginTileModule(runtime, 100, [], []);
  const exports = runtime.__r(100);
  const original = exports.PluginTile;
  const dispose = installPluginListIconPatch({
    runtime,
    render,
    getScriptUrls: () => [
      "file:///app/_expo/static/js/web/index-client.js?v=1",
    ],
    fetchSource: async () => undefined,
    readFallbackInfo: async () => ({
      bundleName: "index-daemon.js",
      moduleIds: { PluginTile: 100 },
    }),
    scheduleFrame: () => 0,
    cancelFrame() {},
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(exports.PluginTile, original);
  dispose();
});

test("channel 2 uses fallback info when fetch fails and stays silent if module is not yet loaded", async () => {
  const runtime = createMetroHarness();
  const tileCalls = [];
  const rowCalls = [];
  const frames = createFakeFrames();
  const query = createFakeQueryClient([
    { id: DECK_PLUGIN_ID, name: DECK_PLUGIN_NAME },
  ]);
  runtime.__d(
    (_g, _r, _i, _a, _m, exports) => {
      exports.queryClient = query.client;
    },
    10,
    [],
  );

  let fallbackCalls = 0;
  const dispose = installPluginListIconPatch({
    runtime,
    render,
    getScriptUrls: () => ["file:///app/_expo/static/js/web/index-abc.js"],
    fetchSource: async () => undefined,
    readFallbackInfo: async () => {
      fallbackCalls += 1;
      return {
        bundleName: "index-abc.js",
        moduleIds: { PluginTile: 6375, queryClient: 10 },
      };
    },
    scheduleFrame: frames.schedule,
    cancelFrame: frames.cancel,
  });

  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(fallbackCalls, 1);
  assert.equal(query.history.length, 0);

  // Lazy load afterwards must still be intercepted cleanly by channel 1.
  registerPluginTileModule(runtime, 6375, tileCalls, rowCalls);
  const exports = runtime.__r(6375);
  assert.equal(
    exports.PluginRow({
      name: DECK_PLUGIN_NAME,
      testID: `plugin-row-${DECK_PLUGIN_ID}`,
    }).props.icon,
    deckIconUri,
  );
  dispose();
});

test("pulseDeckPluginListCache restores clean name synchronously if disposed before next frame", () => {
  const frames = createFakeFrames();
  const query = createFakeQueryClient([
    { id: DECK_PLUGIN_ID, name: DECK_PLUGIN_NAME },
  ]);

  const dispose = pulseDeckPluginListCache(
    query.client,
    frames.schedule,
    frames.cancel,
  );
  assert.equal(query.current[0].name, `${DECK_PLUGIN_NAME}\u200B`);
  assert.equal(frames.pendingCount, 1);

  dispose();
  assert.equal(frames.pendingCount, 0);
  assert.equal(query.current[0].name, DECK_PLUGIN_NAME);
});
