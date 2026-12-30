import type { PluginClientContext } from "@getpaseo/plugin/client";
import { z } from "zod";
import type { NativeBridge } from "./native-types";
import {
  nativePanel,
  safeWorkspaceTab,
  supplementWorkspaceTab,
} from "./workspace-target.ts";
import { workspaceLayoutStore } from "./browser-tabs.ts";

const id = z.string().refine((value) => !!value.trim());
const tabSchema = z.object({
  id,
  paneId: id.nullable(),
  panelId: id,
  params: z.unknown().optional(),
  title: z.string().optional(),
});
const snapshotSchema = z.object({
  panes: z.array(
    z.object({
      id,
      kind: id,
      tabIds: z.array(id),
      activeTabId: id.nullable().optional(),
    }),
  ),
  tabs: z.array(tabSchema),
  focusedTabId: id.nullable(),
});

export type RawTab = z.infer<typeof tabSchema> & {
  registeredContext?: "workspace" | "agent";
};
type MainTabs =
  | {
      status: "ready";
      tabs: RawTab[];
      synthesizedEmpty?: boolean;
      focusedTabId: string | null;
    }
  | { status: "pending" | "invalid" };
export type WorkspaceSnapshot =
  | MainTabs
  | { status: "unsupported" | "offline" };

// Paseo includes sheets and even closed explorer panes in the flat tabs array.
// Only the ordered tab IDs of a confirmed main pane authorize a Deck update.
export function readMainTabs(snapshot: unknown, ready: boolean): MainTabs {
  if (!ready || snapshot == null) return { status: "pending" };
  const result = snapshotSchema.safeParse(snapshot);
  if (!result.success) return { status: "invalid" };
  const { panes, tabs, focusedTabId } = result.data;
  if (!panes.some((pane) => pane.kind === "main")) return { status: "pending" };
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  const paneIds = new Set(panes.map((pane) => pane.id));
  if (paneIds.size !== panes.length || byId.size !== tabs.length)
    return { status: "invalid" };
  const seen = new Set<string>();
  const ordered: RawTab[] = [];
  for (const pane of panes) {
    if (pane.activeTabId && !pane.tabIds.includes(pane.activeTabId))
      return { status: "invalid" };
    for (const tabId of pane.tabIds) {
      const tab = byId.get(tabId);
      if (!tab || tab.paneId !== pane.id || seen.has(tabId))
        return { status: "invalid" };
      seen.add(tabId);
      if (pane.kind === "main") ordered.push(tab);
    }
  }
  if (
    tabs.some(
      (tab) => tab.paneId && paneIds.has(tab.paneId) && !seen.has(tab.id),
    )
  )
    return { status: "invalid" };
  return {
    status: "ready",
    tabs: ordered,
    focusedTabId: ordered.some((tab) => tab.id === focusedTabId)
      ? focusedTabId
      : null,
  };
}

type Subscribe = (listener: () => void) => () => void;
export interface WorkspaceLayoutSource {
  get(): Promise<WorkspaceSnapshot>;
  subscribe: Subscribe;
}

// The pinned SDK lacks these read-only parts of the 0.23 client context.
type Layout = { workspaceId: string; get(): unknown; subscribe: Subscribe };
type Runtime = PluginClientContext & {
  workspaceLayout?(workspaceId: string): Layout;
  lifetimeSignal?: { readonly aborted: boolean };
  hosts?: {
    getSnapshot(): readonly { serverId: string; status: string }[];
    subscribe: Subscribe;
  };
};
const noop = () => {};

function nativeLayout(
  bridge: NativeBridge | undefined,
  serverId: string,
  workspaceId: string,
) {
  const store = workspaceLayoutStore(bridge);
  const persist = store?.persist;
  const panesFor = bridge?.collectAllPanes;
  const explorerFor = bridge?.selectExplorerSidebarPaneId;
  if (
    !store ||
    typeof persist?.hasHydrated !== "function" ||
    !panesFor ||
    !explorerFor
  )
    return;
  const key = bridge?.buildWorkspaceTabPersistenceKey?.({
    serverId,
    workspaceId,
  });
  if (!key) return;
  const current = () => {
    try {
      return store.getState().layoutByWorkspace[key];
    } catch {
      return undefined;
    }
  };
  return {
    workspaceId,
    current,
    get() {
      if (!persist.hasHydrated()) return null;
      const state = store.getState();
      const layout = state.layoutByWorkspace[key];
      if (!layout) return null;
      const explorer = explorerFor(state, key);
      if (explorer === undefined)
        throw new Error("Missing pane classification");
      const panes = panesFor(layout.root);
      return {
        panes: panes.map((p) => ({
          id: p.id,
          kind: p.id === explorer ? "explorer" : "main",
          tabIds: p.tabIds,
          activeTabId: p.focusedTabId,
        })),
        tabs: panes.flatMap((p) =>
          p.tabs.map((t) => ({
            id: t.tabId,
            paneId: p.id,
            ...nativePanel(t.target),
          })),
        ),
        focusedTabId:
          panes.find((p) => p.id === layout.focusedPaneId)?.focusedTabId ??
          null,
      };
    },
    subscribe(listener: () => void) {
      const stop = store.subscribe((state, previous) => {
        if (state.layoutByWorkspace[key] !== previous.layoutByWorkspace[key])
          listener();
      });
      if (typeof stop !== "function")
        throw new Error("Invalid native subscription");
      let done: (() => void) | undefined;
      try {
        done = persist.onFinishHydration?.(listener);
      } catch (error) {
        stop();
        throw error;
      }
      return () => {
        stop();
        done?.();
      };
    },
  };
}

