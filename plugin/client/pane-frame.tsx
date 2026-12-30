import { workspaceStrip } from "../shared/workspace-strip";
import { BindingLabel, VirtualTab } from "./workspace-strip";
import type { Board } from "../shared/model";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import type { Pane, RelatedTabs, TabGroup, Target } from "../shared/model";
import type { DeckPreferences } from "../shared/settings";
import {
  createNativeWorkspaceRef,
  type NativeBridge,
  type NativeStatusBucket,
  type NativeTabPresentation,
} from "./native-types";
import type { Directory } from "./directory";
import { IconButton, targetIcons } from "./compact-ui";
import { WorkspaceIcon } from "./workspace-icon";
import { NativePane } from "./native-pane";
import { tabIsOnAnotherDevice } from "./board-state";
import { MobileBrowser } from "./mobile/panels";
import type { SubagentTarget } from "./subagent-navigation";
import { WorkspaceActions } from "./workspace-actions";
import { TabContextMenu, TabMenuTrigger } from "./tab-context-menu";
import type { PaneMenuAction } from "./resource-picker";
import {
  describeControl,
  revealControl,
  keyboardFocusVisible,
  onTabKeys,
  onTabScroll,
  onComposerFocus,
} from "./web";

export type Rect = { left: number; top: number; width: number; height: number };
export const TabStrip = memo(function TabStrip({
  board,
  openWorkspace,
  hideVirtual,
  openBound,
  mountKey,
  group,
  instanceId,
  panes,
  agents,
  directory,
  host,
  wide,
  width,
  menuActions,
  onFocus,
  beforeAction,
  onOpen,
  bridge,
  theme,
  compact,
  active,
  maximized,
  onSelect,
  onRunningChange,
  onClose,
  onRemoveOnly,
  onCloseTerminal,
  onArchive,
  onArchiveWorkspace,
  onCloseGroup,
  onCloseRelated,
  onResourceChanged,
  onAdd,
  onMenu,
  onMaximize,
  onOpenSettings,
  onAnchor,
  deckSettings,
}: {
  board: Board;
  openWorkspace(): void;
  hideVirtual(id: string): void;
  openBound(target: Target): void;
  mountKey(id: string): string;
  group: TabGroup;
  instanceId: string;
  panes: Pane[];
  agents: Directory["agents"];
  directory?: Directory;
  host: PluginScreenProps["host"];
  wide: boolean;
  width: number;
  menuActions: PaneMenuAction[];
  onFocus(tabId: string): void;
  beforeAction(tabId: string): Promise<void>;
  onOpen(tabId: string, target: Target, workspaceId?: string): void;
  bridge: NativeBridge;
  theme: PluginScreenProps["theme"];
  compact: boolean;
  active: boolean;
  maximized: boolean;
  deckSettings: DeckPreferences;
  onSelect(id: string): void;
  onRunningChange(id: string, running: boolean): void;
  onClose(id: string): void;
  onRemoveOnly(id: string): void;
  onCloseTerminal(terminalId: string): Promise<void>;
  onArchive(agentId: string): Promise<void>;
  onArchiveWorkspace(tabId: string): Promise<void>;
  onCloseGroup?(groupId: string): void;
  onCloseRelated(id: string, scope: RelatedTabs): void;
  onResourceChanged(): Promise<unknown>;
  onAdd(groupId: string, anchor: View | null): void;
  onMenu(groupId: string, anchor: View | null): void;
  onMaximize(groupId: string): void;
  onOpenSettings?(): void;
  onAnchor(groupId: string, anchor: View | null): void;
}) {
  const tabs = useRef<ScrollView>(null),
    plus = useRef<View>(null),
    menu = useRef<View>(null);
  useEffect(() => {
    onAnchor(group.id, plus.current);
    return () => onAnchor(group.id, null);
  }, [group.id, onAnchor]);
  useEffect(
    () => (active ? onTabKeys(group.id, group.tabIds, onSelect) : undefined),
    [active, group.id, group.tabIds, onSelect],
  );
  useEffect(
    () =>
      onTabScroll(
        tabs.current,
        group.id,
        theme.colors.foregroundMuted,
        theme.colors.surface1,
        theme.colors.foreground,
      ),
    [
      group.id,
      theme.colors.foregroundMuted,
      theme.colors.surface1,
      theme.colors.foreground,
    ],
  );
  useEffect(() => {
    if (active && group.activeTabId)
      revealControl(`split-tab-${group.activeTabId}`);
  }, [group.activeTabId, active]);
  return (
    <View
      testID="split-window-bar"
      style={{
        height: compact ? 36 : 32,
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 4,
        gap: 2,
        borderBottomWidth: 1,
        borderColor: theme.colors.border,
        zIndex: 2,
      }}
    >
      <View
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
        }}
      >
        <ScrollView
          ref={tabs}
          testID={`split-tabs-${group.id}`}
          accessibilityRole="tablist"
          horizontal
          showsHorizontalScrollIndicator
          style={{ flexGrow: 0, flexShrink: 1, minWidth: 0 }}
          contentContainerStyle={{ alignItems: "center", gap: 2 }}
        >
          {group.binding && (
            <BindingLabel
              theme={theme}
              hostId={host.id}
              binding={group.binding}
              bridge={bridge}
              width={width}
              open={openWorkspace}
            />
          )}
          {workspaceStrip(board, group).map((row, index, all) => {
            if (row.kind !== "tab")
              return (
                <VirtualTab
                  key={"entry-" + row.entry.id}
                  row={row}
                  theme={theme}
                  hide={() => hideVirtual(row.entry.id)}
                  open={() =>
                    row.kind === "locate" && row.entry.paneId
                      ? onSelect(row.entry.paneId)
                      : openWorkspace()
                  }
                />
              );
            const pane = panes.find((p) => p.id === row.id)!;
            if (!pane) return null;
            const agent =
              pane.target.kind === "agent"
                ? agents.find(
                    (agent) =>
                      pane.target.kind === "agent" &&
                      agent.id === pane.target.agentId,
                  )
                : undefined;
            const terminal =
              pane.target.kind === "terminal"
                ? directory?.terminals.find(
                    (terminal) =>
                      pane.target.kind === "terminal" &&
                      terminal.id === pane.target.terminalId,
                  )
                : undefined;
            return (
              <Tab
                key={pane.id}
                pane={pane}
                nativeTabId={`${instanceId}:${mountKey(pane.id)}`}
                index={index}
                tabCount={all.length}
                directory={directory}
                title={
                  agent?.title ??
                  (terminal?.title || terminal?.name) ??
                  pane.title
                }
                selected={group.activeTabId === pane.id}
                bridge={bridge}
                theme={theme}
                compact={compact}
                deckSettings={deckSettings}
                onOpen={onOpen}
                onSelect={onSelect}
                onRunningChange={onRunningChange}
                onClose={onClose}
                onRemoveOnly={onRemoveOnly}
                onCloseTerminal={onCloseTerminal}
                onArchive={onArchive}
                onArchiveWorkspace={onArchiveWorkspace}
                onCloseRelated={onCloseRelated}
                onResourceChanged={onResourceChanged}
              />
            );
          })}
        </ScrollView>
        <IconButton
          label="添加 Tab"
          icon="Plus"
          theme={theme}
          size={compact ? 30 : 26}
          onPress={() => onAdd(group.id, plus.current)}
          anchorRef={plus}
          testID={`split-add-${group.id}`}
        />
      </View>
      <WorkspaceActions
        boundWorkspace={group.binding?.workspaceId}
        openBound={openBound}
        bridge={bridge}
        pane={panes.find((pane) => pane.id === group.activeTabId)}
        directory={directory}
        host={host}
        theme={theme}
        compact={compact}
        wide={wide}
        width={width}
        groupId={group.id}
        menuActions={menuActions}
        maximized={maximized}
        onFocus={onFocus}
        beforeAction={beforeAction}
        onOpen={onOpen}
        onMenu={onMenu}
        onMaximize={onMaximize}
        onOpenSettings={onOpenSettings}
      />
      {onCloseGroup && (
        <IconButton
          label={group.binding ? "从 Deck 移除工作区" : "关闭分屏"}
          icon="X"
          theme={theme}
          size={compact ? 30 : 26}
          onPress={() => onCloseGroup(group.id)}
          testID={`split-close-group-${group.id}`}
        />
      )}
    </View>
  );
});
type TabProps = {
  onOpen(tabId: string, target: Target): void;
  pane: Pane;
  nativeTabId: string;
  index: number;
  tabCount: number;
  directory?: Directory;
  title: string;
  selected: boolean;
  bridge: NativeBridge;
  theme: PluginScreenProps["theme"];
  compact: boolean;
  deckSettings: DeckPreferences;
  onSelect(id: string): void;
  onRunningChange(id: string, running: boolean): void;
  onClose(id: string): void;
  onRemoveOnly(id: string): void;
  onCloseTerminal(terminalId: string): Promise<void>;
  onArchive(agentId: string): Promise<void>;
  onArchiveWorkspace(tabId: string): Promise<void>;
  onCloseRelated(id: string, scope: RelatedTabs): void;
  onResourceChanged(): Promise<unknown>;
};

