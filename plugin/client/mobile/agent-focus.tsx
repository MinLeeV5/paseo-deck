import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Platform,
  Pressable,
  Text,
  View,
  useWindowDimensions,
  type ScrollView as NativeScrollView,
} from "react-native";
import { MobileResourceIcon } from "./resource-icon";
import type { CardDetails } from "./data";
import { agentPageAtRest, compactHeaderOverlap } from "./agent-navigation";
import {
  MobileIconAction,
  mobileStyles as s,
  mobileTouchSize,
  type MobileTheme,
} from "./ui";

// Measure the unmoved Deck body. Staying in the surface keeps the host's
// attachment, model and approval sheets above the conversation.
export function useAgentHeader(compact: boolean) {
  const anchor = useRef<View>(null);
  const [overlap, setOverlap] = useState(0);
  const { fontScale, width, height } = useWindowDimensions();
  const measure = useCallback(() => {
    if (!compact) return;
    anchor.current?.measureInWindow((_x, y) => {
      setOverlap(compactHeaderOverlap(y, fontScale));
    });
  }, [compact, fontScale]);
  useLayoutEffect(measure, [measure, width, height]);
  return { anchor, measure, overlap: compact ? overlap : 0 };
}

type AgentIdentity = {
  card: CardDetails;
  hostId: string;
  theme: MobileTheme;
};

export function AgentHeader({
  card,
  hostId,
  index,
  count,
  theme,
  onClose,
  onSwitch,
  onActions,
  onBack,
  review,
}: AgentIdentity & {
  index: number;
  count: number;
  onClose(): void;
  onSwitch(): void;
  onActions(): void;
  onBack?: () => void;
  review?: { last: boolean; next(): void };
}) {
  const { colors } = theme;
  const { title, projectName, workspaceName, detail, status } = card;
  const identity = [projectName, workspaceName, detail, status]
    .filter(Boolean)
    .join("，");
  const position = index < 0 ? "" : `${index + 1} / ${count}`;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 4,
        borderBottomWidth: 1,
        borderColor: colors.border,
      }}
      testID="mobile-agent-header"
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${onBack ? "返回" : "返回 Deck 总览"}，${identity}`}
        testID="mobile-resource-close"
        onPress={onBack ?? onClose}
        style={({ pressed }) => ({
          width: mobileTouchSize,
          height: mobileTouchSize,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <MobileResourceIcon
          resource={card}
          hostId={hostId}
          theme={theme}
          size={28}
        />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`切换 Agent，${title} ${position}`}
        testID="mobile-agent-switcher"
        onPress={onSwitch}
        style={({ pressed }) => [
          s.row,
          {
            flex: 1,
            minWidth: 0,
            minHeight: mobileTouchSize,
            paddingHorizontal: 6,
            borderRadius: 10,
            backgroundColor: pressed ? colors.surface2 : "transparent",
          },
        ]}
      >
        <Text
          numberOfLines={1}
          style={[s.title, { color: colors.foreground, flexShrink: 1 }]}
        >
          {title}
        </Text>
        <Icon name="ChevronDown" color={colors.foregroundMuted} size={15} />
        {!review && (
          <Text
            numberOfLines={1}
            style={[
              s.caption,
              { color: colors.foregroundMuted, marginLeft: "auto" },
            ]}
          >
            {position}
          </Text>
        )}
      </Pressable>
      {review && (
        <Pressable
          accessibilityRole="button"
          testID="mobile-next-review"
          onPress={review.next}
          style={({ pressed }) => [
            s.row,
            {
              minHeight: mobileTouchSize,
              minWidth: mobileTouchSize,
              paddingHorizontal: 4,
              opacity: pressed ? 0.6 : 1,
            },
          ]}
        >
          <Text
            style={[
              s.caption,
              { fontWeight: "600", color: colors.statusSuccess },
            ]}
          >
            {review.last ? "回总览" : "下一项"}
          </Text>
          <Icon name="ChevronRight" size={15} color={colors.statusSuccess} />
        </Pressable>
      )}
      <MobileIconAction
        theme={theme}
        icon="Ellipsis"
        label="更多操作"
        testID="mobile-card-actions"
        onPress={onActions}
      />
    </View>
  );
}

export function AgentPager({
  tabs,
  index,
  renderPage,
  onSelect,
}: {
  tabs: readonly string[];
  index: number;
  renderPage(id: string, active: boolean): ReactNode;
  onSelect(id: string): void;
}) {
  const [width, setWidth] = useState(0);
  const ref = useRef<NativeScrollView>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const offset = useRef(0);
  const reset = useCallback(() => {
    offset.current = index * width;
    ref.current?.scrollTo({ x: offset.current, animated: false });
  }, [index, width]);

  useLayoutEffect(() => {
    held.current = false;
    reset();
    return () => clearTimeout(timer.current);
  }, [reset]);

  function settle(x: number) {
    const page = agentPageAtRest(x, width, index, tabs.length);
    if (page !== null) onSelect(tabs[page]);
  }

  // RN Web uses native CSS scroll snapping, with no momentum-end callback.
  function settleWeb() {
    clearTimeout(timer.current);
    if (!held.current)
      timer.current = setTimeout(() => settle(offset.current), 85);
  }
  function release() {
    held.current = false;
    settleWeb();
  }
  return (
    <View
      style={s.fill}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      {width > 0 && (
        <ScrollView
          horizontal
          pagingEnabled
          directionalLockEnabled
          nestedScrollEnabled
          disableIntervalMomentum
          bounces={false}
          overScrollMode="never"
          removeClippedSubviews={false}
          testID="mobile-agent-pager"
          ref={ref}
          style={s.fill}
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentOffset={{ x: index * width, y: 0 }}
          onContentSizeChange={reset}
          onMomentumScrollEnd={(event) =>
            settle(event.nativeEvent.contentOffset.x)
          }
          {...(Platform.OS === "web" && {
            scrollEventThrottle: 16,
            onTouchStart: () => {
              held.current = true;
              clearTimeout(timer.current);
            },
            onTouchEnd: release,
            onTouchCancel: release,
            onScroll: (event) => {
              offset.current = event.nativeEvent.contentOffset.x;
              settleWeb();
            },
          })}
        >
          {tabs.map((id, i) => (
            <View
              key={id}
              style={{ width, minHeight: 0, justifyContent: "center" }}
              pointerEvents={i === index ? "auto" : "none"}
              accessibilityElementsHidden={i !== index}
              importantForAccessibility={
                i === index ? "auto" : "no-hide-descendants"
              }
            >
              {/* Stable page offsets prevent a second snap after a swipe.
                  Only immediate neighbours need a read-only preview. */}
              {Math.abs(i - index) <= 1 && renderPage(id, i === index)}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}
