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
} from "react";
import { Pressable, Text, View } from "react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import { usePaseo, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import type { Pane, Target } from "../shared/model";
import { shortcutDigit, type ShortcutEvent } from "../shared/shortcuts";
import {
  createNativeWorkspaceRef,
  type NativeBridge,
  type NativePaneInput,
  type NativeWorkspaceRef,
} from "./native-types";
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
  const handlers: Record<
    string,
    (index?: number) => void | { handled: false }
  > = {
    "paseo/workspace.tab.menu.open": onNewTab,
    "paseo/workspace.tab.close-current": onCloseTab,
    "paseo/workspace.tab.next": () => onCycleTab(1),
    "paseo/workspace.tab.previous": () => onCycleTab(-1),
    "paseo/workspace.tab.navigate.index": (index) => {
      if (index === undefined) return { handled: false };
      onJumpTab(index - 1);
    },
    "paseo/workspace.tab.target.agent": onNewAgent,
    "paseo/workspace.terminal.new": onNewTerminal,
    "paseo/workspace.pane.split.right": () => onSplit("row"),
    "paseo/workspace.pane.split.down": () => onSplit("column"),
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
        <NativePaneContent {...props} />
      </PaneErrorBoundary>
    </QueryClientProvider>
  );
});
function NativePaneContent({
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
  // Paseo 0.22's sheet bridge reads the workspace and screen-model contexts
  // while rendering SubagentsTrack. Deck owns a retained pane instead of a
  // full WorkspaceScreen, so create the same lightweight model context here
  // when the host exposes the factories. Older builds simply skip this layer.
  const workspaceModel = useMemo(() => {
    if (
      !bridge.WorkspaceProvider ||
      !bridge.WorkspaceScreenModelProvider ||
      !bridge.createWorkspaceScreenModel ||
      !bridge.createWorkspaceHostPort
    )
      return null;
    const hostPort = bridge.createWorkspaceHostPort({
      onUserAction: () => {},
    });
    return bridge.createWorkspaceScreenModel(workspace, hostPort);
  }, [bridge, workspace]);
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
  const openFile = useCallback(
    (location: { path: string; lineStart?: number; lineEnd?: number }) =>
      onOpen({ kind: "file", ...location }),
    [onOpen],
  );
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
      onOpenPreferredTarget: onOpen,
      onOpenTargetToSide: onOpenSide,
      onCloseCurrentTab: onClose,
      onRetargetCurrentTab: onRetarget,
      onSetCurrentTabState: onState,
      onOpenWorkspaceFile: (request) => openFile(request.location),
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
  const content = useMemo(() => {
    const native = bridge.buildWorkspacePaneContentModel(input);
    return pane.target.kind === "plugin"
      ? { ...(native as Record<string, unknown>), Component: SplitPluginPanel }
      : native;
  }, [bridge, input]);
  const sheetHost = useMemo(
    () => ({
      workspaceKey,
      serverId: pane.serverId,
      workspaceId: pane.workspaceId,
      isWorkspaceFocused: active,
      buildContent: (
        tab: NativePaneInput["tab"],
        closeCurrentTab: () => void,
      ) =>
        bridge.buildWorkspacePaneContentModel({
          ...input,
          tab,
          host: "sheet",
          onCloseCurrentTab: closeCurrentTab,
        }),
    }),
    [workspaceKey, pane.serverId, pane.workspaceId, active, bridge, input],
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
  let child: ReactNode = createElement(bridge.WorkspacePaneContent, {
    content,
    isWorkspaceFocused: active,
    isPaneFocused: focused && active,
    onFocusPane: onFocus,
  });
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
    workspaceModel &&
    bridge.WorkspaceProvider &&
    bridge.WorkspaceScreenModelProvider
  ) {
    child = createElement(
      bridge.WorkspaceScreenModelProvider,
      { model: workspaceModel },
      child,
    );
    child = createElement(bridge.WorkspaceProvider, { workspace }, child);
  }
  return createElement(bridge.RetainedPanelActivity, { active }, child);
}