const statusLabels: Record<NativeStatusBucket, string> = {
  needs_input: "等待输入或审批",
  failed: "运行失败",
  running: "运行中",
  waiting: "等待后台任务",
  attention: "未读",
  done: "",
};

const Tab = memo(function Tab(props: TabProps) {
  const { pane, nativeTabId, bridge } = props;
  const tab = useMemo(
    () => ({
      tabId: nativeTabId,
      key: nativeTabId,
      kind: pane.target.kind,
      target: pane.target,
      state: pane.state,
    }),
    [nativeTabId, pane.target, pane.state],
  );
  const workspace = useMemo(
    () => createNativeWorkspaceRef(pane.serverId, pane.workspaceId),
    [pane.serverId, pane.workspaceId],
  );
  const browser = pane.target.kind === "browser";
  if (
    tabIsOnAnotherDevice(pane) ||
    (pane.target.kind !== "agent" &&
      pane.target.kind !== "draft" &&
      !(browser && bridge.hasPanel("browser")))
  )
    return <TabButton {...props} />;

  // Use the same descriptor as native tabs: it observes attention, permissions
  // and active turns even before this tab's conversation has been mounted.
  return (
    <QueryClientProvider client={bridge.queryClient}>
      <bridge.WorkspaceTabPresentationResolver
        tab={tab}
        workspace={workspace}
        serverId={pane.serverId}
        workspaceId={pane.workspaceId}
      >
        {(presentation) => {
          const titleReady = presentation.titleState === "ready";
          // The host can use Codex as a placeholder while Agent metadata loads.
          const providerIcon =
            pane.target.kind === "agent" &&
            (titleReady || presentation.statusBucket !== null)
              ? presentation.icon
              : undefined;
          return (
            <TabButton
              {...props}
              title={
                titleReady &&
                presentation.label &&
                !(browser && presentation.label === "about:blank")
                  ? presentation.label
                  : props.title
              }
              statusBucket={browser ? null : presentation.statusBucket}
              providerIcon={providerIcon}
              modified={presentation.modified}
            />
          );
        }}
      </bridge.WorkspaceTabPresentationResolver>
    </QueryClientProvider>
  );
});

