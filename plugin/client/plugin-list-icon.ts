import {
  extractSettingsBundlePaths,
  findPluginTileModule,
} from "../shared/bridge.ts";
import { findMetroModule } from "../shared/model.ts";
import { deckIconUri } from "./deck-icon-data.ts";

export { extractSettingsBundlePaths };

export const DECK_PLUGIN_ID = "paseo-deck";
export const DECK_PLUGIN_NAME = "Paseo Deck";
export const DECK_LISTING_ID = "minleev5/paseo-deck";

const DECK_ROW_TEST_IDS = new Set([
  `plugin-row-${DECK_PLUGIN_ID}`,
  `plugin-update-${DECK_PLUGIN_ID}`,
  `plugin-listing-${DECK_LISTING_ID}`,
]);

const ZERO_WIDTH_SPACE = /\u200B/g;
const INDEX_BUNDLE_URL = /\/_expo\/static\/js\/web\/index-[^/?#]+\.js/;

export type MetroFactory = (
  globalObject: unknown,
  requireFn: unknown,
  importDefault: unknown,
  importAll: unknown,
  moduleObject: { exports?: Record<string, unknown> } | undefined,
  exportsObject: Record<string, unknown> | undefined,
  dependencyMap: unknown,
) => void;

export type MetroDefine = (
  factory: MetroFactory,
  moduleId: number,
  dependencyMap?: unknown,
) => void;

export type MetroRuntime = {
  __r?: (id: number) => Record<string, unknown>;
  __d?: MetroDefine;
};

type PluginComponent = (props: Record<string, unknown>) => unknown;

type PluginTileModule = {
  PluginTile: PluginComponent;
  PluginRow: PluginComponent;
};

type PatchedModuleEntry = {
  originalTile: PluginComponent;
  wrappedTile: PluginComponent;
  originalRow: PluginComponent;
  wrappedRow: PluginComponent;
  dispose(): void;
};

const patchedModules = new WeakMap<object, PatchedModuleEntry>();

type RenderComponent = (
  component: PluginComponent,
  props: Record<string, unknown>,
) => unknown;

function isPluginTileModule(value: unknown): value is PluginTileModule {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.PluginTile === "function" &&
    typeof record.PluginRow === "function"
  );
}

function stripZeroWidth(value: string): string {
  return value.replace(ZERO_WIDTH_SPACE, "");
}

export function withDeckPluginIcon<
  T extends { name?: unknown; icon?: unknown; testID?: unknown },
>(props: T, iconUri = deckIconUri): T {
  if (!props || typeof props !== "object") return props;
  if (typeof props.icon === "string" && props.icon.length > 0) return props;
  if (typeof props.testID === "string") {
    return DECK_ROW_TEST_IDS.has(props.testID)
      ? { ...props, icon: iconUri }
      : props;
  }
  if (props.testID !== undefined) return props;
  const name =
    typeof props.name === "string" ? stripZeroWidth(props.name).trim() : "";
  return name === DECK_PLUGIN_NAME ? { ...props, icon: iconUri } : props;
}

export function patchPluginTileModule(
  moduleExports: unknown,
  render: RenderComponent,
  iconUri = deckIconUri,
): { patched: boolean; dispose(): void } {
  if (!isPluginTileModule(moduleExports)) {
    return { patched: false, dispose() {} };
  }
  const existing = patchedModules.get(moduleExports);
  if (existing) {
    return { patched: false, dispose: existing.dispose };
  }
  const originalTile = moduleExports.PluginTile;
  const originalRow = moduleExports.PluginRow;

  const wrappedTile = Object.assign(
    function PaseoDeckPluginTile(props: Record<string, unknown>) {
      return render(originalTile, withDeckPluginIcon(props, iconUri));
    },
    { displayName: "PaseoDeckPluginTile" },
  );

  const wrappedRow = Object.assign(
    function PaseoDeckPluginRow(props: Record<string, unknown>) {
      return render(originalRow, withDeckPluginIcon(props, iconUri));
    },
    { displayName: "PaseoDeckPluginRow" },
  );

  try {
    moduleExports.PluginTile = wrappedTile;
    moduleExports.PluginRow = wrappedRow;
  } catch {
    try {
      if (moduleExports.PluginTile === wrappedTile) {
        moduleExports.PluginTile = originalTile;
      }
      if (moduleExports.PluginRow === wrappedRow) {
        moduleExports.PluginRow = originalRow;
      }
    } catch {
      // Ignore read-only host module exports.
    }
    return { patched: false, dispose() {} };
  }

  const entry: PatchedModuleEntry = {
    originalTile,
    wrappedTile,
    originalRow,
    wrappedRow,
    dispose() {
      if (patchedModules.get(moduleExports) !== entry) return;
      patchedModules.delete(moduleExports);
      try {
        if (moduleExports.PluginTile === wrappedTile) {
          moduleExports.PluginTile = originalTile;
        }
        if (moduleExports.PluginRow === wrappedRow) {
          moduleExports.PluginRow = originalRow;
        }
      } catch {
        // Ignore read-only host module exports on cleanup.
      }
    },
  };
  patchedModules.set(moduleExports, entry);
  return { patched: true, dispose: entry.dispose };
}

