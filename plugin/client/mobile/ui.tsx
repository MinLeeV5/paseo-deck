import { useRpc, type PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  AppState,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import {
  mobileProjectIconRpc,
  type MobileKind,
} from "../../shared/mobile-deck";
import { targetIcons } from "../compact-ui";
import { MobileSheetLayout } from "./sheet-layout";

export type MobileTheme = PluginScreenProps["theme"];
export const mobileKinds = ["agent", "terminal", "file", "browser"] as const;
export const kindLabels: Record<MobileKind | "all", string> = {
  all: "全部",
  agent: "Agent",
  terminal: "终端",
  file: "文件",
  browser: "浏览器",
};
export const codeFont = Platform.select({ ios: "Menlo", default: "monospace" });
export const mobileTouchSize = Platform.OS === "android" ? 48 : 44;

export function useAppActive() {
  const [active, setActive] = useState(
    AppState.currentState !== "background" &&
      AppState.currentState !== "inactive",
  );
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      setActive(state === "active"),
    );
    return () => subscription.remove();
  }, []);
  return active;
}

export const mobileStyles = StyleSheet.create({
  fill: { flex: 1, minHeight: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  textColumn: { flex: 1, minWidth: 0, gap: 3 },
  pageInset: { paddingHorizontal: 12 },
  tile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
  },
  title: { fontSize: 15, fontWeight: "600" },
  caption: { fontSize: 13, lineHeight: 18 },
  input: {
    minHeight: 48,
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 12,
    fontSize: 16,
  },
  footer: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderTopWidth: 1,
  },
});

export function MobileAction({
  theme: { colors },
  label,
  icon,
  primary = false,
  quiet = false,
  disabled = false,
  busy = false,
  testID,
  onPress,
}: {
  theme: MobileTheme;
  label: string;
  icon?: string;
  primary?: boolean;
  quiet?: boolean;
  disabled?: boolean;
  busy?: boolean;
  testID?: string;
  onPress(): void;
}) {
  const foreground = primary
    ? colors.accentForeground
    : quiet
      ? colors.foregroundMuted
      : colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      testID={testID}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        mobileStyles.row,
        {
          minHeight: mobileTouchSize,
          paddingHorizontal: quiet ? 8 : 12,
          paddingVertical: 6,
          borderRadius: 10,
          backgroundColor: primary
            ? colors.accent
            : quiet && !pressed
              ? "transparent"
              : colors.surface2,
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={foreground} />
      ) : icon ? (
        <Icon name={icon} size={16} color={foreground} />
      ) : null}
      <Text style={{ color: foreground, fontSize: 14, fontWeight: "600" }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function MobileIconAction({
  theme: { colors },
  label,
  icon,
  expanded,
  testID,
  onPress,
}: {
  theme: MobileTheme;
  label: string;
  icon: string;
  expanded?: boolean;
  testID?: string;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-expanded={expanded}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => ({
        width: mobileTouchSize,
        height: mobileTouchSize,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 10,
        backgroundColor: pressed || expanded ? colors.surface2 : "transparent",
      })}
    >
      <Icon name={icon} size={18} color={colors.foregroundMuted} />
    </Pressable>
  );
}

export function MobileMessage({
  theme,
  text,
  error = false,
}: {
  theme: MobileTheme;
  text: string;
  error?: boolean;
}) {
  return (
    <Text
      accessibilityLiveRegion={error ? "polite" : undefined}
      style={{
        color: error ? theme.colors.statusDanger : theme.colors.foregroundMuted,
        padding: 16,
        fontSize: 14,
      }}
    >
      {text}
    </Text>
  );
}

