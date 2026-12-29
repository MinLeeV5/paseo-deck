import { Icon } from "@getpaseo/plugin/client/ui";
import { ActivityIndicator, Text, View } from "react-native";
import { targetIcons } from "../compact-ui";
import type { CardDetails } from "./data";
import { providerIconFor } from "../provider-icons";
import { MobileProjectIcon, type MobileTheme } from "./ui";

type ResourceIdentity = {
  projectId: string;
  projectName: string;
  revision?: string | null;
  workspaceName: string;
  target?: { kind: keyof typeof targetIcons; preview?: boolean };
  detail?: string;
  activity?: CardDetails["activity"];
};

export function MobileResourceIcon({
  resource,
  hostId,
  theme,
  size = 30,
}: {
  resource: ResourceIdentity;
  hostId: string;
  theme: MobileTheme;
  size?: number;
}) {
  const { colors } = theme;
  const { workspaceName, detail, target, activity } = resource;
  const statusBucket =
    activity?.status ?? (activity?.group === "background" ? "waiting" : null);
  const kind =
    target?.kind === "file" && target.preview ? "browser" : target?.kind;
  const icon =
    kind === "agent"
      ? detail && providerIconFor(detail)
      : kind && targetIcons[kind];
  const initial =
    Array.from(workspaceName.trim())[0]?.toLocaleUpperCase() || "?";
  const badge = {
    position: "absolute",
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface0,
    alignItems: "center",
    justifyContent: "center",
  } as const;
  return (
    <View
      pointerEvents="none"
      aria-hidden
      testID="mobile-resource-icon"
      style={{ width: size, height: size, flexShrink: 0 }}
    >
      <MobileProjectIcon
        key={resource.projectId}
        {...resource}
        hostId={hostId}
        theme={theme}
        size={size}
      />
      <View
        testID="mobile-workspace-initial"
        style={[badge, { top: -4, left: -4 }]}
      >
        <Text
          allowFontScaling={false}
          numberOfLines={1}
          style={{
            fontWeight: "700",
            color: colors.foreground,
            fontSize: 10,
            lineHeight: 12,
            includeFontPadding: false,
          }}
        >
          {initial}
        </Text>
      </View>
      {icon ? (
        <View
          testID={
            kind === "agent" ? "mobile-provider-icon" : "mobile-resource-kind"
          }
          style={[badge, { left: -4, bottom: -4 }]}
        >
          <Icon icon={icon} size={11} color={colors.foreground} />
        </View>
      ) : null}
      {statusBucket && (
        <View
          testID={`mobile-resource-status-${statusBucket}`}
          style={[badge, { bottom: -4, right: -4, borderWidth: 0 }]}
        >
          {statusBucket === "running" ? (
            <ActivityIndicator
              size="small"
              color={colors.foreground}
              style={{ transform: [{ scale: 0.58 }] }}
            />
          ) : statusBucket === "waiting" ? (
            <Icon name="Clock" size={11} color={colors.foregroundMuted} />
          ) : statusBucket === "needs_input" ? (
            <Icon name="CircleAlert" size={13} color={colors.statusWarning} />
          ) : (
            <View
              style={{
                width: 9,
                height: 9,
                borderRadius: 5,
                backgroundColor:
                  statusBucket === "failed"
                    ? colors.statusDanger
                    : colors.statusSuccess,
              }}
            />
          )}
        </View>
      )}
    </View>
  );
}
