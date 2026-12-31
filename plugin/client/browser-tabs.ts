import { mobilePageUrl } from "../shared/mobile-deck.ts";
import type { Board, Pane, Target } from "../shared/model";

export type BrowserTarget = Extract<Target, { kind: "browser" }>;

type BrowserRecord = {
  url: string;
  title: string;
};
type BrowserState = {
  browsersById: Record<string, BrowserRecord | undefined>;
  removeBrowser(browserId: string): void;
};
type WorkspaceLayout = { root: unknown; focusedPaneId?: string | null };
type WorkspaceLayoutState = {
  layoutByWorkspace: Record<string, WorkspaceLayout | undefined>;
  focusRequest?: { workspaceKey: string; tabId: string } | null;
  openTab(input: {
    workspaceKey: string;
    target: BrowserTarget;
    intent: "background";
  }): string | null;
  closeTab(workspaceKey: string, tabId: string): void;
};
type NativeStore<State> = {
  getState(): State;
  subscribe(listener: (state: State, previous: State) => void): () => void;
};

export type BrowserTabSources = {
  useBrowserStore: NativeStore<BrowserState> & {
    persist?: {
      hasHydrated(): boolean;
      onFinishHydration(listener: (state: BrowserState) => void): () => void;
    };
  };
  useWorkspaceLayoutStore: NativeStore<WorkspaceLayoutState> & {
    persist?: {
      hasHydrated(): boolean;
      onFinishHydration?(listener: () => void): () => void;
    };
  };
  collectAllPanes?(root: unknown): {
    id: string;
    tabIds: string[];
    focusedTabId: string | null;
    tabs: { tabId: string; target: unknown }[];
  }[];
  selectExplorerSidebarPaneId?(
    state: WorkspaceLayoutState,
    workspaceKey: string,
  ): string | null;
  collectAllTabs(root: unknown): { tabId: string; target: Target }[];
  buildWorkspaceTabPersistenceKey(input: {
    serverId: string;
    workspaceId: string;
  }): string | null;
};

export type BrowserTabBridge = BrowserTabSources & {
  createWorkspaceBrowser(): { browserId: string };
};

export function workspaceLayoutStore(
  bridge: Partial<BrowserTabSources> | undefined,
) {
  const store = bridge?.useWorkspaceLayoutStore;
  if (
    typeof store?.getState === "function" &&
    typeof store.subscribe === "function" &&
    typeof bridge?.buildWorkspaceTabPersistenceKey === "function"
  )
    return store;
}

export function browserTabBridge(
  bridge:
    | (Partial<BrowserTabBridge> & {
        getIsElectron?(): boolean;
        hasPanel(kind: string): boolean;
      })
    | undefined,
): BrowserTabBridge | undefined {
  if (!bridge?.getIsElectron?.() || !bridge.hasPanel("browser")) return;
  const {
    createWorkspaceBrowser,
    useBrowserStore,
    collectAllTabs,
    buildWorkspaceTabPersistenceKey,
  } = bridge;
  const useWorkspaceLayoutStore = workspaceLayoutStore(bridge);
  if (
    !createWorkspaceBrowser ||
    !collectAllTabs ||
    !buildWorkspaceTabPersistenceKey ||
    !useBrowserStore?.subscribe ||
    !useWorkspaceLayoutStore
  )
    return;

  const layout = useWorkspaceLayoutStore.getState();
  const browsers = useBrowserStore.getState();
  if (
    !layout.layoutByWorkspace ||
    !layout.openTab ||
    !layout.closeTab ||
    !browsers.browsersById ||
    !browsers.removeBrowser
  )
    return;

  return {
    createWorkspaceBrowser,
    useBrowserStore,
    useWorkspaceLayoutStore,
    collectAllTabs,
    buildWorkspaceTabPersistenceKey,
  };
}

export function workspaceBrowserTabs(
  bridge: BrowserTabSources,
  layout: WorkspaceLayout | undefined,
) {
  if (!layout) return [];
  const seen = new Set<string>();
  return bridge.collectAllTabs(layout.root).flatMap(({ tabId, target }) => {
    if (target.kind !== "browser" || seen.has(target.browserId)) return [];
    seen.add(target.browserId);
    return [{ tabId, target }];
  });
}

