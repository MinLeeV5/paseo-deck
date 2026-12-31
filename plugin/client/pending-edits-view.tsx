import { Text, Pressable, View, ScrollView } from "react-native";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import type { Pane } from "../shared/model";
export function PendingEditsView({
  items,
  selected,
  choose,
  release,
  theme,
}: {
  items: { key: string; pane: Pane }[];
  selected: string | null;
  choose: (key: string | null) => void;
  release: (key: string) => void;
  theme: PluginScreenProps["theme"];
}) {
  if (!items.length) return null;
  const c = theme.colors;
  return (
    <View
      style={{
        backgroundColor: c.surface1,
        padding: 6,
        gap: 8,
        flexDirection: "row",
        alignItems: "center",
      }}
    >
      <Text style={{ color: c.foreground, fontSize: 12 }}>
        有未保存内容 · 继续编辑
      </Text>
      <ScrollView horizontal style={{ flex: 1 }}>
        {items.map(({ key, pane }) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            onPress={() => choose(key)}
            style={{ paddingHorizontal: 8 }}
          >
            <Text
              style={{
                color: c.foreground,
                fontSize: 12,
                fontWeight: key === selected ? "700" : "400",
              }}
            >
              {pane.title}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      {selected && (
        <>
          <Pressable accessibilityRole="button" onPress={() => choose(null)}>
            <Text style={{ color: c.foreground }}>返回</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => release(selected)}
          >
            <Text style={{ color: c.foreground }}>结束编辑</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}