export function MobileCategories<K extends MobileKind | "all">({
  values,
  selected,
  onSelect,
  theme: { colors },
}: {
  values: readonly K[];
  selected: K;
  onSelect(value: K): void;
  theme: MobileTheme;
}) {
  return (
    <View
      accessibilityLabel="资源类型"
      style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}
    >
      {values.map((kind) => (
        <Pressable
          key={kind}
          testID={`mobile-kind-${kind}`}
          accessibilityRole="tab"
          accessibilityState={{ selected: selected === kind }}
          onPress={() => onSelect(kind)}
          style={({ pressed }) => ({
            flexGrow: 1,
            minHeight: mobileTouchSize,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 11,
            paddingHorizontal: 6,
            paddingVertical: 4,
            backgroundColor:
              selected === kind || pressed ? colors.surface2 : "transparent",
          })}
        >
          <Text
            style={{
              color:
                selected === kind ? colors.foreground : colors.foregroundMuted,
              fontSize: 13,
              fontWeight: "600",
            }}
          >
            {kindLabels[kind]}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function MobileProjectIcon({
  hostId,
  projectId,
  projectName,
  revision,
  size = 36,
  theme: { colors },
}: {
  hostId: string;
  projectId: string;
  projectName: string;
  revision?: string | null;
  size?: number;
  theme: MobileTheme;
}) {
  const fetchIcon = useRpc(mobileProjectIconRpc);
  const icon = useQuery({
    queryKey: ["deck-mobile-project-icon", hostId, projectId, revision],
    queryFn: () => fetchIcon({ projectId }),
    staleTime: 5 * 60_000,
    retry: false,
  }).data;
  return (
    <View
      accessible={false}
      testID={`mobile-project-icon-${projectId}`}
      style={{
        width: size,
        height: size,
        borderRadius: size / 3.4,
        backgroundColor: colors.surface2,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {icon && "uri" in icon ? (
        <Image
          source={{ uri: icon.uri }}
          style={{ width: size, height: size }}
          resizeMode="contain"
        />
      ) : icon && "svg" in icon ? (
        <Icon
          icon={{ svg: icon.svg }}
          size={size - 6}
          color={colors.foreground}
        />
      ) : (
        <Text
          style={{
            color: colors.accent,
            fontSize: Math.round(size * 0.52),
            fontWeight: "700",
          }}
        >
          {Array.from(
            projectName.split("/").at(-1) ?? projectName,
          )[0]?.toUpperCase() || "?"}
        </Text>
      )}
    </View>
  );
}

export function SourceLine({
  projectName,
  workspaceName,
  detail,
  theme: { colors },
}: {
  projectName: string;
  workspaceName: string;
  detail?: string;
  theme: MobileTheme;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", gap: 4 }}>
      <Text
        numberOfLines={1}
        style={[
          mobileStyles.caption,
          { maxWidth: "42%", color: colors.foregroundMuted },
        ]}
      >
        {projectName}
      </Text>
      <Text
        numberOfLines={1}
        style={[
          mobileStyles.caption,
          { flex: 1, minWidth: 0, color: colors.foregroundMuted },
        ]}
      >
        /{" "}
        <Text style={{ color: colors.foreground, fontWeight: "600" }}>
          {workspaceName}
        </Text>
        {detail ? ` · ${detail}` : ""}
      </Text>
    </View>
  );
}

export function KindIcon({
  kind,
  theme,
}: {
  kind: MobileKind;
  theme: MobileTheme;
}) {
  return (
    <Icon
      name={targetIcons[kind]}
      size={15}
      color={theme.colors.foregroundMuted}
    />
  );
}

export function MobileSheet({
  title,
  icon,
  children,
  onClose,
  layout,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  onClose(): void;
  layout?: "resource" | "picker";
}) {
  const { height } = useWindowDimensions();
  return (
    <MobileSheetLayout.Provider value={layout ?? null}>
      <Modal
        open
        title={title}
        icon={icon}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <Modal.Content
          style={mobileStyles.fill}
          contentContainerStyle={{
            height:
              Platform.OS === "web" ? undefined : Math.round(height * 0.8),
            padding: 0,
            gap: 0,
          }}
          scrollable={false}
        >
          {layout === "resource" ? (
            <View
              style={mobileStyles.fill}
              role="region"
              aria-label={title}
              testID="mobile-resource-drawer"
            >
              {children}
            </View>
          ) : (
            children
          )}
        </Modal.Content>
      </Modal>
    </MobileSheetLayout.Provider>
  );
}
