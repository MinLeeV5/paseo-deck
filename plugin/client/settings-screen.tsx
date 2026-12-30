import type { PluginHostProps } from "@getpaseo/plugin/client";
import * as PluginUi from "@getpaseo/plugin/client/ui";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import type { ComponentType, ReactNode } from "react";
import { Modal, Pressable, ScrollView, Switch, Text, View } from "react-native";
import type { DeckPreferences } from "../shared/settings";
import {
  refreshDeckSettingsSync,
  resetDeckSettings,
  updateDeckSettings,
  useDeckSettings,
  useDeckSettingsStatus,
  useLocalBoardSyncEnabled,
  writeLocalBoardSyncEnabled,
} from "./settings-state";
import { clearWorkspaceBaseBranches, writeToolbarPreferences } from "./web";

type Theme = PluginHostProps["theme"];
type SectionProps = {
  title: string;
  children: ReactNode;
  testID?: string;
};
type CardProps = { children: ReactNode; testID?: string };
type SelectOption<Value extends string> = { label: string; value: Value };
type SelectProps<Value extends string> = {
  label: string;
  hint?: string;
  value: Value;
  options: readonly SelectOption<Value>[];
  onValueChange(value: Value): void;
  disabled?: boolean;
  testID?: string;
};
type SwitchProps = {
  label: string;
  hint?: string;
  value: boolean;
  onValueChange(value: boolean): void;
  disabled?: boolean;
  testID?: string;
};
type ActionProps = {
  label: string;
  hint?: string;
  actionLabel: string;
  onPress(): void;
  disabled?: boolean;
  testID?: string;
};

const nativeSettings = PluginUi as unknown as {
  SettingsSection?: ComponentType<SectionProps>;
  SettingsCard?: ComponentType<CardProps>;
  SettingsSelect?: <Value extends string>(
    props: SelectProps<Value>,
  ) => ReactNode;
  SettingsSwitch?: ComponentType<SwitchProps>;
  SettingsAction?: ComponentType<ActionProps>;
};

const hasNativeSettings =
  typeof nativeSettings.SettingsSection === "function" &&
  typeof nativeSettings.SettingsCard === "function" &&
  typeof nativeSettings.SettingsSelect === "function" &&
  typeof nativeSettings.SettingsSwitch === "function" &&
  typeof nativeSettings.SettingsAction === "function";