export function openSource(
  client: PluginClientContext,
  hostId: string,
  workspaceId: string,
  bridge?: NativeBridge,
): WorkspaceLayoutSource {
  const runtime: Runtime = client;
  const { paseo, hosts } = runtime;
  let layout: Layout | undefined;
  try {
    layout = runtime.workspaceLayout?.(workspaceId);
  } catch {
    // A throwing or half-implemented host API is not a usable live feed.
  }
  let native: ReturnType<typeof nativeLayout>;
  try {
    native = nativeLayout(bridge, hostId, workspaceId);
  } catch {
    // An optional store must not block the public API.
  }
  if (!layout?.get || !layout.subscribe) layout = native;
  if (
    !layout ||
    typeof layout.get !== "function" ||
    typeof layout.subscribe !== "function" ||
    typeof hosts?.getSnapshot !== "function" ||
    typeof paseo?.workspaces?.ref !== "function"
  ) {
    return {
      async get() {
        return { status: "unsupported" };
      },
      subscribe: () => noop,
    };
  }
  const source = layout;
  const supplemental = source !== native ? native : undefined;
  function unavailable(): WorkspaceSnapshot | null {
    if (
      runtime.lifetimeSignal?.aborted ||
      runtime.paseo !== paseo ||
      runtime.hosts !== hosts ||
      source.workspaceId !== workspaceId
    )
      return { status: "invalid" };
    const host = hosts?.getSnapshot().find((item) => item.serverId === hostId);
    return host?.status === "online" ? null : { status: "offline" };
  }
  let subscribers = 0;
  let session = 0;
  let confirmedSession = -1;
  let failed = false;
  function subscribe(listener: () => void) {
    let active = true;
    let lastLayout: unknown;
    const notify = () => {
      if (!active) return;
      lastLayout = supplemental?.current();
      return listener();
    };
    const connectionChanged = () => {
      if (!active) return;
      session++;
      return listener();
    };
    const stops: (() => void)[] = [];
    subscribers++;
    try {
      for (const port of [source, hosts]) {
        if (!port?.subscribe) continue;
        const stop = port.subscribe(
          port === hosts ? connectionChanged : notify,
        );
        if (typeof stop !== "function")
          throw new Error("Layout subscription cannot be released");
        stops.push(stop);
      }
    } catch {
      failed = true;
    }
    if (supplemental && !failed) {
      try {
        stops.push(
          supplemental.subscribe(() => {
            // The public notification normally arrives first. Diff focus and
            // draft changes may only be observable through the native store.
            if (supplemental.current() !== lastLayout) notify();
          }),
        );
      } catch {
        // Public subscriptions remain authoritative.
      }
    }
    function release() {
      if (!active) return;
      active = false;
      subscribers--;
      if (!subscribers) session++;
      for (const stop of stops) stop();
    }
    if (failed) release();
    return release;
  }
  return {
    subscribe,
    async get() {
      // Preview-only callers must also prove subscription support before joining.
      const release = subscribers ? noop : subscribe(noop);
      try {
        if (failed) return { status: "unsupported" };
        const before = unavailable();
        if (before) return before;
        const handle = paseo.workspaces.ref(workspaceId);
        if (handle.id !== workspaceId) return { status: "invalid" };
        const started = session;
        const [confirmed, directory] = await Promise.all([
          handle.refresh(),
          confirmedSession === started ? undefined : paseo.hosts?.list?.(),
        ]);
        const after = unavailable();
        if (after) return after;
        if (
          started !== session ||
          (directory && directory.self.serverId !== hostId)
        )
          return { status: "invalid" };
        if (directory) confirmedSession = started;
        if (!confirmed || confirmed.archivingAt) return { status: "pending" };
        if (
          handle.id !== workspaceId ||
          confirmed.id !== workspaceId ||
          ("hostId" in confirmed && confirmed.hostId !== hostId)
        )
          return { status: "invalid" };
        if (
          confirmedSession !== started &&
          !("hostId" in confirmed) &&
          hosts.getSnapshot().filter((host) => host.status === "online")
            .length !== 1
        )
          return { status: "unsupported" };
        const snapshot = source.get();
        const result = unavailable() ?? readMainTabs(snapshot, true);
        if (result.status !== "ready") return result;
        let verified = source === native;
        const extras = new Map<string, RawTab>();
        if (supplemental) {
          try {
            const local = readMainTabs(supplemental.get(), true);
            if (local.status === "ready") verified = true;
            if (local.status === "ready")
              for (const tab of local.tabs) extras.set(tab.id, tab);
          } catch {
            // Public panels are still usable when optional recovery fails.
          }
        }
        return {
          ...result,
          ...(!verified &&
          result.tabs.length > 0 &&
          result.tabs.every((t) => t.panelId === "paseo/new_tab")
            ? { synthesizedEmpty: true }
            : {}),
          tabs: result.tabs.map((tab) =>
            safeWorkspaceTab(
              supplementWorkspaceTab(tab, extras.get(tab.id)),
              hostId,
              bridge,
            ),
          ),
        };
      } catch {
        return { status: "invalid" };
      } finally {
        release();
      }
    },
  };
}