type QueryLike = {
  queryKey: unknown;
  state?: { data?: unknown };
};

type QueryClientLike = {
  getQueryCache?(): { getAll?(): QueryLike[] };
  setQueryData?(
    queryKey: unknown,
    updater: (current: unknown) => unknown,
  ): unknown;
};

export function pulseDeckPluginListCache(
  queryClient: unknown,
  scheduleFrame: (callback: () => void) => number,
  cancelFrame: (id: number) => void,
): () => void {
  const client = queryClient as QueryClientLike | undefined;
  const queries = client?.getQueryCache?.().getAll?.();
  if (!Array.isArray(queries) || typeof client?.setQueryData !== "function") {
    return () => {};
  }

  const targets: { queryKey: unknown; cleanNames: Map<string, string> }[] = [];
  for (const query of queries) {
    const data = query?.state?.data;
    if (!Array.isArray(data)) continue;
    const cleanNames = new Map<string, string>();
    for (const item of data) {
      if (
        item &&
        typeof item === "object" &&
        (item as { id?: unknown }).id === DECK_PLUGIN_ID &&
        typeof (item as { name?: unknown }).name === "string"
      ) {
        const name = (item as { name: string }).name;
        cleanNames.set(DECK_PLUGIN_ID, stripZeroWidth(name));
      }
    }
    if (cleanNames.size > 0) {
      targets.push({ queryKey: query.queryKey, cleanNames });
    }
  }
  if (targets.length === 0) return () => {};

  const applyNames = (suffix: string) => {
    for (const target of targets) {
      client.setQueryData!(target.queryKey, (current) => {
        if (!Array.isArray(current)) return current;
        let changed = false;
        const next = current.map((item) => {
          if (
            item &&
            typeof item === "object" &&
            (item as { id?: unknown }).id === DECK_PLUGIN_ID &&
            typeof (item as { name?: unknown }).name === "string"
          ) {
            const cleanName = target.cleanNames.get(DECK_PLUGIN_ID);
            if (cleanName === undefined) return item;
            const nextName = `${cleanName}${suffix}`;
            if ((item as { name: string }).name === nextName) return item;
            changed = true;
            return { ...item, name: nextName };
          }
          return item;
        });
        return changed ? next : current;
      });
    }
  };

  let restored = false;
  let frameId: number | undefined;

  applyNames("\u200B");

  const restore = () => {
    if (restored) return;
    restored = true;
    applyNames("");
  };

  frameId = scheduleFrame(() => {
    frameId = undefined;
    restore();
  });

  return () => {
    if (frameId !== undefined) {
      cancelFrame(frameId);
      frameId = undefined;
    }
    restore();
  };
}

export type PluginListIconPatchOptions = {
  runtime: MetroRuntime;
  render: RenderComponent;
  getScriptUrls: () => string[];
  fetchSource: (url: string) => Promise<string | undefined>;
  readFallbackInfo?: () => Promise<
    { bundleName: string; moduleIds: Record<string, number> } | undefined
  >;
  scheduleFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
  iconUri?: string;
};