function FallbackSection({
  title,
  children,
  testID,
}: SectionProps & { theme: Theme }) {
  return (
    <View testID={testID} style={{ gap: 8 }}>
      <Text
        accessibilityRole="header"
        style={{
          fontSize: 13,
          fontWeight: "600",
          opacity: 0.72,
          paddingHorizontal: 4,
        }}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

function FallbackCard({
  children,
  theme,
  testID,
}: CardProps & { theme: Theme }) {
  return (
    <View
      testID={testID}
      style={{
        borderRadius: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        overflow: "hidden",
      }}
    >
      {children}
    </View>
  );
}

function FallbackRow({
  stacked = false,
  label,
  hint,
  theme,
  testID,
  children,
}: {
  stacked?: boolean;
  label: string;
  hint?: string;
  theme: Theme;
  testID?: string;
  children: ReactNode;
}) {
  return (
    <View
      testID={testID}
      style={{
        paddingHorizontal: 14,
        paddingVertical: 12,
        flexDirection: stacked ? "column" : "row",
        alignItems: stacked ? "stretch" : "center",
        justifyContent: "space-between",
        gap: stacked ? 10 : 16,
        borderBottomWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      <View style={{ flex: stacked ? undefined : 1, minWidth: 0, gap: 3 }}>
        <Text
          style={{
            fontSize: 13,
            fontWeight: "500",
            color: theme.colors.foreground,
          }}
        >
          {label}
        </Text>
        {hint ? (
          <Text
            style={{
              fontSize: 12,
              lineHeight: 17,
              color: theme.colors.foregroundMuted,
            }}
          >
            {hint}
          </Text>
        ) : null}
      </View>
      <View style={{ flexShrink: 0 }}>{children}</View>
    </View>
  );
}

export function DeckSettingsContent({ host, theme, layout }: PluginHostProps) {
  const toast = useToast();
  const settings = useDeckSettings(host.id);
  const status = useDeckSettingsStatus(host.id);
  const boardSyncEnabled = useLocalBoardSyncEnabled();
  const colors = theme.colors;
  const update = (patch: Partial<DeckPreferences>) =>
    updateDeckSettings(host.id, patch);

  const renderSection = (
    title: string,
    testID: string,
    children: ReactNode,
  ) => {
    if (hasNativeSettings) {
      const Section = nativeSettings.SettingsSection!;
      const Card = nativeSettings.SettingsCard!;
      return (
        <Section title={title} testID={testID}>
          <Card>{children}</Card>
        </Section>
      );
    }
    return (
      <FallbackSection title={title} testID={testID} theme={theme}>
        <FallbackCard theme={theme}>{children}</FallbackCard>
      </FallbackSection>
    );
  };

  const renderSelect = <Value extends string>(props: SelectProps<Value>) => {
    if (hasNativeSettings && !layout.compact) {
      const Select = nativeSettings.SettingsSelect!;
      return <Select {...props} />;
    }
    return (
      <FallbackRow
        stacked={layout.compact}
        label={props.label}
        hint={props.hint}
        theme={theme}
        testID={props.testID}
      >
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {props.options.map((option) => {
            const active = option.value === props.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                disabled={props.disabled}
                onPress={() => props.onValueChange(option.value)}
                style={{
                  paddingHorizontal: 10,
                  minHeight: layout.compact ? 44 : undefined,
                  justifyContent: "center",
                  maxWidth: "100%",
                  paddingVertical: 6,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: active ? colors.foreground : colors.border,
                  backgroundColor: active ? colors.surface2 : colors.surface0,
                  opacity: props.disabled ? 0.5 : 1,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    color: active ? colors.foreground : colors.foregroundMuted,
                    fontWeight: active ? "600" : "400",
                  }}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </FallbackRow>
    );
  };

  const renderSwitch = (props: SwitchProps) => {
    if (hasNativeSettings) {
      const NativeSwitch = nativeSettings.SettingsSwitch!;
      return <NativeSwitch {...props} />;
    }
    return (
      <FallbackRow
        label={props.label}
        hint={props.hint}
        theme={theme}
        testID={props.testID}
      >
        <Switch
          value={props.value}
          disabled={props.disabled}
          onValueChange={props.onValueChange}
        />
      </FallbackRow>
    );
  };

  const renderAction = (props: ActionProps) => {
    if (hasNativeSettings) {
      const Action = nativeSettings.SettingsAction!;
      return <Action {...props} />;
    }
    return (
      <FallbackRow
        label={props.label}
        hint={props.hint}
        theme={theme}
        testID={props.testID}
      >
        <Pressable
          accessibilityRole="button"
          disabled={props.disabled}
          onPress={props.onPress}
          style={{
            paddingHorizontal: 12,
            paddingVertical: 6,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface2,
            opacity: props.disabled ? 0.5 : 1,
          }}
        >
          <Text style={{ fontSize: 12, color: colors.foreground }}>
            {props.actionLabel}
          </Text>
        </Pressable>
      </FallbackRow>
    );
  };

  const statusText =
    status.status === "ready"
      ? `偏好设置已跟随主机「${host.label}」跨设备同步`
      : status.status === "local"
        ? "当前主机不支持插件设置同步，偏好仅保存在本机"
        : status.status === "error"
          ? `设置同步异常：${status.error}`
          : "正在读取主机设置…";

  return (
    <ScrollView
      testID="deck-settings-screen"
      style={{ flex: 1 }}
      contentContainerStyle={{
        padding: layout.compact ? 14 : 24,
        gap: 20,
        maxWidth: 820,
        width: "100%",
        alignSelf: "center",
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          paddingHorizontal: 4,
        }}
      >
        <Text
          style={{
            flex: 1,
            fontSize: 12,
            color:
              status.status === "error"
                ? colors.statusWarning
                : colors.foregroundMuted,
          }}
        >
          {statusText}
        </Text>
        {status.status === "error" ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void refreshDeckSettingsSync(host.id)}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 5,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <Text style={{ fontSize: 12, color: colors.foreground }}>重试</Text>
          </Pressable>
        ) : null}
      </View>

      {renderSection(
        "关闭与生命周期",
        "deck-settings-section-close",
        <>
          {renderSelect({
            testID: "deck-setting-agent-close",
            label: "关闭 Agent Tab 时",
            hint: layout.compact
              ? "关闭单个 Agent 时按此设置执行。批量关闭只移除标签。"
              : "控制点击 × 或 ⌘W 关闭单个 Agent 标签的默认行为。批量关闭始终仅移除视图；右键菜单会同时保留互补操作。",
            value: settings.agentTabCloseAction,
            options: [
              { label: "仅从 Deck 移除标签", value: "remove" },
              { label: "归档 Agent", value: "archive" },
            ],
            onValueChange: (agentTabCloseAction) =>
              update({ agentTabCloseAction }),
          })}
          {renderSelect({
            testID: "deck-setting-terminal-close",
            label: "关闭终端 Tab 时",
            hint: layout.compact
              ? "仅移除标签会保留终端进程。批量关闭只移除标签。"
              : "控制关闭单个终端标签的默认行为。右键终端标签或添加面板终端行也可随时直接关闭终端进程。",
            value: settings.terminalTabCloseAction,
            options: [
              { label: "仅从 Deck 移除标签", value: "remove" },
              { label: "关闭并终止终端", value: "kill" },
            ],
            onValueChange: (terminalTabCloseAction) =>
              update({ terminalTabCloseAction }),
          })}
          {renderSwitch({
            testID: "deck-setting-confirm-remove-running",
            label: "移除运行中 Agent Tab 时确认",
            hint: "仅从 Deck 移除标签不会中断任务。关闭此项后移除运行中标签不再弹窗。",
            value: settings.confirmRemoveRunningAgentTab,
            onValueChange: (confirmRemoveRunningAgentTab) =>
              update({ confirmRemoveRunningAgentTab }),
          })}
          {renderSelect({
            testID: "deck-setting-destructive-confirm",
            label: "归档 Agent / 关闭终端确认策略",
            hint: "默认仅在归档运行中 Agent 或关闭终端时提示确认；空闲 Agent 可直接归档。",
            value: settings.destructiveCloseConfirmation,
            options: [
              { label: "仅运行中确认（终端每次确认）", value: "running_only" },
              { label: "始终确认", value: "always" },
              { label: "不确认", value: "never" },
            ],
            onValueChange: (destructiveCloseConfirmation) =>
              update({ destructiveCloseConfirmation }),
          })}
        </>,
      )}

      {renderSection(
        "分屏与布局",
        "deck-settings-section-layout",
        <>
          {renderSelect({
            testID: "deck-setting-empty-split",
            label: "分屏最后一个 Tab 关闭后",
            hint: "固定多栏看板时可选择保留空分屏槽位，避免布局自动塌缩。",
            value: settings.emptySplitBehavior,
            options: [
              { label: "自动收起空分屏", value: "collapse" },
              { label: "保留空分屏槽位", value: "keep" },
            ],
            onValueChange: (emptySplitBehavior) =>
              update({ emptySplitBehavior }),
          })}
          {renderSwitch({
            testID: "deck-setting-auto-equalize",
            label: "分屏数量变化时自动均分宽高",
            hint: "关闭后，增删分屏会尽量保留手动拖拽调整的分屏比例。",
            value: settings.autoEqualizeSplits,
            onValueChange: (autoEqualizeSplits) =>
              update({ autoEqualizeSplits }),
          })}
        </>,
      )}

      {renderSection(
        "打开与导航",
        "deck-settings-section-navigation",
        <>
          {renderSelect({
            testID: "deck-setting-subagent-target",
            label: "点击子 Agent（Subagent）打开位置",
            hint: "选择在当前父会话所在分屏切换，或在相邻 / 新建分屏并排查看。",
            value: settings.subagentOpenTarget,
            options: [
              { label: "在父会话所在分屏打开", value: "same_split" },
              { label: "在相邻分屏并排打开", value: "adjacent_split" },
            ],
            onValueChange: (subagentOpenTarget) =>
              update({ subagentOpenTarget }),
          })}
          {renderSelect({
            testID: "deck-setting-native-join",
            label: "从原生会话点「加入 Deck」后",
            hint: "静默加入适合连续把多个会话添加到 Deck 而无需来回切换页面。",
            value: settings.nativeJoinBehavior,
            options: [
              { label: "加入并立即切换到 Deck", value: "switch" },
              { label: "静默加入（留在原会话）", value: "stay" },
            ],
            onValueChange: (nativeJoinBehavior) =>
              update({ nativeJoinBehavior }),
          })}
          {renderSelect({
            testID: "deck-setting-native-join-destination",
            label: "从原生会话加入 Deck 时的分屏位置",
            hint: "作用于原生输入框「加入 Deck」按钮与命令中心。自动模式在单屏时拆分为双栏、按工作区归拢，且横向最多扩展至 4 个分屏。",
            value: settings.nativeJoinDestination,
            options: [
              { label: "自动", value: "auto" },
              { label: "当前分屏", value: "current" },
              { label: "新分屏", value: "new" },
            ],
            onValueChange: (nativeJoinDestination) =>
              update({ nativeJoinDestination }),
          })}
          {renderSwitch({
            testID: "deck-setting-auto-browser",
            label: "自动在分屏打开工作区内置浏览器",
            hint: "仅桌面端生效。关闭后 Agent 打开的网页不再自动插入 Deck 分屏，仍可手动添加。",
            value: settings.autoOpenBrowserTabs,
            onValueChange: (autoOpenBrowserTabs) =>
              update({ autoOpenBrowserTabs }),
          })}
        </>,
      )}

      {renderSection(
        "工作区与外观",
        "deck-settings-section-appearance",
        <>
          {renderSwitch({
            testID: "deck-setting-auto-correct-agent-titles",
            label: "根据会话自动修正 Agent 标题",
            hint:
              status.status === "local"
                ? "需要支持插件设置的 Paseo 主机（0.21+）。"
                : "默认开启。每轮对话成功完成后，Deck 会额外调用 Paseo 的元数据生成模型，根据近期消息更新原会话标题。手动改名后停止。需 Paseo 0.21+。",
            disabled: status.status === "local",
            value: status.status !== "local" && settings.autoCorrectAgentTitles,
            onValueChange: (autoCorrectAgentTitles) =>
              update({ autoCorrectAgentTitles }),
          })}
          {renderSwitch({
            testID: "deck-setting-auto-title",
            label: "未命名 Workspace 自动同步首个 Agent 标题",
            hint: "关闭后不再自动改写未命名 Workspace 的标题，保留原始分支名或默认名称。",
            value: settings.autoTitleUnnamedWorkspaces,
            onValueChange: (autoTitleUnnamedWorkspaces) =>
              update({ autoTitleUnnamedWorkspaces }),
          })}
          {renderSelect({
            testID: "deck-setting-sidebar-badges",
            label: "侧栏状态计数徽章显示范围",
            hint: "控制侧栏 Paseo Deck 入口右侧汇总显示的状态计数。",
            value: settings.sidebarStatusBadges,
            options: [
              { label: "全部（待处理 / 失败 / 运行 / 未读）", value: "all" },
              { label: "仅待处理与失败", value: "alerts" },
              { label: "隐藏", value: "hidden" },
            ],
            onValueChange: (sidebarStatusBadges) =>
              update({ sidebarStatusBadges }),
          })}
        </>,
      )}

      {renderSection(
        "设备同步与数据管理",
        "deck-settings-section-sync",
        <>
          {renderSwitch({
            testID: "deck-setting-board-sync-enabled",
            label: "当前设备参与跨设备共享 Deck 分屏布局",
            hint: "仅作用于当前客户端设备。关闭后本机使用独立本地分屏布局，不收发主机共享布局。",
            value: boardSyncEnabled,
            onValueChange: (enabled) => {
              writeLocalBoardSyncEnabled(enabled);
              toast.show(
                enabled
                  ? "已开启跨设备共享 Deck 布局。"
                  : "已切换为当前设备独立布局。",
              );
            },
          })}
          {renderAction({
            testID: "deck-setting-reset-toolbar",
            label: "重置常驻插件按钮偏好",
            hint: "仅作用于当前客户端设备，恢复为默认显示前三个可用按钮。",
            actionLabel: "重置",
            onPress: () => {
              try {
                writeToolbarPreferences(host.id, null);
                toast.show("已重置常驻插件按钮偏好。", { variant: "success" });
              } catch {
                toast.error("无法重置按钮偏好，请检查本地存储权限。");
              }
            },
          })}
          {renderAction({
            testID: "deck-setting-clear-branches",
            label: "清除记住的项目默认基础分支",
            hint: "仅作用于当前客户端设备，下次新建 worktree 时将重新沿用项目自动选择。",
            actionLabel: "清除",
            onPress: () => {
              const count = clearWorkspaceBaseBranches(host.id);
              toast.show(
                count > 0
                  ? `已清除 ${count} 条默认基础分支记录。`
                  : "当前主机暂无已保存的默认基础分支。",
                { variant: "success" },
              );
            },
          })}
          {renderAction({
            testID: "deck-setting-reset-all",
            label: "恢复全部 Deck 默认设置",
            hint: "将上述主机同步偏好恢复为默认值（不影响当前设备独立布局开关）。",
            actionLabel: "恢复默认",
            onPress: () => {
              resetDeckSettings(host.id);
              toast.show("已恢复 Deck 默认设置。", { variant: "success" });
            },
          })}
        </>,
      )}
    </ScrollView>
  );
}

export function DeckSettingsModal({
  open,
  onClose,
  host,
  theme,
  layout,
}: PluginHostProps & {
  open: boolean;
  onClose(): void;
}) {
  const colors = theme.colors;
  return (
    <Modal
      visible={open}
      transparent
      animationType="none"
      onRequestClose={onClose}
    >
      <View
        style={{
          flex: 1,
          padding: layout.compact ? 12 : 32,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Pressable
          accessibilityLabel="关闭 Deck 设置"
          onPress={onClose}
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: colors.surface0,
            opacity: 0.82,
          }}
        />
        <View
          testID="deck-settings-modal"
          role="dialog"
          accessibilityLabel="Paseo Deck 设置"
          aria-modal
          style={{
            width: "100%",
            maxWidth: 760,
            height: 660,
            maxHeight: "100%",
            flexShrink: 1,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 14,
            backgroundColor: colors.surface0,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              height: 52,
              paddingHorizontal: 18,
              borderBottomWidth: 1,
              borderColor: colors.border,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text
              accessibilityRole="header"
              style={{
                fontSize: 16,
                fontWeight: "600",
                color: colors.foreground,
              }}
            >
              Paseo Deck 设置
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭设置"
              onPress={onClose}
              style={{
                width: 30,
                height: 30,
                borderRadius: 6,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name="X" size={16} color={colors.foregroundMuted} />
            </Pressable>
          </View>
          <DeckSettingsContent host={host} theme={theme} layout={layout} />
        </View>
      </View>
    </Modal>
  );
}