export function browserTitle(browser: BrowserRecord | undefined): string {
  if (!browser || browser.url === "about:blank") return "浏览器";
  return browser.title.trim() || browser.url;
}

export function browserTabPage(
  pane: Pane,
  bridge: Partial<BrowserTabSources> & { hasPanel(kind: string): boolean },
  otherDevice: boolean,
): BrowserRecord | null {
  const { target } = pane;
  if (target.kind !== "browser" && target.kind !== "web_link") return null;
  // A native browser ID only identifies a page on its originating device.
  // Never replace a blank or closed local page with a previously shared URL.
  const page =
    target.kind === "browser" && !otherDevice && bridge.hasPanel("browser")
      ? bridge.useBrowserStore?.getState().browsersById[target.browserId]
      : {
          url: target.kind === "web_link" ? target.url : pane.sharedUrl,
          title: pane.title,
        };
  const url = mobilePageUrl(page?.url ?? "");
  return url ? { url, title: page?.title.trim() || url } : null;
}

export function browserDestination(
  board: Board,
  serverId: string,
  workspaceId: string,
  preferredGroupId: string,
): string | undefined {
  const matchingTabs = new Set(
    board.panes
      .filter(
        (pane) =>
          pane.serverId === serverId && pane.workspaceId === workspaceId,
      )
      .map((pane) => pane.id),
  );
  const groups = board.groups.filter((group) =>
    group.tabIds.some((tabId) => matchingTabs.has(tabId)),
  );
  const focused = groups.find((group) => group.id === preferredGroupId);
  if (focused?.activeTabId && matchingTabs.has(focused.activeTabId))
    return focused.id;
  return (
    groups.find(
      (group) => group.activeTabId && matchingTabs.has(group.activeTabId),
    ) ??
    focused ??
    groups[0]
  )?.id;
}

// The native tab owns the browser and lets agents keep using it after Deck is closed.
const deckCreations = new Set<string>();

export function createDeckBrowserTab(
  bridge: BrowserTabBridge,
  workspaceKey: string,
  openInDeck: (target: BrowserTarget) => boolean,
): void {
  const { browserId } = bridge.createWorkspaceBrowser();
  const target: BrowserTarget = { kind: "browser", browserId };
  const layout = bridge.useWorkspaceLayoutStore.getState();
  let tabId: string | null = null;
  let opened = false;
  deckCreations.add(browserId);
  try {
    tabId = layout.openTab({ workspaceKey, target, intent: "background" });
    if (!tabId) throw new Error("无法在此 Workspace 中新建浏览器。");
    opened = openInDeck(target);
  } finally {
    deckCreations.delete(browserId);
    if (!opened) {
      if (tabId) layout.closeTab(workspaceKey, tabId);
      bridge.useBrowserStore.getState().removeBrowser(browserId);
    }
  }
}

export function observeBrowserTabs(
  bridge: BrowserTabSources,
  serverId: string,
  getWorkspaceIds: () => Iterable<string>,
  onOpen: (
    target: BrowserTarget,
    workspaceId: string,
    background: boolean,
  ) => void,
): () => void {
  return bridge.useWorkspaceLayoutStore.subscribe((state, previous) => {
    if (state.layoutByWorkspace === previous.layoutByWorkspace) return;
    for (const workspaceId of getWorkspaceIds()) {
      const workspaceKey = bridge.buildWorkspaceTabPersistenceKey({
        serverId,
        workspaceId,
      });
      if (!workspaceKey) continue;
      const before = previous.layoutByWorkspace[workspaceKey];
      const after = state.layoutByWorkspace[workspaceKey];
      if (before === after) continue;
      const existing = new Set(
        workspaceBrowserTabs(bridge, before).map(
          ({ target }) => target.browserId,
        ),
      );
      for (const { tabId, target } of workspaceBrowserTabs(bridge, after)) {
        if (
          existing.has(target.browserId) ||
          deckCreations.has(target.browserId)
        )
          continue;
        const focus = state.focusRequest;
        const revealed =
          focus !== previous.focusRequest &&
          focus?.workspaceKey === workspaceKey &&
          focus.tabId === tabId;
        onOpen(target, workspaceId, !revealed);
      }
    }
  });
}
