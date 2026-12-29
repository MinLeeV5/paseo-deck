import { usePaseo, type PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import {
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import type { Board, Pane, TabGroup } from "../../shared/model";
import { shouldConfirmCloseAction } from "../../shared/settings";
import { directoryKey } from "../directory";
import type { NativeBridge } from "../native-types";
import type { PaseoWorkspace } from "../paseo-types";
import { DeckSettingsContent } from "../settings-screen";
import { useDeckSettings } from "../settings-state";
import {
  moveChoices,
  layoutChoices,
  type LayoutCommand,
  type MoveCommand,
} from "../split-menu";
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
  confirm: "确认关闭",
  groups: "选择分屏",
};
type Page = keyof typeof titles;
type CloseRequest = {
  panes: Pane[];
  all: boolean;
  kind: "archive" | "kill" | "close";
  label: string;
  description: string;
};
type MoreProps = PluginHostProps & {
  board: Board;
  group: TabGroup;
  item?: HomeItem;
  workspace?: PaseoWorkspace;
  bridge?: NativeBridge;
  canEdit: boolean;
  error?: string | null;
  titleOf(pane: Pane): string;
  isDirty(pane: Pane): boolean;
  liveTerminalIds: string[];
  isRunning(pane: Pane): boolean;
  onClose(): void;
  onOpen?(): void;
  onOriginal?(): void;
  onWorkspace?(): void;
  onSwitch?(): void;
  onResources?(): void;
  onGroups?: (group: TabGroup) => void;
  onAdd(): void;
  onRemove?(): void;
  onTerminal(id: string): void;
  onMove(command: MoveCommand): void;
  onLayout(command: LayoutCommand): void;
  onCloseTabs(panes: Pane[], all: boolean): void;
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
  const [request, setRequest] = useState<CloseRequest>();
  const [busy, setBusy] = useState(false);
  const settings = useDeckSettings(host.id);
  const paseo = usePaseo();
  const cache = useQueryClient();
  const toast = useToast();
  const pane = item?.pane;
  // Workspace summaries can lag behind script events. Refresh just the
  // selected workspace while the script controls are visible.
  const workspaceId = pane?.workspaceId;
  const latest = useQuery({
    queryKey: ["deck-more-workspace", host.id, workspaceId],
    queryFn: () => paseo.workspaces.ref(workspaceId!).refresh(),
    enabled: !!workspaceId,
    refetchInterval: page === "scripts" ? 3000 : false,
    retry: false,
  });
  const workspace =
    latest.data === undefined ? props.workspace : (latest.data ?? undefined);
  const saved = !!pane && group.tabIds.includes(pane.id);
  const number = board.groups.indexOf(group) + 1;
  const groupTitle = `分屏 ${number}`;
  const canMove = canEdit && saved;
  const archive =
    pane?.target.kind === "agent" && settings.agentTabCloseAction === "archive";
  const kill =
    pane?.target.kind === "terminal" &&
    settings.terminalTabCloseAction === "kill";
  const closeHint = archive
    ? "同时归档 Agent"
    : kill
      ? "同时结束终端进程"
      : undefined;
  const submit = async (req: CloseRequest) => {
    if (busy || !canEdit) return;
    const target = req.panes[0]?.target;
    setBusy(true);
    try {
      if (req.kind === "archive" && target?.kind === "agent")
        await paseo.agents.ref(target.agentId).archive();
      if (req.kind === "kill" && target?.kind === "terminal")
        await paseo.terminals.ref(target.terminalId).kill();
      if (req.kind !== "close")
        void cache.invalidateQueries({ queryKey: directoryKey(host.id) });
      props.onCloseTabs(req.panes, req.all);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const ask = (all: boolean) => {
    const panes = all ? board.panes : pane ? [pane] : [];
    if (!panes.length) return;
    const kind = all ? "close" : archive ? "archive" : kill ? "kill" : "close";
    const running = panes.some(props.isRunning);
    const dirty = panes.filter(props.isDirty);
    const label = all
      ? "关闭所有 Tab"
      : archive
        ? "归档并关闭"
        : kill
          ? "结束终端并关闭"
          : "关闭当前 Tab";
    const description = [
      all
        ? `将从整个 Deck 的 ${board.groups.length} 个分屏移除这 ${panes.length} 个 Tab。原会话和终端会保留。`
        : archive
          ? `将归档「${item?.title}」并关闭 Tab。正在执行的任务会停止。`
          : kill
            ? `将结束「${item?.title}」的终端进程并关闭 Tab。`
            : `将从 Deck 移除「${item?.title}」。原资源会保留。`,
      running && kind === "close" ? "运行中的 Agent 会继续执行。" : "",
      dirty.length
        ? `「${dirty.map(titleOf).join("」「")}」有未保存的修改，继续关闭将放弃修改。`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const next: CloseRequest = { kind, panes, all, label, description };
    if (
      all ||
      dirty.length ||
      shouldConfirmCloseAction(
        archive ? "archive_agent" : kill ? "kill_terminal" : "remove_agent",
        running,
        settings,
      )
    ) {
      setRequest(next);
      setPage("confirm");
    } else void submit(next);
  };
  const back = () => setPage("root");
  const divider = (
    <View
      style={{ height: 1, marginVertical: 4, backgroundColor: colors.border }}
    />
  );
  const caption = [
    groupTitle,
    item?.identity.projectName,
    item?.identity.workspaceName,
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
      case "groups":
        return board.groups.map((g, index) => {
          const tab = board.panes.find((p) => p.id === g.activeTabId);
          return (
            <MenuRow
              key={g.id}
              theme={theme}
              icon="Columns2"
              label={`分屏 ${index + 1}`}
              detail={tab ? titleOf(tab) : "空分屏"}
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
                  key={i}
                  testID={`mobile-${command.kind}-${id}`}
                  detail={
                    command.kind === "move"
                      ? `分屏 ${board.groups.findIndex((g) => g.id === command.destination) + 1}`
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
                disabled={!canEdit}
                onPress={() => props.onLayout(command)}
              />
            ))}
          </>
        );
      case "external":
        return (
          item && (
            <ExternalTargets
              bridge={bridge}
              item={item}
              workspace={workspace}
              theme={theme}
            />
          )
        );
      case "plugins":
        return bridge && item ? (
          <QueryClientProvider client={bridge.queryClient}>
            <WorkspacePlugins
              {...{ bridge, item, theme, host }}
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
        return workspace?.scripts.length ? (
          <WorkspaceScripts
            hostId={host.id}
            theme={theme}
            workspace={workspace}
            liveTerminalIds={props.liveTerminalIds}
            onTerminal={props.onTerminal}
          />
        ) : (
          <MobileMessage theme={theme} text="当前工作区没有可用的脚本。" />
        );
      case "confirm":
        return (
          request && (
            <>
              <Text
                style={{
                  fontSize: 16,
                  lineHeight: 24,
                  color: colors.foreground,
                  padding: 12,
                }}
              >
                {request.description}
              </Text>
              <MenuRow
                theme={theme}
                testID="mobile-confirm-close"
                label={busy ? "正在关闭…" : request.label}
                icon="Trash2"
                destructive
                disabled={busy || !canEdit}
                onPress={() => void submit(request)}
              />
              <MenuRow
                theme={theme}
                testID="mobile-cancel-close"
                label="取消"
                icon="X"
                disabled={busy}
                onPress={back}
              />
            </>
          )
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
                  {item?.title ?? "空分屏"}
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
            {item && (
              <MenuRow
                theme={theme}
                label="启动脚本"
                icon="Play"
                testID="mobile-more-scripts"
                sub
                disabled={!canEdit || !workspace?.scripts.length}
                onPress={() => setPage("scripts")}
              />
            )}
            {item && (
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
            {item && (
              <MenuRow
                theme={theme}
                label="插件"
                icon="Puzzle"
                sub
                testID="mobile-more-plugins"
                onPress={() => setPage("plugins")}
              />
            )}
            {props.onOriginal && (
              <MenuRow
                theme={theme}
                label="在原 workspace 打开"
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
            {saved && props.onRemove && (
              <MenuRow
                theme={theme}
                label="仅从 Deck 移除"
                icon="MinusCircle"
                testID="mobile-remove-card"
                disabled={!canEdit}
                onPress={props.onRemove}
              />
            )}
            {saved && (
              <MenuRow
                theme={theme}
                label="关闭当前 Tab"
                detail={closeHint}
                destructive={archive || kill}
                icon="X"
                testID="mobile-close-current"
                disabled={!canEdit || busy}
                onPress={() => ask(false)}
              />
            )}
            {!group.tabIds.length && board.groups.length > 1 && (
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
              disabled={!canEdit || !board.panes.length || busy}
              onPress={() => ask(true)}
            />
          </>
        );
    }
  };
  return (
    <MobileSheet
      title={titles[page]}
      onClose={() => {
        if (!busy) onClose();
      }}
      expanded={false}
    >
      {page !== "root" && (
        <View style={s.pageInset}>
          <MenuRow
            theme={theme}
            label="返回更多操作"
            icon="ChevronLeft"
            testID="mobile-more-back"
            disabled={busy}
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