const TabButton = memo(function TabButton({
  pane,
  nativeTabId,
  index,
  tabCount,
  directory,
  title,
  statusBucket = null,
  providerIcon: ProviderIcon,
  modified = false,
  onOpen,
  selected,
  bridge,
  theme,
  compact,
  deckSettings,
  onSelect,
  onRunningChange,
  onClose,
  onRemoveOnly,
  onCloseTerminal,
  onArchive,
  onArchiveWorkspace,
  onCloseRelated,
  onResourceChanged,
}: TabProps & {
  statusBucket?: NativeStatusBucket | null;
  providerIcon?: NativeTabPresentation["icon"];
  modified?: boolean;
}) {
  const [hovered, setHovered] = useState(false),
    [focused, setFocused] = useState(false);
  const colors = theme.colors;
  const backdrop = selected ? "surface2" : hovered ? "surface1" : "surface0";
  const workspace = directory?.workspaces.find(
    (item) => item.id === pane.workspaceId,
  );
  const workspaceName =
    workspace?.title?.trim() ||
    workspace?.name?.trim() ||
    pane.workspaceName.split("/").pop()?.trim() ||
    pane.workspaceName;
  const workspaceInitial =
    Array.from(workspaceName.trim())[0]?.toLocaleUpperCase() || "?";
  const statusLabel = statusBucket ? statusLabels[statusBucket] : "";
  const modifiedLabel = modified ? "有未保存的更改" : "";
  const label = `${title} · ${pane.workspaceName}${statusLabel ? ` · ${statusLabel}` : ""}${modifiedLabel ? ` · ${modifiedLabel}` : ""}`;
  useLayoutEffect(() => {
    onRunningChange(pane.id, statusBucket === "running");
    return () => onRunningChange(pane.id, false);
  }, [onRunningChange, pane.id, statusBucket]);
  useEffect(
    () => describeControl(`split-tab-${pane.id}`, label),
    [pane.id, label],
  );
  return (
    <TabContextMenu
      onOpen={onOpen}
      pane={pane}
      nativeTabId={nativeTabId}
      title={title}
      index={index}
      tabCount={tabCount}
      directory={directory}
      bridge={bridge}
      theme={theme}
      deckSettings={deckSettings}
      onClose={onClose}
      onRemoveOnly={onRemoveOnly}
      onCloseTerminal={onCloseTerminal}
      onArchive={onArchive}
      onArchiveWorkspace={onArchiveWorkspace}
      onCloseRelated={onCloseRelated}
      onResourceChanged={onResourceChanged}
    >
      <View
        testID={`split-tab-item-${pane.id}`}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          height: compact ? 30 : 26,
          borderRadius: 5,
          maxWidth: compact ? 190 : 230,
          backgroundColor: selected
            ? colors.surface2
            : hovered
              ? colors.surface1
              : "transparent",
        }}
      >
        <TabMenuTrigger
          bridge={bridge}
          tabId={pane.id}
          testID={`split-tab-${pane.id}`}
          accessibilityRole="tab"
          accessibilityLabel={label}
          accessibilityHint="右键或 Shift+F10 打开 Tab 菜单；可拖动排序或移到其他分屏"
          accessibilityState={{ selected }}
          aria-selected={selected}
          tabIndex={selected ? 0 : -1}
          onPress={() => onSelect(pane.id)}
          onFocus={() => setFocused(keyboardFocusVisible())}
          onBlur={() => setFocused(false)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingLeft: 8,
            paddingRight: 3,
            height: "100%",
            flexShrink: 1,
            minWidth: 0,
            borderWidth: 1,
            borderRadius: 4,
            borderColor: focused ? colors.foregroundMuted : "transparent",
            ...(Platform.OS === "web"
              ? { cursor: "pointer", touchAction: "none" }
              : {}),
          }}
        >
          {pane.target.kind === "agent" || pane.target.kind === "draft" ? (
            <View
              testID={`split-tab-status-${pane.id}`}
              accessibilityLabel={statusLabel || undefined}
              style={{
                width: 16,
                height: 16,
                flexShrink: 0,
                position: "relative",
              }}
            >
              <bridge.StatusIcon
                statusBucket={statusBucket}
                size={14}
                backdrop={backdrop}
              >
                <WorkspaceIcon
                  bridge={bridge}
                  workspaceId={pane.workspaceId}
                  label={pane.workspaceName}
                />
              </bridge.StatusIcon>
              <View
                testID={`split-tab-workspace-initial-${pane.id}`}
                pointerEvents="none"
                aria-hidden
                style={{
                  position: "absolute",
                  top: -2,
                  left: -2,
                  minWidth: 9,
                  height: 9,
                  paddingHorizontal: 1,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 5,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors[backdrop],
                }}
              >
                <Text
                  style={{
                    fontSize: 6.5,
                    lineHeight: 8,
                    fontWeight: "700",
                    color: colors.foreground,
                  }}
                >
                  {workspaceInitial}
                </Text>
              </View>
              {ProviderIcon && (
                <View
                  testID={`split-tab-provider-${pane.id}`}
                  pointerEvents="none"
                  aria-hidden
                  style={{
                    position: "absolute",
                    left: -2,
                    bottom: -2,
                    width: 9,
                    height: 9,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 5,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors[backdrop],
                  }}
                >
                  <ProviderIcon size={7} color={colors.foreground} />
                </View>
              )}
            </View>
          ) : (
            <View
              testID={`split-tab-${pane.target.kind}-icon-${pane.id}`}
              pointerEvents="none"
              aria-hidden
              style={{ width: 16, height: 16, flexShrink: 0 }}
            >
              <Icon
                name={
                  pane.target.kind === "file" && pane.target.preview
                    ? "Globe"
                    : targetIcons[pane.target.kind]
                }
                size={13}
                color={colors.foregroundMuted}
              />
              <View
                testID={`split-tab-workspace-badge-${pane.id}`}
                style={{
                  position: "absolute",
                  right: -1,
                  bottom: -1,
                  padding: 1,
                  borderRadius: 3,
                  backgroundColor: colors[backdrop],
                }}
              >
                <WorkspaceIcon
                  bridge={bridge}
                  workspaceId={pane.workspaceId}
                  label={pane.workspaceName}
                  size={10}
                />
              </View>
            </View>
          )}
          <Text
            numberOfLines={1}
            style={{
              fontSize: 12,
              maxWidth: compact ? 116 : 155,
              flexShrink: 1,
              color: selected ? colors.foreground : colors.foregroundMuted,
            }}
          >
            {title}
          </Text>
          {modified && (
            <View
              testID={`split-tab-modified-${pane.id}`}
              pointerEvents="none"
              aria-hidden
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                flexShrink: 0,
                backgroundColor: colors.foregroundMuted,
              }}
            />
          )}
        </TabMenuTrigger>
        <Pressable
          testID={`split-close-tab-${pane.id}`}
          accessibilityRole="button"
          accessibilityLabel={
            pane.followedBy ? "在 Deck 隐藏 " + title : `关闭 Tab ${title}`
          }
          tabIndex={selected ? 0 : -1}
          onPress={() => onClose(pane.id)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={{
            width: compact ? 24 : 20,
            height: compact ? 30 : 26,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 4,
            opacity: selected || hovered || focused ? 1 : 0,
          }}
        >
          <Icon name="X" size={12} color={colors.foregroundMuted} />
        </Pressable>
      </View>
    </TabContextMenu>
  );
});

