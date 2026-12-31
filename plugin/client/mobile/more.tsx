import { usePaseo, type PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import type { Board, Pane, TabGroup, SourceEntry } from "../../shared/model";
import type { NativeBridge } from "../native-types";
import type { PaseoWorkspace } from "../paseo-types";
import { DeckSettingsContent } from "../settings-screen";
import {
  moveChoices,
  layoutChoices,
  type LayoutCommand,
  type MoveCommand,
} from "../split-menu";
import { prepareMobileClose, type MobileClose } from "./deck-actions";
import { MenuRow } from "./menu-row";
import {
  ExternalTargets,
  WorkspacePlugins,
  WorkspaceScripts,
} from "./workspace-menu";
import {
  MobileMessage,
  MobileSheet,
  mobileStyles as s,
  mobileTouchSize,
} from "./ui";
import type { HomeItem } from "./home-model";
import { MobileResourceIcon } from "./resource-icon";

const titles = {
  root: "更多操作",
  move: "移动",
  layout: "排版",
  plugins: "插件",
  scripts: "启动脚本",
  external: "外部打开",
  settings: "Deck 设置",
  hidden: "显示隐藏标签",
  groups: "选择分屏",
};
type Page = keyof typeof titles;
type MoreProps = PluginHostProps & {
  board: Board;
  group: TabGroup;
  item?: HomeItem;
  workspace?: PaseoWorkspace;
  bridge?: NativeBridge;
  canEdit: boolean;
  error?: string | null;
  titleOf(pane: Pane): string;
  entryTitle(entry: SourceEntry): string | undefined | null;
  liveTerminalIds: string[];
  onClose(): void;
  onOpen?(): void;
  onOriginal?(): void;
  onWorkspace?(): void;
  onSwitch?(): void;
  onResources?(): void;
  onGroups?: (group: TabGroup) => void;
  onAdd(): void;
  onAddFree(): void;
  onRestore(entry: SourceEntry): void;
  onTerminal(id: string, workspace: PaseoWorkspace): void;
  onMove(command: MoveCommand): void;
  onLayout(command: LayoutCommand): void;
  onCloseTabs(request: MobileClose): void;
  onCloseEmpty(): void;
};

export function MobileMore(props: MoreProps) {
  const {
    theme,
    host,
    layout,
    board,
    group,
    item,
    canEdit,
    bridge,
    titleOf,
    onClose,
  } = props;
  const { colors } = theme;
  const { width, fontScale } = useWindowDimensions();
  const shortcutCount = [
    props.onOpen,
    props.onResources,
    props.onSwitch,
    props.onAdd,
  ].filter(Boolean).length;
  const compactLabels = (width - 24) / shortcutCount < 86 * fontScale;
  const [page, setPage] = useState<Page>("root");
  const paseo = usePaseo();
  const pane = item?.pane;
  // Workspace summaries can lag behind script events. Refresh just the
  // selected workspace while the script controls are visible.
  const saved = !!pane && group.tabIds.includes(pane.id);
  const binding = saved || !pane ? group.binding : undefined;
  const workspaceId = binding?.workspaceId ?? pane?.workspaceId;
  const hidden = binding?.entries.filter((e) => e.hidden) ?? [];
  const latest = useQuery({
    queryKey: ["deck-more-workspace", host.id, workspaceId],
    queryFn: () => paseo.workspaces.ref(workspaceId!).refresh(),
    enabled: !!workspaceId,
    refetchInterval: page === "scripts" ? 3000 : false,
    retry: false,
  });
  const workspace =
    latest.data === undefined ? props.workspace : (latest.data ?? undefined);
  const number = board.groups.indexOf(group) + 1;
  const groupTitle = `分屏 ${number}`;
  const canMove = canEdit && saved;
  const close = (scope: MobileClose["scope"]) => {
    if (!canEdit) return;
    const action = prepareMobileClose(board, group, pane, scope);
    if (action.panes.length || action.virtual.length || action.detach)
      props.onCloseTabs(action);
  };
  const back = () => setPage("root");
  const divider = (
    <View
      style={{ height: 1, marginVertical: 4, backgroundColor: colors.border }}
    />
  );
  const caption = [
    groupTitle,
    binding ? "已绑定" : item?.identity.projectName,
    binding?.name ?? item?.identity.workspaceName,
  ]
    .filter(Boolean)
    .join(" · ");
  const shortcut = (
    label: string,
    icon: string,
    testID: string,
    action: () => void,
    disabled = false,
    shortLabel = label,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      disabled={disabled}
      accessibilityState={{ disabled }}
      onPress={action}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 0,
        minHeight: mobileTouchSize + 10,
        justifyContent: "center",
        alignItems: "center",
        padding: 5,
        gap: 4,
        borderRadius: 12,
        backgroundColor: pressed ? colors.surface2 : colors.surface1,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Icon name={icon} size={18} color={colors.foreground} />
      <Text
        numberOfLines={2}
        style={[s.caption, { color: colors.foreground, textAlign: "center" }]}
      >
        {compactLabels ? shortLabel : label}
      </Text>
    </Pressable>
  );
  const renderPage = () => {
    switch (page) {
      case "hidden":
        return hidden.map((entry, index) => (
          <MenuRow
            key={entry.id}
            theme={theme}
            icon="Eye"
            label={props.entryTitle(entry) || hiddenTitle(entry, index)}
            detail="恢复到 Deck"
            disabled={!canEdit}
            onPress={() => props.onRestore(entry)}
          />
        ));
      case "groups":
        return board.groups.map((g, index) => {
          const tab = board.panes.find((p) => p.id === g.activeTabId);
          return (
            <MenuRow
              key={g.id}
              theme={theme}
              icon="Columns2"
              label={`分屏 ${index + 1}`}
              detail={
                g.binding
                  ? "已绑定 · " + g.binding.name
                  : tab
                    ? titleOf(tab)
                    : "空分屏"
              }
              selected={g.id === group.id}
              onPress={() => {
                props.onGroups?.(g);
                back();
              }}
            />
          );
        });
      case "move":
        return (
          pane &&
          moveChoices(board, group, pane.id, titleOf).map(
            ({ command, ...choice }, i) => {
              const destination =
                command.kind === "move"
                  ? board.groups.find((g) => g.id === command.destination)
                  : undefined;
              const id =
                command.kind === "split"
                  ? command.edge
                  : command.kind === "move"
                    ? command.destination
                    : String(command.index);
              return (
                <MenuRow
                  theme={theme}
                  {...choice}
                  label={
                    destination?.binding
                      ? "移到「" + destination.binding.name + "」"
                      : choice.label
                  }
                  key={i}
                  testID={`mobile-${command.kind}-${id}`}
                  detail={
                    destination
                      ? `分屏 ${board.groups.indexOf(destination) + 1}${destination.binding ? " · 已绑定" : ""}`
                      : undefined
                  }
                  disabled={!canMove || choice.disabled}
                  onPress={() => props.onMove(command)}
                />
              );
            },
          )
        );
      case "layout":
        return (
          <>
            <MobileMessage
              theme={theme}
              text="排版会同步到同一主机的桌面 Deck。"
            />
            {layoutChoices(board).map(({ command, ...choice }) => (
              <MenuRow
                key={command}
                theme={theme}
                {...choice}
                testID={`mobile-layout-${command}`}
                disabled={!canEdit || ("disabled" in choice && choice.disabled)}
                onPress={() => props.onLayout(command)}
              />
            ))}
          </>
        );
      case "external":
        return (
          workspaceId && (
            <ExternalTargets
              serverId={host.id}
              workspaceId={workspaceId}
              bridge={bridge}
              item={item}
              workspace={workspace}
              theme={theme}
            />
          )
        );
      case "plugins":
        return bridge && workspaceId ? (
          <QueryClientProvider client={bridge.queryClient}>
            <WorkspacePlugins
              {...{ bridge, item, theme, host, workspaceId }}
              close={onClose}
            />
          </QueryClientProvider>
        ) : (
          <>
            <MobileMessage
              theme={theme}
              text="此客户端没有向 Deck 提供插件按钮，可前往原工作区使用。"
            />
            {props.onWorkspace && (
              <MenuRow
                theme={theme}
                icon="ExternalLink"
                label="打开原工作区"
                onPress={props.onWorkspace}
              />
            )}
          </>
        );
      case "scripts":
        return workspace?.scripts?.length ? (
          <WorkspaceScripts
            hostId={host.id}
            theme={theme}
            workspace={workspace}
            liveTerminalIds={props.liveTerminalIds}
            onTerminal={(id) => props.onTerminal(id, workspace)}
          />
        ) : (
          <MobileMessage theme={theme} text="当前工作区没有可用的脚本。" />
        );
      case "root":
        return (
          <>
            <Pressable
              testID="mobile-more-context"
              accessibilityRole={props.onGroups ? "button" : undefined}
              disabled={!props.onGroups}
              onPress={() => setPage("groups")}
              style={[
                s.row,
                {
                  paddingHorizontal: 10,
                  paddingTop: 4,
                  paddingBottom: 12,
                  gap: 14,
                  minHeight: mobileTouchSize,
                },
              ]}
            >
              {item && (
                <MobileResourceIcon
                  resource={item.identity}
                  hostId={host.id}
                  theme={theme}
                  size={30}
                />
              )}
              <View style={s.textColumn}>
                <Text
                  numberOfLines={1}
                  style={[s.title, { color: colors.foreground }]}
                >
                  {item?.title ?? binding?.name ?? "空分屏"}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[s.caption, { color: colors.foregroundMuted }]}
                >
                  {caption}
                </Text>
              </View>
              {props.onGroups && (
                <Icon
                  name="ChevronsUpDown"
                  size={16}
                  color={colors.foregroundMuted}
                />
              )}
            </Pressable>
            <View style={[s.row, { marginBottom: 6 }]}>
              {props.onOpen &&
                shortcut(
                  "打开",
                  "ArrowUpRight",
                  "mobile-menu-open",
                  props.onOpen,
                )}
              {props.onSwitch &&
                shortcut(
                  "切换 Agent",
                  "MessagesSquare",
                  "mobile-more-agents",
                  props.onSwitch,
                  false,
                  "会话",
                )}
              {props.onResources &&
                shortcut(
                  "Deck 资源",
                  "Layers",
                  "mobile-more-resources",
                  props.onResources,
                  false,
                  "资源",
                )}
              {shortcut(
                "添加",
                "Plus",
                "mobile-agent-add",
                props.onAdd,
                !canEdit,
              )}
            </View>
            {workspaceId && (
              <MenuRow
                theme={theme}
                label="启动脚本"
                icon="Play"
                testID="mobile-more-scripts"
                sub
                disabled={!canEdit || !workspace?.scripts?.length}
                onPress={() => setPage("scripts")}
              />
            )}
            {workspaceId && (
              <MenuRow
                theme={theme}
                label="外部打开"
                icon="ExternalLink"
                testID="mobile-more-external"
                sub
                onPress={() => setPage("external")}
              />
            )}
            {divider}
            <MenuRow
              theme={theme}
              label="移动"
              icon="MoveHorizontal"
              sub
              testID="mobile-more-move"
              disabled={!canMove}
              onPress={() => setPage("move")}
            />
            <MenuRow
              theme={theme}
              label="排版"
              icon="LayoutGrid"
              sub
              testID="mobile-more-layout"
              disabled={!canEdit}
              onPress={() => setPage("layout")}
            />
            {workspaceId && (
              <MenuRow
                theme={theme}
                label="插件"
                icon="Puzzle"
                sub
                testID="mobile-more-plugins"
                onPress={() => setPage("plugins")}
              />
            )}
            {binding && (
              <>
                <MenuRow
                  theme={theme}
                  label="添加到自由分屏"
                  icon="Plus"
                  disabled={!canEdit}
                  onPress={props.onAddFree}
                />
                <MenuRow
                  theme={theme}
                  label="显示隐藏标签"
                  icon="Eye"
                  sub
                  detail={
                    hidden.length ? String(hidden.length) : "暂无隐藏标签"
                  }
                  disabled={!canEdit || !hidden.length}
                  onPress={() => setPage("hidden")}
                />
                {props.onWorkspace && (
                  <MenuRow
                    theme={theme}
                    label="在原工作区打开"
                    icon="ExternalLink"
                    onPress={props.onWorkspace}
                  />
                )}
              </>
            )}
            {props.onOriginal && (
              <MenuRow
                theme={theme}
                label={binding ? "打开原会话" : "在原工作区打开"}
                icon="ArrowUpRight"
                testID="mobile-open-original-agent"
                onPress={props.onOriginal}
              />
            )}
            <MenuRow
              theme={theme}
              label="Deck 设置"
              icon="Settings"
              sub
              testID="mobile-more-settings"
              onPress={() => setPage("settings")}
            />
            {divider}
            {saved && (
              <MenuRow
                theme={theme}
                label={pane?.followedBy ? "在 Deck 隐藏" : "关闭当前 Tab"}
                icon="X"
                testID="mobile-close-current"
                disabled={!canEdit}
                onPress={() => close("single")}
              />
            )}
            {binding && (
              <MenuRow
                theme={theme}
                label="从 Deck 移除工作区"
                testID="mobile-detach-workspace"
                icon="Unlink"
                disabled={!canEdit}
                onPress={() => close("detach")}
              />
            )}
            {!group.binding &&
              !group.tabIds.length &&
              board.groups.length > 1 && (
                <MenuRow
                  theme={theme}
                  label="关闭空分屏"
                  testID="mobile-close-empty"
                  icon="X"
                  disabled={!canEdit}
                  onPress={props.onCloseEmpty}
                />
              )}
            <MenuRow
              theme={theme}
              label="关闭所有 Tab"
              icon="X"
              destructive
              testID="mobile-close-all"
              disabled={
                !canEdit ||
                (!board.panes.length &&
                  !board.groups.some((g) =>
                    g.binding?.entries.some((e) => !e.hidden),
                  ))
              }
              onPress={() => close("all")}
            />
          </>
        );
    }
  };
  return (
    <MobileSheet title={titles[page]} onClose={onClose} expanded={false}>
      {page !== "root" && (
        <View style={s.pageInset}>
          <MenuRow
            theme={theme}
            label="返回更多操作"
            icon="ChevronLeft"
            testID="mobile-more-back"
            onPress={back}
          />
        </View>
      )}
      {props.error && <MobileMessage theme={theme} text={props.error} error />}
      {page === "settings" ? (
        <DeckSettingsContent {...{ host, theme, layout }} />
      ) : (
        <ScrollView
          key={page}
          style={s.fill}
          contentContainerStyle={[s.pageInset, { paddingBottom: 20 }]}
          keyboardShouldPersistTaps="handled"
        >
          {renderPage()}
        </ScrollView>
      )}
    </MobileSheet>
  );
}

function hiddenTitle(entry: SourceEntry, index: number) {
  const t = entry.target;
  if (t?.kind === "file") return t.path;
  if (t?.kind === "web_link") return t.url;
  const name =
    t?.kind === "agent"
      ? "Agent"
      : t?.kind === "terminal"
        ? "终端"
        : entry.reason === "device"
          ? "来源设备标签"
          : "工作区标签";
  return name + " " + (index + 1);
}
