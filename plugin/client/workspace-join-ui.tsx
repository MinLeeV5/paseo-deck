import { useEffect, useState } from "react";
import { Pressable, Text, View, ScrollView } from "react-native";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import type { JoinRequest } from "./workspace-join";
import type { WorkspacePreview } from "./workspace-follow";
import { workspaceFor } from "./board-state";
import { onPickerKeys } from "./web";

export function WorkspaceJoinDialog({
  hostId,
  theme,
  request,
  onDone,
}: {
  hostId: string;
  theme: PluginScreenProps["theme"];
  request: JoinRequest;
  onDone: (group?: string) => void;
}) {
  const [item, setItem] = useState<WorkspacePreview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [move, setMove] = useState(false);
  const [attempt, retry] = useState(0);
  const c = theme.colors;
  useEffect(() => {
    let active = true;
    setItem(undefined);
    setError("");
    setMove(false);
    void Promise.resolve()
      .then(() =>
        workspaceFor(hostId).prepare(
          request.workspaceId,
          request.name,
          request.focus,
        ),
      )
      .then((result) => {
        if (!active) return;
        if (result.preview.kind === "locate") onDone(result.preview.groupId);
        else setItem(result);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [request, hostId, attempt, onDone]);
  useEffect(
    () =>
      onPickerKeys(
        () => false,
        () => {
          if (!busy) onDone();
        },
      ),
    [busy, onDone],
  );
  const confirm = async () => {
    if (!item || busy) return;
    setBusy(true);
    try {
      onDone(await workspaceFor(hostId).confirm(item, move));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setItem(undefined);
    } finally {
      setBusy(false);
    }
  };
  const p = item?.preview;
  const count = move ? (p?.movable.length ?? 0) : 0;
  const button = (label: string, press: () => void, primary = false) => (
    <Pressable
      accessibilityRole="button"
      testID={primary ? "deck-join-confirm" : "deck-join-cancel"}
      onPress={press}
      disabled={busy}
      style={{
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 6,
        backgroundColor: primary ? c.foreground : c.surface1,
      }}
    >
      <Text
        style={{
          fontSize: 13,
          fontWeight: "600",
          color: primary ? c.surface0 : c.foreground,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 1600,
        backgroundColor: "rgba(0,0,0,0.32)",
        alignItems: "center",
        justifyContent: "center",
        padding: 14,
      }}
      accessibilityViewIsModal
    >
      <View
        testID="deck-workspace-preview"
        style={{
          width: "100%",
          maxWidth: 432,
          maxHeight: "92%",
          borderRadius: 12,
          padding: 20,
          gap: 14,
          backgroundColor: c.surface0,
          borderColor: c.border,
          borderWidth: 1,
        }}
      >
        <Text style={{ fontSize: 16, fontWeight: "600", color: c.foreground }}>
          将整个工作区加入 Deck
        </Text>
        <Text style={{ fontSize: 14, color: c.foreground }}>
          {request.name}
          {p ? "  →  Deck " + (p.index + 1) : ""}
        </Text>
        {p ? (
          <ScrollView contentContainerStyle={{ gap: 12 }}>
            <Text style={{ color: c.foreground, fontSize: 13 }}>
              {p.items.length} 个已打开标签 · {p.added} 个新增
              {count ? " · " + count + " 个移入" : ""} ·{" "}
              {p.items.length - p.added - p.placeholders - count} 个定位 ·{" "}
              {p.placeholders} 个占位
            </Text>
            {p.movable.length > 0 && (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: move }}
                disabled={busy}
                testID="deck-join-move"
                onPress={() => setMove(!move)}
                style={{
                  flexDirection: "row",
                  gap: 8,
                  alignItems: "center",
                  paddingVertical: 5,
                }}
              >
                <Text style={{ color: c.foreground, fontSize: 16 }}>
                  {move ? "☑" : "☐"}
                </Text>
                <Text
                  style={{ flexShrink: 1, color: c.foreground, fontSize: 13 }}
                >
                  将这个工作区已打开的独立标签一起移入
                </Text>
              </Pressable>
            )}
            {p.items.map((it, i) => {
              const match = p.matches[i];
              const label = match
                ? move && p.movable.includes(match.id)
                  ? "移入"
                  : "定位到 Deck " + p.locations[i]
                : it.reason === "device"
                  ? "仅来源设备可用"
                  : it.reason
                    ? "在原工作区打开"
                    : "新增";
              return (
                <View
                  key={it.id}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{ flex: 1, fontSize: 12, color: c.foreground }}
                  >
                    {it.pane?.title ?? "无法还原的标签"}
                  </Text>
                  <Text style={{ fontSize: 12, color: c.foregroundMuted }}>
                    {label}
                  </Text>
                </View>
              );
            })}
            <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
              独立分屏会跟随本设备上打开的标签。关闭跟随标签只会在 Deck
              中隐藏它。
            </Text>
          </ScrollView>
        ) : (
          <Text style={{ color: c.foregroundMuted }}>
            {error || "正在读取工作区…"}
          </Text>
        )}
        <View
          style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10 }}
        >
          {button("取消", () => onDone())}
          {error
            ? button("重新读取", () => retry((a) => a + 1), true)
            : p
              ? button(busy ? "正在加入…" : "加入 Deck", confirm, true)
              : null}
        </View>
      </View>
    </View>
  );
}
