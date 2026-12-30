import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Pressable, Text, View } from "react-native";
import { WorkspaceIcon } from "./workspace-icon";
import type { NativeBridge } from "./native-types";
import type { WorkspaceBinding } from "../shared/model";
import { useWorkspaceFailure, workspaceFor } from "./board-state";
import { stripLabel, type StripItem } from "../shared/workspace-strip";
type Theme = PluginScreenProps["theme"];
export function BindingLabel({
  hostId,
  binding,
  bridge,
  theme,
  open,
  width,
}: {
  hostId: string;
  binding: WorkspaceBinding;
  bridge: NativeBridge;
  theme: Theme;
  open: () => void;
  width: number;
}) {
  const failed = useWorkspaceFailure(hostId, binding.id);
  const c = theme.colors;
  const title = binding.name + " · 已绑定工作区";
  return (
    <Pressable
      testID={"deck-binding-" + binding.id}
      accessibilityRole="button"
      accessibilityLabel={title}
      {...{ title }}
      onPress={failed ? () => workspaceFor(hostId).retry(binding.id) : open}
      style={{
        flexDirection: "row",
        gap: 5,
        alignItems: "center",
        maxWidth: Math.max(54, Math.min(182, width * 0.32)),
        paddingHorizontal: 6,
        height: 24,
        borderRightWidth: 1,
        borderColor: c.border,
      }}
    >
      <WorkspaceIcon
        bridge={bridge}
        workspaceId={binding.workspaceId}
        label={binding.name}
      />
      <Text
        numberOfLines={1}
        style={{
          flexShrink: 1,
          color: c.foreground,
          fontSize: 12,
          fontWeight: "600",
        }}
      >
        {failed ? "无法更新 · 重试" : binding.name}
      </Text>
      <Text style={{ color: c.foregroundMuted, fontSize: 10 }}>已绑定</Text>
    </Pressable>
  );
}
export function VirtualTab({
  row,
  theme,
  open,
  hide,
}: {
  row: Exclude<StripItem, { kind: "tab" }>;
  theme: Theme;
  open: () => void;
  hide: () => void;
}) {
  const c = theme.colors;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        borderColor: c.border,
        borderWidth: 1,
        borderRadius: 5,
        paddingHorizontal: 4,
        gap: 5,
      }}
    >
      <Pressable
        accessibilityRole="button"
        onPress={open}
        testID={"deck-entry-" + row.entry.id}
        style={{ padding: 4 }}
      >
        <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
          {stripLabel(row)}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="在 Deck 隐藏"
        onPress={hide}
        style={{ padding: 4 }}
      >
        <Text style={{ color: c.foregroundMuted }}>×</Text>
      </Pressable>
    </View>
  );
}