export function installPluginListIconPatch(
  options: PluginListIconPatchOptions,
): () => void {
  const {
    runtime,
    render,
    getScriptUrls,
    fetchSource,
    readFallbackInfo,
    scheduleFrame,
    cancelFrame,
    iconUri = deckIconUri,
  } = options;

  let disposed = false;
  let patchedByDefine = false;
  const cleanups: (() => void)[] = [];

  const originalDefine =
    typeof runtime.__d === "function" ? runtime.__d : undefined;
  let wrappedDefine: MetroDefine | undefined;

  if (originalDefine) {
    wrappedDefine = function PaseoDeckMetroDefine(
      factory,
      moduleId,
      dependencyMap,
    ) {
      const wrappedFactory: MetroFactory = function (
        this: unknown,
        globalObject,
        requireFn,
        importDefault,
        importAll,
        moduleObject,
        exportsObject,
        deps,
      ) {
        factory.call(
          this,
          globalObject,
          requireFn,
          importDefault,
          importAll,
          moduleObject,
          exportsObject,
          deps,
        );
        if (disposed) return;
        const result = patchPluginTileModule(
          moduleObject?.exports ?? exportsObject,
          render,
          iconUri,
        );
        if (result.patched) {
          patchedByDefine = true;
          cleanups.push(result.dispose);
        }
      };
      return originalDefine(wrappedFactory, moduleId, dependencyMap);
    };
    runtime.__d = wrappedDefine;
  }

  void (async () => {
    try {
      if (typeof runtime.__r !== "function" || disposed || patchedByDefine) {
        return;
      }
      const scripts = getScriptUrls();
      const indexUrl = scripts.find((url) => INDEX_BUNDLE_URL.test(url));
      const indexSource = indexUrl ? await fetchSource(indexUrl) : undefined;
      let pluginTileId: number | undefined;
      let queryClientId: number | undefined;

      if (indexUrl) {
        try {
          if (indexSource)
            queryClientId = findMetroModule(indexSource, "queryClient");
        } catch {
          // Cache pulse is optional when queryClient cannot be resolved.
        }
        const paths = new Set([
          ...scripts.flatMap(extractSettingsBundlePaths),
          ...extractSettingsBundlePaths(indexSource ?? ""),
        ]);
        for (const path of paths) {
          if (disposed || patchedByDefine) return;
          let settingsUrl: string;
          try {
            settingsUrl = new URL(path, indexUrl).toString();
          } catch {
            continue;
          }
          const settingsSource = await fetchSource(settingsUrl);
          if (!settingsSource) continue;
          pluginTileId = findPluginTileModule(settingsSource);
          if (pluginTileId !== undefined) break;
        }
      }

      if (pluginTileId === undefined && readFallbackInfo) {
        const info = await readFallbackInfo();
        if (
          indexUrl &&
          info?.bundleName !== indexUrl.split("/").pop()?.split(/[?#]/)[0]
        )
          return;
        if (typeof info?.moduleIds?.PluginTile === "number") {
          pluginTileId = info.moduleIds.PluginTile;
        }
        if (
          queryClientId === undefined &&
          typeof info?.moduleIds?.queryClient === "number"
        ) {
          queryClientId = info.moduleIds.queryClient;
        }
      }

      if (disposed || patchedByDefine || pluginTileId === undefined) return;

      let targetModule: Record<string, unknown> | undefined;
      try {
        targetModule = runtime.__r(pluginTileId);
      } catch {
        targetModule = undefined;
      }
      if (!targetModule) return;

      const result = patchPluginTileModule(targetModule, render, iconUri);
      if (!result.patched) return;
      cleanups.push(result.dispose);

      if (queryClientId !== undefined) {
        try {
          const queryClient = runtime.__r(queryClientId)?.queryClient;
          cleanups.push(
            pulseDeckPluginListCache(queryClient, scheduleFrame, cancelFrame),
          );
        } catch {
          // Ignore cache refresh errors; newly rendered rows still get icons.
        }
      }
    } catch {
      // Never break the plugin or host UI if the lazy bundle cannot be patched.
    }
  })();

  return () => {
    if (disposed) return;
    disposed = true;
    if (originalDefine && wrappedDefine && runtime.__d === wrappedDefine) {
      runtime.__d = originalDefine;
    }
    while (cleanups.length > 0) {
      const cleanup = cleanups.pop();
      cleanup?.();
    }
  };
}
