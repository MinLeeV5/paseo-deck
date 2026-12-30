import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Pressable, Text, View } from "react-native";
import { stripLabel, type StripItem } from "../shared/workspace-strip";
type Theme = PluginScreenProps["theme"];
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
