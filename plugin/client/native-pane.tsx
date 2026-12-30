import {
  Component,
  createElement,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { Pressable, Text, View } from "react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import { usePaseo, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import type { Pane, Target } from "../shared/model";
import { isPreviewablePath, previewRelativePath } from "../shared/file-preview";
import { canEmbedFilePreview, FilePreview } from "./file-preview";
import { agentFileTarget, onAgentFileLink } from "./agent-file-links";
import { shortcutDigit, type ShortcutEvent } from "../shared/shortcuts";
import {
  createNativeWorkspaceRef,
  type NativeBridge,
  type NativePaneInput,
  type NativeWorkspaceRef,
} from "./native-types";
import { createPaneWorkspace, scopePaneWorkspace } from "./native-workspace";
import { onNativeActionShortcut } from "./web";
import { SplitPluginContext, SplitPluginPanel } from "./plugin-pane";
import { SplitSubagentNavigation } from "./subagent-track";
import type { SubagentNavigation, SubagentTarget } from "./subagent-navigation";

type NativeKeyboardProps = {
  bridge: NativeBridge;
  enabled: boolean;
  onNewTab(): void;
  onCloseTab(): void;
  onCycleTab(direction: -1 | 1): void;
  onJumpTab(index: number): void;
  onNewAgent(): void;
  onNewTerminal(): void;
  onSplit(direction: "row" | "column"): void;
};
export const NativeKeyboard = memo(function NativeKeyboard(
  props: NativeKeyboardProps,
) {
  const {
    useActionScope,
    useActionHandler,
    useShortcutKeys,
    useKeyboardActionDispatcher,
    hasActiveWebOverlay,
  } = props.bridge;
  if (useActionScope && useActionHandler) {
    return (
      <ActionBindings
        {...props}
        useActionScope={useActionScope}
        useActionHandler={useActionHandler}
      />
    );
  }
  if (!useShortcutKeys || !useKeyboardActionDispatcher || !hasActiveWebOverlay)
    return null;
  return (
    <QueryClientProvider client={props.bridge.queryClient}>
      <LegacyKeyboardBindings
        {...props}
        useShortcutKeys={useShortcutKeys}
        useKeyboardActionDispatcher={useKeyboardActionDispatcher}
        hasActiveWebOverlay={hasActiveWebOverlay}
      />
    </QueryClientProvider>
  );
});

function ActionBindings({
  bridge,
  useActionScope,
  useActionHandler,
  enabled,
  onNewTab,
  onCloseTab,
  onCycleTab,
  onJumpTab,
  onNewAgent,
  onNewTerminal,
  onSplit,
}: NativeKeyboardProps &
  Required<Pick<NativeBridge, "useActionScope" | "useActionHandler">>) {
  const scope = useActionScope("paseo-deck/board", { active: enabled });
  const prefix = bridge.workspaceActionPrefix ?? "paseo/workspace.";
  const handlers: Record<
    string,
    (index?: number) => void | { handled: false }
  > = {
    [`${prefix}tab.menu.open`]: onNewTab,
    [`${prefix}tab.close-current`]: onCloseTab,
    [`${prefix}tab.next`]: () => onCycleTab(1),
    [`${prefix}tab.previous`]: () => onCycleTab(-1),
    [`${prefix}tab.navigate.index`]: (index) => {
      if (index === undefined) return { handled: false };
      onJumpTab(index - 1);
    },
    [`${prefix}tab.target.agent`]: onNewAgent,
    [`${prefix}terminal.new`]: onNewTerminal,
    [`${prefix}pane.split.right`]: () => onSplit("row"),
    [`${prefix}pane.split.down`]: () => onSplit("column"),
  };
  useActionHandler(
    Object.keys(handlers),
    ({ actionId, index }) => handlers[actionId](index),
    { scope },
  );
  return null;
}

function LegacyKeyboardBindings({
  useShortcutKeys,
  useKeyboardActionDispatcher,
  hasActiveWebOverlay,
  enabled,
  onNewTab,
  onCloseTab,
  onCycleTab,
  onJumpTab,
  onNewAgent,
  onNewTerminal,
  onSplit,
}: NativeKeyboardProps &
  Required<
    Pick<
      NativeBridge,
      "useShortcutKeys" | "useKeyboardActionDispatcher" | "hasActiveWebOverlay"
    >
  >) {
  const keys = useShortcutKeys("focus-message-input");
  const interruptKeys = useShortcutKeys("agent-interrupt");
  const newTabKeys = useShortcutKeys("workspace-tab-new");
  const closeTabKeys = useShortcutKeys("workspace-tab-close-current");
  const nextTabKeys = useShortcutKeys("workspace-tab-next");
  const previousTabKeys = useShortcutKeys("workspace-tab-prev");
  const jumpTabKeys = useShortcutKeys("workspace-tab-jump-index");
  const newAgentKeys = useShortcutKeys("workspace-tab-target-agent");
  const newTerminalKeys = useShortcutKeys("workspace-terminal-new");
  const splitRightKeys = useShortcutKeys("workspace-pane-split-right");
  const splitDownKeys = useShortcutKeys("workspace-pane-split-down");
  const dispatcher = useKeyboardActionDispatcher();
  useEffect(() => {
    if (!enabled) return;
    const cycle = (direction: -1 | 1) => () => {
      onCycleTab(direction);
      return true;
    };
    const run = (action: () => void) => () => {
      action();
      return true;
    };
    const bindings: [string[][] | null, (event: ShortcutEvent) => boolean][] = [
      [
        keys,
        () =>
          dispatcher.dispatch({
            id: "message-input.focus",
            scope: "message-input",
          }),
      ],
      [
        interruptKeys,
        () =>
          dispatcher.dispatch({
            id: "agent.interrupt",
            scope: "message-input",
          }),
      ],
      [
        newTabKeys,
        () => {
          onNewTab();
          return true;
        },
      ],
      [
        closeTabKeys,
        () => {
          onCloseTab();
          return true;
        },
      ],
      [nextTabKeys, cycle(1)],
      [previousTabKeys, cycle(-1)],
      [[["ctrl", "tab"]], cycle(1)],
      [[["ctrl", "shift", "tab"]], cycle(-1)],
      [
        jumpTabKeys,
        (event) => {
          const digit = shortcutDigit(event);
          if (digit === null) return false;
          onJumpTab(digit - 1);
          return true;
        },
      ],
      [newAgentKeys, run(onNewAgent)],
      [newTerminalKeys, run(onNewTerminal)],
      [splitRightKeys, run(() => onSplit("row"))],
      [splitDownKeys, run(() => onSplit("column"))],
    ];
    const cleanups = bindings.flatMap(([chord, dispatch]) =>
      chord?.length
        ? [onNativeActionShortcut(chord, hasActiveWebOverlay, dispatch)]
        : [],
    );
    return () => cleanups.forEach((cleanup) => cleanup());
  }, [
    hasActiveWebOverlay,
    enabled,
    keys,
    interruptKeys,
    newTabKeys,
    closeTabKeys,
    nextTabKeys,
    previousTabKeys,
    jumpTabKeys,
    newAgentKeys,
    newTerminalKeys,
    splitRightKeys,
    splitDownKeys,
    dispatcher,
    onNewTab,
    onCloseTab,
    onCycleTab,
    onJumpTab,
    onNewAgent,
    onNewTerminal,
    onSplit,
  ]);
  return null;
}

class PaneErrorBoundary extends Component<
  { children: ReactNode; color: string; onClose(): void },
  { error: string | null }
> {
  state = { error: null as string | null };
  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }
  componentDidCatch(error: Error) {
    console.error("[Paseo Deck native pane]", error.stack ?? error.message);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <View style={{ flex: 1, padding: 20, gap: 12 }}>
        <Text style={{ color: this.props.color }}>
          原生面板加载失败：{this.state.error}
        </Text>
        <Pressable onPress={this.props.onClose}>
          <Text style={{ color: this.props.color }}>移除此面板</Text>
        </Pressable>
      </View>
    );
  }
}
type NativePaneProps = {
  frame?: RefObject<View | null>;
  tabId: string;
  bridge: NativeBridge;
  pane: Pane;
  focused: boolean;
  visible: boolean;
  theme: PluginScreenProps["theme"];
  compact?: boolean;
  onFocus(): void;
  onOpen(target: Target, workspaceId?: string): void;
  onOpenSubagent(target: SubagentTarget, workspaceId?: string): void;
  onOpenSide(target: Target): void;
  onRetarget(target: Target): void;
  onState(state: Pane["state"]): void;
  onClose(): void;
  onImport(): void;
};
export const NativePane = memo(function NativePane(props: NativePaneProps) {
  return (
    <QueryClientProvider client={props.bridge.queryClient}>
      <PaneErrorBoundary
        key={`${props.pane.id}:${props.pane.target.kind}`}
        color={props.theme.colors.foreground}
        onClose={props.onClose}
      >
        {props.pane.target.kind === "file" && props.pane.target.preview ? (
          <FilePreview
            bridge={props.bridge}
            serverId={props.pane.serverId}
            workspaceId={props.pane.workspaceId}
            path={props.pane.target.path}
            visible={props.visible}
            theme={props.theme}
          >
            {(browserId) => (
              <NativePaneContent
                {...props}
                pane={{ ...props.pane, target: { kind: "browser", browserId } }}
              />
            )}
          </FilePreview>
        ) : (
          <NativePaneContent {...props} />
        )}
      </PaneErrorBoundary>
    </QueryClientProvider>
  );
});
function NativePaneContent({
  frame,
  tabId,
  bridge,
  pane,
  focused,
  visible,
  theme,
  compact = false,
  onFocus,
  onOpen,
  onOpenSubagent,
  onOpenSide,
  onRetarget,
  onClose,
  onState,
  onImport,
}: NativePaneProps) {
  const paseo = usePaseo();
  const toast = useToast();
  const client = bridge.useHostRuntimeClient(pane.serverId);
  const workspaceRoot =
    bridge.useWorkspaceDirectory(pane.serverId, pane.workspaceId) ?? undefined;
  const workspace = useMemo<NativeWorkspaceRef>(
    () => createNativeWorkspaceRef(pane.serverId, pane.workspaceId),
    [pane.serverId, pane.workspaceId],
  );
  const workspaceModel = useMemo(
    () => createPaneWorkspace(bridge, workspace),
    [bridge, workspace],
  );
  useEffect(
    () => () => {
      workspaceModel?.dispose?.();
    },
    [workspaceModel],
  );
  const workspaceKey = `paseo-deck:${pane.serverId}:${pane.workspaceId}:${tabId}`;
  const routeFocused = bridge.useIsFocused();
  const active = routeFocused && visible;
  const activeRef = useRef(active);
  useLayoutEffect(() => {
    activeRef.current = active;
    return () => {
      activeRef.current = false;
    };
  }, [active]);
  const subagentNavigation = useMemo<SubagentNavigation>(
    () => ({
      serverId: pane.serverId,
      openAgent(agentId) {
        void (async () => {
          const session =
            bridge.useSessionStore.getState().sessions[pane.serverId];
          const cached =
            session?.agents.get(agentId) ?? session?.agentDetails.get(agentId);
          let workspaceId = cached?.workspaceId;
          if (!workspaceId) {
            const agent = paseo.agents.ref(agentId);
            if (!agent.current()?.workspaceId) await agent.refresh();
            workspaceId = agent.current()?.workspaceId;
          }
          if (!workspaceId) throw new Error("子 Agent 的 workspace 不可用。");
          if (activeRef.current)
            onOpenSubagent({ kind: "agent", agentId }, workspaceId);
        })().catch((error) => {
          if (activeRef.current)
            toast.error(error instanceof Error ? error.message : String(error));
        });
      },
      openProviderSubagent(parentAgentId, subagentId) {
        if (activeRef.current)
          onOpenSubagent({
            kind: "provider_subagent",
            parentAgentId,
            subagentId,
          });
      },
    }),
    [bridge, pane.serverId, paseo, toast, onOpenSubagent],
  );
  const timelineSync = bridge.useSessionStore(
    (state) => state.sessions[pane.serverId]?.viewedTimelineSync ?? null,
  );
  const agentId = pane.target.kind === "agent" ? pane.target.agentId : null;
  useEffect(() => {
    if (active && agentId)
      void bridge
        .getHostRuntimeStore()
        .prepareAgentTimeline(pane.serverId, agentId)
        .catch((error) => console.error("[Paseo Deck timeline]", error));
  }, [bridge, pane.serverId, agentId, active]);
  useLayoutEffect(() => {
    timelineSync?.replaceVisibleAgentIds(
      workspaceKey,
      active && agentId ? [agentId] : [],
    );
    return () => timelineSync?.replaceVisibleAgentIds(workspaceKey, []);
  }, [timelineSync, workspaceKey, agentId, active]);
  const tabIds = useMemo(() => [tabId], [tabId]);
  // Paseo opens conversation file links with two different shapes:
  // the pane context calls `(request: { location, disposition })` while
  // AssistantFileLinkResolverProvider calls `(target, disposition)` where the
  // target also carries a `raw` field. Extract only the fields a Deck file tab
  // needs and route `side` opens through the side split.
  const openFile = useCallback(
    (
      location: { path: string; lineStart?: number; lineEnd?: number },
      disposition?: string,
    ) => {
      if (!location?.path) return;
      const previewPath =
        pane.target.kind === "agent" &&
        !location.lineStart &&
        !location.lineEnd &&
        bridge.getIsElectron?.() &&
        bridge.hasPanel("browser") &&
        isPreviewablePath(location.path) &&
        previewRelativePath(location.path, workspaceRoot);
      const target: Target = previewPath
        ? {
            kind: "file",
            path: previewPath,
            preview: true,
          }
        : {
            kind: "file",
            path: location.path,
            ...(location.lineStart ? { lineStart: location.lineStart } : {}),
            ...(location.lineEnd ? { lineEnd: location.lineEnd } : {}),
          };
      if (disposition === "side") onOpenSide(target);
      else onOpen(target);
    },
    [bridge, pane.target.kind, workspaceRoot, onOpen, onOpenSide],
  );
  useEffect(() => {
    if (!active || !agentId || !frame || !canEmbedFilePreview(bridge)) return;
    return onAgentFileLink(
      frame.current,
      (href) =>
        agentFileTarget(
          href,
          pane.serverId,
          workspaceRoot,
          paseo.agents.ref(agentId).current()?.cwd,
        ),
      (target) => openFile(target),
    );
  }, [
    active,
    agentId,
    bridge,
    frame,
    pane.serverId,
    workspaceRoot,
    paseo,
    openFile,
  ]);
  const input = useMemo<NativePaneInput>(
    () => ({
      tab: {
        tabId,
        key: tabId,
        kind: pane.target.kind,
        target: pane.target,
        state: pane.state,
      },
      workspace,
      normalizedServerId: pane.serverId,
      normalizedWorkspaceId: pane.workspaceId,
      host: "main",
      panelRevision: 0,
      onOpenTab: onOpen,
      // Keep the native preview source out of onOpen's workspace ID argument.
      onOpenPreferredTarget: (target) => onOpen(target),
      onOpenTargetToSide: onOpenSide,
      onCloseCurrentTab: onClose,
      onRetargetCurrentTab: onRetarget,
      onSetCurrentTabState: onState,
      onOpenWorkspaceFile: (request) =>
        openFile(request.location, request.disposition),
      onOpenImportSheet: onImport,
    }),
    [
      pane,
      tabId,
      workspace,
      onOpen,
      onOpenSide,
      onClose,
      onRetarget,
      onState,
      onImport,
      openFile,
    ],
  );
  const buildContent = bridge.buildWorkspacePaneContentModel;
  const model = useMemo(
    () =>
      workspaceModel && !buildContent
        ? scopePaneWorkspace(workspaceModel, input)
        : workspaceModel,
    [workspaceModel, buildContent, input],
  );
  const content = useMemo(() => {
    if (!buildContent) return undefined;
    const native = buildContent(input);
    return input.tab.kind === "plugin"
      ? { ...(native as Record<string, unknown>), Component: SplitPluginPanel }
      : native;
  }, [buildContent, input]);
  const sheetHost = useMemo(
    () => ({
      workspaceKey,
      serverId: pane.serverId,
      workspaceId: pane.workspaceId,
      isWorkspaceFocused: active,
      buildContent:
        buildContent &&
        ((tab: NativePaneInput["tab"], closeCurrentTab: () => void) =>
          buildContent({
            ...input,
            tab,
            host: "sheet",
            onCloseCurrentTab: closeCurrentTab,
          })),
    }),
    [
      workspaceKey,
      pane.serverId,
      pane.workspaceId,
      active,
      buildContent,
      input,
    ],
  );
  const pluginContext = useMemo(
    () => ({
      bridge,
      pane,
      theme,
      compact,
      open: (target: Target, workspaceId: string) =>
        onOpen(target, workspaceId),
    }),
    [bridge, pane, theme, compact, onOpen],
  );
  const focus = {
    isWorkspaceFocused: active,
    isPaneFocused: focused && active,
    onFocusPane: onFocus,
  };
  let child: ReactNode;
  if (buildContent) {
    child = createElement(bridge.WorkspacePaneContent, { ...focus, content });
  } else if (pane.target.kind === "plugin") {
    // The new host selects a registered component internally. Supply its
    // contexts locally so plugin navigation can still stay inside Deck.
    if (
      !bridge.PaneProvider ||
      !bridge.PaneFocusProvider ||
      !bridge.usePaneTabState
    )
      throw new Error("原生插件面板上下文不可用。");
    child = (
      <bridge.PaneProvider
        value={{
          workspace,
          tabId,
          paneId: tabId,
          host: input.host,
          commands: {
            openTab: onOpen,
            openPreferredTarget: input.onOpenPreferredTarget,
            openTargetToSide: onOpenSide,
            closeCurrentTab: onClose,
            retargetCurrentTab: onRetarget,
            setCurrentTabState: onState,
            openFileInWorkspace: input.onOpenWorkspaceFile,
            openImportSheet: onImport,
          },
        }}
        target={input.tab.target}
        state={input.tab.state}
        panelRevision={input.panelRevision}
      >
        <bridge.PaneFocusProvider
          value={{
            ...focus,
            isInteractive: focused && active,
            focusPane: onFocus,
          }}
        >
          <SplitPluginPanel />
        </bridge.PaneFocusProvider>
      </bridge.PaneProvider>
    );
  } else {
    child = createElement(bridge.WorkspacePaneContent, {
      ...focus,
      tab: input.tab,
      paneId: tabId,
      // 0.23 enables "open to side" only for the explorer host.
      host: input.tab.kind === "files" ? "explorer" : "main",
      panelRevision: input.panelRevision,
      onCloseCurrentTab: onClose,
    });
  }
  if (pane.target.kind === "plugin")
    child = createElement(
      SplitPluginContext.Provider,
      { value: pluginContext },
      child,
    );
  child = createElement(
    SplitSubagentNavigation.Provider,
    { value: active ? subagentNavigation : null },
    child,
  );
  child = createElement(
    bridge.AssistantFileLinkResolverProvider,
    {
      client,
      serverId: pane.serverId,
      workspace,
      workspaceId: pane.workspaceId,
      workspaceRoot,
      toast,
      onOpenWorkspaceFile: openFile,
      onOpenBrowserUrl:
        bridge.getIsElectron?.() && bridge.openUrlInWorkspaceBrowser
          ? (url) =>
              bridge.openUrlInWorkspaceBrowser?.({
                serverId: pane.serverId,
                workspaceId: pane.workspaceId,
                url,
              })
          : undefined,
    },
    child,
  );
  if (bridge.SheetPaneHostProvider)
    child = createElement(
      bridge.SheetPaneHostProvider,
      { value: sheetHost },
      child,
    );
  if (bridge.DiffDocumentWorkspaceCacheProvider)
    child = createElement(bridge.DiffDocumentWorkspaceCacheProvider, {}, child);
  if (bridge.WorkspaceFocusProvider)
    child = createElement(
      bridge.WorkspaceFocusProvider,
      { workspaceKey },
      child,
    );
  child = createElement(
    bridge.WorkspaceComposerEditingSessionsProvider,
    { workspaceKey, tabIds },
    child,
  );
  // A closed split must release its retained editor sessions. Keep that cache
  // inside this stable pane instead of retaining it in Paseo's global map.
  child = createElement(bridge.ComposerEditingSessionsProvider, {}, child);
  if (
    model &&
    bridge.WorkspaceProvider &&
    bridge.WorkspaceScreenModelProvider
  ) {
    child = createElement(
      bridge.WorkspaceScreenModelProvider,
      { model },
      child,
    );
    child = createElement(bridge.WorkspaceProvider, { workspace }, child);
  }
  return createElement(bridge.RetainedPanelActivity, { active }, child);
}