// All resource hosts are siblings in the board. Moving a Tab changes only its
// rectangle, preserving the same editor/terminal/Composer subtree and identity.
export const PaneFrame = memo(function PaneFrame({
  pane,
  nativeTabId,
  rect,
  bridge,
  theme,
  visible,
  focused,
  onFocus,
  onClose,
  onImport,
  onOpen,
  onOpenSubagent,
  onOpenSide,
  onRetarget,
  onState,
}: {
  pane: Pane;
  nativeTabId: string;
  rect: Rect;
  bridge: NativeBridge;
  theme: PluginScreenProps["theme"];
  visible: boolean;
  focused: boolean;
  onFocus(id: string): void;
  onClose(id: string): void;
  onImport(id: string): void;
  onOpen(id: string, target: Target, workspaceId?: string): void;
  onOpenSubagent(
    id: string,
    target: SubagentTarget,
    workspaceId?: string,
  ): void;
  onOpenSide(id: string, target: Target): void;
  onRetarget(id: string, target: Target): void;
  onState(id: string, state: Pane["state"]): void;
}) {
  const frame = useRef<View>(null);
  const visited = useRef(false);
  if (visible) visited.current = true;
  const focus = useCallback(() => onFocus(pane.id), [onFocus, pane.id]);
  useLayoutEffect(
    () => (visible ? onComposerFocus(frame.current, focus) : undefined),
    [visible, focus],
  );
  const close = useCallback(() => onClose(pane.id), [onClose, pane.id]);
  const open = useCallback(
    (target: Target, workspaceId?: string) =>
      onOpen(pane.id, target, workspaceId),
    [onOpen, pane.id],
  );
  const side = useCallback(
    (target: Target) => onOpenSide(pane.id, target),
    [onOpenSide, pane.id],
  );
  const openSubagent = useCallback(
    (target: SubagentTarget, workspaceId?: string) =>
      onOpenSubagent(pane.id, target, workspaceId),
    [onOpenSubagent, pane.id],
  );
  const retarget = useCallback(
    (target: Target) => onRetarget(pane.id, target),
    [onRetarget, pane.id],
  );
  const state = useCallback(
    (value: Pane["state"]) => onState(pane.id, value),
    [onState, pane.id],
  );
  const importAgent = useCallback(() => onImport(pane.id), [onImport, pane.id]);
  const remote = tabIsOnAnotherDevice(pane);
  const supported =
    !remote &&
    pane.target.kind !== "web_link" &&
    (pane.target.kind !== "browser" || bridge.hasPanel("browser"));
  const link =
    pane.target.kind === "web_link" ? pane.target.url : pane.sharedUrl;
  const content =
    visited.current &&
    (supported ? (
      <NativePane
        tabId={nativeTabId}
        bridge={bridge}
        pane={pane}
        theme={theme}
        compact={rect.width < 600}
        visible={visible}
        focused={focused}
        onFocus={focus}
        onClose={close}
        onImport={importAgent}
        onOpen={open}
        onOpenSubagent={openSubagent}
        onOpenSide={side}
        onRetarget={retarget}
        onState={state}
      />
    ) : link ? (
      <MobileBrowser url={link} theme={theme} />
    ) : (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
        }}
      >
        <Text style={{ color: theme.colors.foregroundMuted }}>
          {remote
            ? "此 Tab 的内容可在创建它的设备上打开。"
            : "此 Paseo 客户端无法打开这个面板。"}
        </Text>
      </View>
    ));
  return (
    <View
      ref={frame}
      onPointerDown={focus}
      testID={`split-pane-${pane.id}`}
      style={{
        position: "absolute",
        ...rect,
        minWidth: 0,
        minHeight: 0,
        overflow: "hidden",
        ...(pane.presentation === "inspector"
          ? {
              zIndex: 2,
              backgroundColor: theme.colors.surface1,
              borderLeftWidth: 1,
              borderColor: theme.colors.border,
            }
          : {}),
        display: visible ? "flex" : "none",
      }}
    >
      {bridge.RetainedPanel ? (
        <bridge.RetainedPanel active={visible} style={{ flex: 1 }}>
          {content}
        </bridge.RetainedPanel>
      ) : (
        content
      )}
    </View>
  );
});
