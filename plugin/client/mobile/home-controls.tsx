import { ScrollView } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, View, Text, useWindowDimensions } from "react-native";
import { boardGeometry } from "../../shared/layout";
import type { Board } from "../../shared/model";
import {
  defaultHome,
  type HomeFilters,
  type HomeStatus,
  type HomeView,
  type HomeResult,
} from "./home-model";
import {
  MobileAction,
  MobileIconAction,
  MobileSheet,
  kindLabels,
  mobileKinds,
  mobileStyles as s,
  mobileTouchSize as hit,
  type MobileTheme,
} from "./ui";

type FilterProps = {
  theme: MobileTheme;
  view: HomeView;
  result: HomeResult;
  onView(value: HomeView): void;
};

const statuses = { all: "全部", pending: "待处理", running: "运行中" } as const;

export function Tint({
  color,
  opacity = 0.1,
}: {
  color: string;
  opacity?: number;
}) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        bottom: 0,
        right: 0,
        backgroundColor: color,
        opacity,
      }}
    />
  );
}

export function SplitGlyph({
  board,
  id,
  theme: { colors },
}: {
  board: Board;
  id: string;
  theme: MobileTheme;
}) {
  const { rects } = boardGeometry(board, 21, 16);
  return (
    <View aria-hidden style={{ width: 21, height: 16 }}>
      {Array.from(rects, ([key, r]) => (
        <View
          key={key}
          style={{
            position: "absolute",
            left: r.left,
            top: r.top,
            width: Math.max(1, r.width - 1.5),
            height: Math.max(1, r.height - 1.5),
            borderRadius: 2,
            backgroundColor:
              key === id ? colors.statusSuccess : colors.foregroundMuted,
            opacity: key === id ? 1 : 0.3,
          }}
        />
      ))}
    </View>
  );
}

export function SplitMap({
  board,
  theme,
  selected,
  onSelect,
}: {
  board: Board;
  theme: MobileTheme;
  selected?: string;
  onSelect(id?: string): void;
}) {
  const { colors } = theme;
  const [width, setWidth] = useState(0);
  const height = Math.min(272, Math.max(104, board.groups.length * 48));
  const { rects } = boardGeometry(board, width, height);
  // A narrow desktop column can be smaller than a finger on mobile. Keep a
  // numbered list of full-size targets in that case, next to the scaled map.
  const dense = Array.from(rects.values()).some(
    (r) => r.width < hit + 6 || r.height < hit + 6,
  );
  return (
    <>
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{ height, marginBottom: 8 }}
        testID="mobile-split-layout"
      >
        {width > 0 &&
          board.groups.map((group, i) => {
            const r = rects.get(group.id)!;
            const active = group.id === selected;
            const large = r.width > 105 && r.height > 60;
            return (
              <Pressable
                key={group.id}
                disabled={dense}
                accessible={!dense}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`分屏 ${i + 1}，${group.tabIds.length} 项${group.binding ? "，已绑定 " + group.binding.name : ""}`}
                testID={`mobile-map-${group.id}`}
                onPress={() => onSelect(group.id)}
                style={({ pressed }) => ({
                  position: "absolute",
                  left: r.left + 2,
                  top: r.top,
                  width: Math.max(0, r.width - 4),
                  height: Math.max(0, r.height - 4),
                  borderWidth: 1,
                  borderColor: active ? colors.statusSuccess : colors.border,
                  backgroundColor: pressed ? colors.surface2 : colors.surface1,
                  borderRadius: 10,
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                })}
              >
                {active && <Tint color={colors.statusSuccess} />}
                {r.width >= 20 && r.height >= 20 && (
                  <Text
                    numberOfLines={1}
                    style={{
                      fontWeight: "600",
                      fontSize: 14,
                      color: active ? colors.statusSuccess : colors.foreground,
                    }}
                  >
                    {large ? "分屏 " : ""}
                    {i + 1}
                  </Text>
                )}
                {large && (
                  <Text
                    numberOfLines={1}
                    style={[s.caption, { color: colors.foregroundMuted }]}
                  >
                    {group.binding
                      ? "已绑定 " + group.binding.name
                      : group.tabIds.length + " 项"}
                  </Text>
                )}
              </Pressable>
            );
          })}
      </View>
      {dense &&
        board.groups.map((g, i) => (
          <MobileAction
            key={g.id}
            theme={theme}
            label={`分屏 ${i + 1} · ${g.tabIds.length} 项${g.binding ? " · 已绑定 " + g.binding.name : ""}`}
            icon={g.id === selected ? "Check" : undefined}
            onPress={() => onSelect(g.id)}
          />
        ))}
      <MobileAction
        theme={theme}
        label="所有分屏"
        icon="Layers"
        testID="mobile-all-splits"
        onPress={() => onSelect()}
      />
    </>
  );
}

