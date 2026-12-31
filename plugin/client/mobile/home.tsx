import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useState, type ReactNode } from "react";
import {
  BackHandler,
  Platform,
  Pressable,
  SectionList,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import {
  HomeFilterSheet,
  SplitGlyph,
  SplitMap,
  StatusFilters,
  Tint,
} from "./home-controls";
import { mobileCardKind } from "../../shared/mobile-deck";
import type { Board, WorkspaceBinding } from "../../shared/model";
import { DeckIcon } from "../deck-icon";
import { MobileResourceIcon } from "./resource-icon";
import {
  defaultHome,
  type HomeView,
  type HomeItem,
  type HomeResult,
  type VirtualItem,
} from "./home-model";
import {
  MobileAction,
  MobileIconAction,
  MobileSheet,
  MobileMessage,
  kindLabels,
  mobileStyles as s,
  mobileTouchSize as hit,
  type MobileTheme,
} from "./ui";

// Paseo's compact header places a 48 dp back button 16 dp from the edge.
const hostBackButtonInset = 16 + 48;

type HomeProps = {
  board: Board;
  hostId: string;
  theme: MobileTheme;
  overlap: number;
  hidden: boolean;
  loading: boolean;
  canEdit: boolean;
  error?: ReactNode;
  view: HomeView;
  result: HomeResult;
  onView(value: HomeView): void;
  onAdd(groupId: string): void;
  onMore(groupId?: string): void;
  onVirtual(
    binding: WorkspaceBinding,
    row: VirtualItem,
    action: "open" | "hide",
  ): void;
  onRecovery?: () => void;
  onOpen(item: HomeItem): void;
  onActions(id: string): void;
  onReview(ids: string[]): void;
  isDirty(item: HomeItem): boolean;
};

function HomeRow({
  item,
  active,
  binding,
  first,
  last,
  dirty,
  theme,
  hostId,
  onOpen,
  onActions,
  large,
}: Pick<HomeProps, "hostId" | "theme" | "onOpen" | "onActions"> & {
  item: HomeItem;
  active: boolean;
  binding?: WorkspaceBinding;
  first: boolean;
  last: boolean;
  dirty: boolean;
  large: boolean;
}) {
  const { colors } = theme;
  const { card, identity, title } = item;
  const status = dirty
    ? "未保存"
    : card?.activity?.status === "needs_input"
      ? "待处理"
      : card?.status;
  const color =
    dirty || card?.activity?.status === "needs_input"
      ? colors.statusWarning
      : card?.activity?.status === "failed"
        ? colors.statusDanger
        : item.status === "running"
          ? colors.statusSuccess
          : colors.foregroundMuted;
  const type = card
    ? card.target.kind === "agent"
      ? ""
      : kindLabels[mobileCardKind(card)]
    : "桌面";
  const detail = [
    identity.projectName,
    identity.workspaceName,
    card?.detail || type,
    status,
  ]
    .filter(Boolean)
    .join("，");
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "stretch",
        backgroundColor: colors.surface0,
        borderWidth: 1,
        borderColor: colors.border,
        borderTopWidth: first ? 1 : 0,
        borderBottomWidth: last ? 1 : 0,
        borderTopLeftRadius: first ? 15 : 0,
        borderTopRightRadius: first ? 15 : 0,
        borderBottomLeftRadius: last ? 15 : 0,
        borderBottomRightRadius: last ? 15 : 0,
        overflow: "hidden",
      }}
    >
      {active && (
        <>
          <Tint color={colors.statusSuccess} opacity={0.065} />
          <View
            style={{
              position: "absolute",
              left: 0,
              top: "20%",
              bottom: "20%",
              width: 3,
              borderRadius: 2,
              backgroundColor: colors.statusSuccess,
            }}
          />
        </>
      )}
      {!first && (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 61,
            right: 14,
            height: 1,
            backgroundColor: colors.border,
          }}
        />
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={`打开 ${title}，${detail}`}
        testID={`mobile-card-${card ? mobileCardKind(card) : "desktop"}`}
        onPress={() => onOpen(item)}
        style={({ pressed }) => [
          s.row,
          {
            flex: 1,
            minWidth: 0,
            gap: 14,
            minHeight: 62,
            paddingVertical: 8,
            paddingLeft: 14,
            backgroundColor: pressed ? colors.surface2 : "transparent",
          },
        ]}
      >
        <MobileResourceIcon
          resource={identity}
          hostId={hostId}
          theme={theme}
          size={32}
        />
        <View
          style={[
            s.row,
            { flex: 1, minWidth: 0 },
            large && {
              flexDirection: "column",
              alignItems: "flex-start",
              gap: 2,
            },
          ]}
        >
          <View style={[s.textColumn, large && { flex: 0, width: "100%" }]}>
            <Text
              numberOfLines={large ? 2 : 1}
              style={[s.title, { color: colors.foreground }]}
            >
              {title}
            </Text>
            <Text
              numberOfLines={large ? 2 : 1}
              style={[s.caption, { color: colors.foregroundMuted }]}
            >
              {identity.projectName ? identity.projectName + " / " : ""}
              <Text style={{ fontWeight: "600" }}>
                {identity.workspaceName}
              </Text>
              {type ? " · " + type : ""}
              {binding && (item.pane.followedBy ? " · 跟随" : " · 手动保留")}
            </Text>
          </View>
          {!!status && (
            <Text
              numberOfLines={1}
              style={{
                fontSize: 12,
                fontWeight: "600",
                maxWidth: large ? "100%" : "40%",
                color,
              }}
            >
              {status}
            </Text>
          )}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}的操作`}
        testID={`mobile-more-${item.pane.id}`}
        onPress={() => onActions(item.pane.id)}
        style={({ pressed }) => ({
          width: hit,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: pressed ? colors.surface2 : "transparent",
        })}
      >
        <Icon name="Ellipsis" color={colors.foregroundMuted} size={18} />
      </Pressable>
    </View>
  );
}

export function MobileHome({
  board,
  hostId,
  theme,
  hidden,
  overlap,
  loading,
  error,
  canEdit,
  view,
  result,
  onView,
  onOpen,
  onActions,
  onAdd,
  onMore,
  onVirtual,
  onRecovery,
  onReview,
  isDirty,
}: HomeProps) {
  const { colors } = theme;
  const [sheet, setSheet] = useState<"map" | "filters" | null>(null);
  const [showHost, setShowHost] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const large = width / fontScale < 303;
  const { sections, groupId, projectId, projects, pending } = result;
  const index = board.groups.findIndex((g) => g.id === groupId);
  const title = index < 0 ? "Deck" : `分屏 ${index + 1}`;
  const scope = [
    groupId && title,
    projectId && projects.get(projectId),
    view.kind && kindLabels[view.kind],
  ]
    .filter(Boolean)
    .join(" · ");
  const searching = view.query !== null;
  const merged = !showHost && overlap > 0;
  const exitSearch = () => onView({ ...view, query: null });
  useEffect(() => {
    if (Platform.OS !== "android" || !searching || hidden || sheet) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        exitSearch();
        return true;
      },
    );
    return () => subscription.remove();
  }, [hidden, searching, sheet, view, onView]);
  const select = (id?: string) => {
    onView({ ...defaultHome, groupId: id });
    setSheet(null);
  };
  const close = () => setSheet(null);
  const add = (id = groupId ?? board.groups[0].id) => onAdd(id);
  return (
    <View
      pointerEvents="box-none"
      style={[
        s.fill,
        merged && { marginTop: -overlap },
        hidden && { display: "none" },
      ]}
    >
      {/* Keep the host-owned back button visible and tappable. Its navigation
          action is not exposed by the plugin API. */}
      <View
        testID="mobile-home-header"
        style={[
          s.row,
          {
            marginLeft: merged && !searching ? hostBackButtonInset : 0,
            paddingHorizontal: 8,
            paddingTop: merged ? 8 : 0,
            minHeight: merged ? overlap : 54,
            backgroundColor: colors.surface0,
            gap: 4,
          },
        ]}
      >
        {searching ? (
          <>
            <TextInput
              autoFocus
              testID="mobile-deck-search-input"
              accessibilityLabel="搜索 Deck"
              placeholder="搜索会话、项目、工作区"
              placeholderTextColor={colors.foregroundMuted}
              value={view.query ?? ""}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onChangeText={(query) => onView({ ...view, query })}
              onKeyPress={(e) => {
                if (e.nativeEvent.key === "Escape") exitSearch();
              }}
              style={[
                s.input,
                {
                  minHeight: hit,
                  color: colors.foreground,
                  borderColor: colors.border,
                  backgroundColor: colors.surface1,
                },
              ]}
            />
            <MobileAction
              theme={theme}
              label="取消"
              quiet
              onPress={exitSearch}
              testID="mobile-deck-search-cancel"
            />
          </>
        ) : (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${title}，查看分屏布局`}
              aria-expanded={sheet === "map"}
              testID="mobile-deck-splits"
              onPress={() => setSheet("map")}
              style={({ pressed }) => [
                s.row,
                {
                  minHeight: hit,
                  flex: 1,
                  minWidth: 0,
                  opacity: pressed ? 0.65 : 1,
                },
              ]}
            >
              {width / fontScale >= 336 && (
                <DeckIcon size={24} color={colors.foreground} />
              )}
              <Text
                numberOfLines={1}
                style={{
                  color: colors.foreground,
                  fontSize: 20,
                  fontWeight: "700",
                  flexShrink: 1,
                }}
              >
                {title}
              </Text>
              <Icon
                name="ChevronDown"
                size={15}
                color={colors.foregroundMuted}
              />
            </Pressable>
            <MobileIconAction
              theme={theme}
              icon="Search"
              label="搜索 Deck"
              testID="mobile-deck-search"
              onPress={() => onView({ ...view, query: "" })}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="添加到 Deck"
              accessibilityState={{ disabled: !canEdit }}
              disabled={!canEdit}
              onPress={() => add()}
              testID="mobile-deck-add"
              style={({ pressed }) => ({
                alignItems: "center",
                justifyContent: "center",
                height: hit,
                width: hit,
                opacity: !canEdit ? 0.45 : pressed ? 0.7 : 1,
              })}
            >
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 11,
                  backgroundColor: colors.accent,
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <Icon name="Plus" size={21} color={colors.accentForeground} />
              </View>
            </Pressable>
            <MobileIconAction
              theme={theme}
              label="更多操作"
              icon="Ellipsis"
              testID="mobile-deck-more"
              onPress={() => onMore()}
            />
          </>
        )}
      </View>
      {!searching && (
        <StatusFilters
          theme={theme}
          view={view}
          result={result}
          onView={onView}
          expanded={sheet === "filters"}
          onFilters={() => setSheet("filters")}
        />
      )}
      {error}
      {onRecovery && (
        <MobileAction
          theme={theme}
          label="有未保存内容 · 继续编辑"
          testID="mobile-recover-files"
          icon="FilePen"
          onPress={onRecovery}
        />
      )}
      <SectionList
        key={JSON.stringify([
          view.status,
          view.kind,
          groupId,
          projectId,
          searching,
        ])}
        testID="mobile-overview-list"
        sections={sections}
        style={[s.fill, { backgroundColor: colors.surface1 }]}
        contentContainerStyle={[
          s.pageInset,
          { paddingTop: 3, paddingBottom: 24 },
        ]}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item) =>
          "entry" in item ? "entry:" + item.entry.id : "pane:" + item.pane.id
        }
        ListHeaderComponent={
          <>
            {!searching && !!scope && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`清除筛选，${scope}`}
                testID="mobile-clear-filters"
                onPress={() => onView(defaultHome)}
                style={[
                  s.row,
                  {
                    paddingHorizontal: 12,
                    minHeight: hit,
                    borderRadius: 10,
                    overflow: "hidden",
                    marginTop: 5,
                  },
                ]}
              >
                <Tint color={colors.statusSuccess} />
                <Text
                  style={[s.caption, { flex: 1, color: colors.statusSuccess }]}
                >
                  {scope}
                </Text>
                <Icon name="X" size={16} color={colors.statusSuccess} />
              </Pressable>
            )}
            {view.status === "pending" && pending.length > 0 && (
              <Pressable
                accessibilityRole="button"
                testID="mobile-review"
                onPress={() => onReview(pending)}
                style={({ pressed }) => [
                  s.row,
                  {
                    minHeight: hit,
                    paddingHorizontal: 12,
                    borderRadius: 12,
                    overflow: "hidden",
                    marginTop: 8,
                    opacity: pressed ? 0.6 : 1,
                  },
                ]}
              >
                <Tint color={colors.statusSuccess} />
                <Icon name="Inbox" size={18} color={colors.statusSuccess} />
                <Text
                  style={[s.title, { flex: 1, color: colors.statusSuccess }]}
                >
                  逐个处理 {pending.length} 项
                </Text>
                <Icon
                  name="ArrowRight"
                  size={16}
                  color={colors.statusSuccess}
                />
              </Pressable>
            )}
          </>
        }
        renderSectionHeader={({ section }) => (
          <View style={[s.row, { minHeight: hit + 2 }]}>
            <Pressable
              testID={`mobile-split-${section.key}`}
              accessibilityRole="button"
              accessibilityLabel={`分屏 ${section.index + 1}，${section.count} 项${section.binding ? "，已绑定 " + section.binding.name : ""}`}
              aria-expanded={!section.folded}
              disabled={searching}
              onPress={() =>
                onView({
                  ...view,
                  folded: section.folded
                    ? view.folded.filter((id) => id !== section.key)
                    : [...view.folded, section.key],
                })
              }
              style={({ pressed }) => [
                s.row,
                { flex: 1, minHeight: hit, opacity: pressed ? 0.6 : 1 },
              ]}
            >
              <SplitGlyph board={board} id={section.key} theme={theme} />
              <Text
                numberOfLines={1}
                style={{
                  flexShrink: 1,
                  color: colors.foreground,
                  fontSize: 14,
                  fontWeight: "600",
                }}
              >
                分屏 {section.index + 1}
                {section.binding && " · 已绑定 " + section.binding.name}
              </Text>
              <View
                style={{
                  backgroundColor: colors.surface0,
                  borderColor: colors.border,
                  borderWidth: 1,
                  borderRadius: 7,
                  paddingHorizontal: 6,
                }}
              >
                <Text style={[s.caption, { color: colors.foregroundMuted }]}>
                  {section.count}
                </Text>
              </View>
              {!searching && (
                <Icon
                  name={section.folded ? "ChevronRight" : "ChevronDown"}
                  size={14}
                  color={colors.foregroundMuted}
                />
              )}
            </Pressable>
            {section.binding && !searching && (
              <MobileIconAction
                theme={theme}
                label={section.binding.name + " 的操作"}
                icon="Ellipsis"
                testID={`mobile-binding-${section.key}`}
                onPress={() => onMore(section.key)}
              />
            )}
            {canEdit && !searching && (
              <MobileIconAction
                theme={theme}
                label={`添加到分屏 ${section.index + 1}`}
                testID={`mobile-split-add-${section.key}`}
                icon="Plus"
                onPress={() => add(section.key)}
              />
            )}
          </View>
        )}
        renderSectionFooter={({ section }) =>
          section.count === 0 && !section.folded ? (
            <MobileAction
              theme={theme}
              disabled={!canEdit}
              label={
                section.binding
                  ? "添加到 " + section.binding.name
                  : "添加到空分屏"
              }
              icon="Plus"
              onPress={() => add(section.key)}
            />
          ) : null
        }
        renderItem={({ item, section, index }) =>
          "entry" in item ? (
            <View style={[s.row, { paddingHorizontal: 4 }]}>
              <View style={s.fill}>
                <MobileAction
                  theme={theme}
                  icon="ArrowUpRight"
                  testID={`mobile-${item.kind}-${item.entry.id}`}
                  label={
                    item.kind === "locate"
                      ? `${board.panes.find((p) => p.id === item.entry.paneId)?.title || "定位"} ↗ Deck ${item.number}`
                      : item.entry.reason === "device"
                        ? "仅来源设备可用 · 在原工作区打开"
                        : "在原工作区打开"
                  }
                  onPress={() => onVirtual(section.binding!, item, "open")}
                />
              </View>
              {canEdit && (
                <MobileIconAction
                  theme={theme}
                  icon="EyeOff"
                  label="在 Deck 隐藏入口"
                  onPress={() => onVirtual(section.binding!, item, "hide")}
                />
              )}
            </View>
          ) : (
            <HomeRow
              binding={section.binding}
              item={item}
              first={index === 0 || "entry" in section.data[index - 1]}
              last={
                index === section.data.length - 1 ||
                "entry" in section.data[index + 1]
              }
              theme={theme}
              active={section.activeTabId === item.pane.id}
              hostId={hostId}
              onOpen={onOpen}
              onActions={onActions}
              dirty={isDirty(item)}
              large={large}
            />
          )
        }
        ListEmptyComponent={
          !error ? (
            <View style={{ alignItems: "center", paddingTop: 26 }}>
              <MobileMessage
                theme={theme}
                text={
                  loading
                    ? "正在读取 Deck…"
                    : searching
                      ? "没有匹配的资源"
                      : !board.panes.length
                        ? "Deck 里还没有资源"
                        : scope
                          ? "当前筛选下没有资源"
                          : view.status === "pending"
                            ? "暂无待处理事项"
                            : "暂无运行中的会话"
                }
              />
              {!loading &&
                (board.panes.length || searching ? (
                  <MobileAction
                    theme={theme}
                    label={searching ? "取消搜索" : "查看全部"}
                    onPress={searching ? exitSearch : () => onView(defaultHome)}
                  />
                ) : (
                  <MobileAction
                    theme={theme}
                    primary
                    disabled={!canEdit}
                    icon="Plus"
                    label="添加已有资源"
                    onPress={() => add()}
                  />
                ))}
            </View>
          ) : null
        }
      />
      {sheet === "filters" && (
        <HomeFilterSheet
          theme={theme}
          view={view}
          board={board}
          result={result}
          onView={onView}
          onClose={close}
        />
      )}
      {sheet === "map" && (
        <MobileSheet title="桌面分屏" onClose={close} expanded={false}>
          <ScrollView
            style={s.fill}
            contentContainerStyle={[s.pageInset, { gap: 8, paddingBottom: 16 }]}
          >
            <SplitMap
              theme={theme}
              board={board}
              selected={groupId}
              onSelect={select}
            />
            {!!overlap && (
              <MobileAction
                theme={theme}
                label={showHost ? "收起 Paseo 导航栏" : "显示 Paseo 导航栏"}
                icon="PanelTop"
                testID="mobile-toggle-host"
                quiet
                onPress={() => {
                  setShowHost(!showHost);
                  close();
                }}
              />
            )}
          </ScrollView>
        </MobileSheet>
      )}
    </View>
  );
}
