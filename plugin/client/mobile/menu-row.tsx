import type { ReactElement } from "react";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import { mobileStyles as s, mobileTouchSize, type MobileTheme } from "./ui";

export function MenuRow({
  theme: { colors },
  label,
  detail,
  icon,
  onPress,
  testID,
  selected,
  disabled,
  destructive,
  sub,
}: {
  theme: MobileTheme;
  label: string;
  detail?: string;
  icon: string | ReactElement;
  testID?: string;
  selected?: boolean;
  disabled?: boolean;
  destructive?: boolean;
  sub?: boolean;
  onPress(): void;
}) {
  const color = destructive
    ? colors.statusDanger
    : selected
      ? colors.statusSuccess
      : colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[label, detail].filter(Boolean).join("，")}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        s.row,
        {
          minHeight: mobileTouchSize,
          paddingHorizontal: 10,
          paddingVertical: 7,
          gap: 12,
          borderRadius: 10,
          backgroundColor: pressed ? colors.surface2 : "transparent",
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      {typeof icon === "string" ? (
        <Icon
          name={icon}
          size={18}
          color={destructive || selected ? color : colors.foregroundMuted}
        />
      ) : (
        icon
      )}
      <View style={s.textColumn}>
        <Text
          numberOfLines={2}
          style={{ fontSize: 15, color, fontWeight: selected ? "600" : "400" }}
        >
          {label}
        </Text>
        {!!detail && (
          <Text
            numberOfLines={2}
            style={[s.caption, { color: colors.foregroundMuted }]}
          >
            {detail}
          </Text>
        )}
      </View>
      {(selected || sub) && (
        <Icon
          name={selected ? "Check" : "ChevronRight"}
          size={16}
          color={selected ? color : colors.foregroundMuted}
        />
      )}
    </Pressable>
  );
}