function FilterChoices<T extends string>({
  label,
  choices,
  value,
  onChange,
  theme: { colors },
}: {
  label: string;
  choices: readonly (readonly [T, string])[];
  value?: T;
  onChange(id?: T): void;
  theme: MobileTheme;
}) {
  const options: readonly (readonly [T | undefined, string])[] = [
    [undefined, "全部"],
    ...choices,
  ];
  return (
    <View
      style={{ gap: 7, paddingBottom: 16 }}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
    >
      <Text
        style={[
          s.caption,
          { fontWeight: "600", color: colors.foregroundMuted },
        ]}
      >
        {label}
      </Text>
      <View style={[s.row, { flexWrap: "wrap", gap: 6 }]}>
        {options.map(([key, title]) => {
          const selected = value === key;
          return (
            <Pressable
              key={key ?? ""}
              accessibilityRole="radio"
              accessibilityLabel={title}
              accessibilityState={{ checked: selected }}
              testID={`mobile-filter-${label}-${key ?? "all"}`}
              onPress={() => onChange(key)}
              style={({ pressed }) => ({
                minHeight: hit,
                minWidth: hit,
                maxWidth: "100%",
                justifyContent: "center",
                alignItems: "center",
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 10,
                overflow: "hidden",
                borderWidth: 1,
                borderColor: selected ? colors.statusSuccess : "transparent",
                backgroundColor: pressed ? colors.surface2 : colors.surface1,
              })}
            >
              {selected && <Tint color={colors.statusSuccess} />}
              <Text
                numberOfLines={2}
                style={{
                  fontSize: 14,
                  color: selected ? colors.statusSuccess : colors.foreground,
                  fontWeight: selected ? "600" : "400",
                }}
              >
                {title}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function HomeFilterSheet({
  board,
  view,
  result,
  theme,
  onView,
  onClose,
}: FilterProps & { board: Board; onClose(): void }) {
  const [filters, set] = useState<HomeFilters>({
    projectId: result.projectId,
    groupId: result.groupId,
    kind: view.kind,
  });
  const apply = (value: HomeView) => {
    onView(value);
    onClose();
  };
  return (
    <MobileSheet title="筛选资源" onClose={onClose} expanded={false}>
      <ScrollView style={s.fill} contentContainerStyle={s.pageInset}>
        {board.groups.length > 1 && (
          <FilterChoices
            theme={theme}
            label="分屏"
            choices={board.groups.map(
              (g, i) => [g.id, `分屏 ${i + 1}`] as const,
            )}
            value={filters.groupId}
            onChange={(groupId) => set({ ...filters, groupId })}
          />
        )}
        {result.projects.size > 0 && (
          <FilterChoices
            theme={theme}
            label="项目"
            choices={Array.from(result.projects)}
            value={filters.projectId}
            onChange={(projectId) => set({ ...filters, projectId })}
          />
        )}
        <FilterChoices
          theme={theme}
          label="类型"
          choices={mobileKinds.map((k) => [k, kindLabels[k]] as const)}
          value={filters.kind}
          onChange={(kind) => set({ ...filters, kind })}
        />
      </ScrollView>
      <View style={[s.footer, { borderColor: theme.colors.border }]}>
        <MobileAction
          theme={theme}
          label="重置"
          quiet
          onPress={() => apply(defaultHome)}
        />
        <MobileAction
          theme={theme}
          label="查看结果"
          primary
          testID="mobile-apply-filters"
          onPress={() =>
            apply({
              ...defaultHome,
              ...filters,
              status:
                filters.kind && filters.kind !== "agent" ? "all" : view.status,
            })
          }
        />
      </View>
    </MobileSheet>
  );
}

export function StatusFilters({
  theme,
  view,
  onView,
  result,
  expanded,
  onFilters,
}: FilterProps & { expanded: boolean; onFilters(): void }) {
  const { colors } = theme;
  const { counts } = result;
  const { width, fontScale } = useWindowDimensions();
  // Keep a single row while all three labels and their counts fit.
  const wrapTabs =
    (width - 40 - hit) / 3 <
    (50 + String(counts.all).length * 8) * fontScale + 4;
  return (
    <View
      style={[
        s.row,
        s.pageInset,
        {
          paddingBottom: 5,
          borderBottomWidth: 1,
          borderColor: colors.border,
          gap: 4,
          backgroundColor: colors.surface0,
          flexWrap: "wrap",
        },
      ]}
    >
      {(Object.keys(statuses) as HomeStatus[]).map((status) => {
        const selected = status === view.status;
        const color = selected ? colors.statusSuccess : colors.foregroundMuted;
        return (
          <Pressable
            key={status}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={`${statuses[status]}，${counts[status]} 项`}
            testID={`mobile-status-${status}`}
            onPress={() => onView({ ...view, status, folded: [] })}
            style={{
              flexGrow: 1,
              flexBasis: wrapTabs ? "40%" : 0,
              minWidth: hit,
              minHeight: hit,
              justifyContent: "center",
            }}
          >
            {({ pressed }) => (
              <View
                style={[
                  s.row,
                  {
                    alignSelf: "stretch",
                    justifyContent: "center",
                    gap: 4,
                    minHeight: 34,
                    paddingVertical: 5,
                    overflow: "hidden",
                    borderRadius: 10,
                  },
                ]}
              >
                {(selected || pressed) && (
                  <Tint
                    color={
                      selected ? colors.statusSuccess : colors.foregroundMuted
                    }
                    opacity={pressed ? 0.18 : 0.11}
                  />
                )}
                <Text
                  style={{
                    color,
                    fontWeight: "600",
                    fontSize: 14,
                    flexShrink: 1,
                  }}
                >
                  {statuses[status]}
                </Text>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "600",
                    color:
                      status === "pending" && counts.pending
                        ? colors.statusWarning
                        : color,
                  }}
                >
                  {counts[status]}
                </Text>
              </View>
            )}
          </Pressable>
        );
      })}
      <View
        style={{
          borderLeftWidth: 1,
          borderColor: colors.border,
          height: 18,
        }}
      />
      <MobileIconAction
        theme={theme}
        icon="SlidersHorizontal"
        label="筛选资源"
        expanded={expanded}
        onPress={onFilters}
        testID="mobile-deck-filter"
      />
    </View>
  );
}
