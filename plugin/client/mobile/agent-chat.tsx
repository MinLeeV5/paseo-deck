import { usePaseo } from "@getpaseo/plugin/client";
import { Markdown, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import {
  keepPreviousData,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { type ScrollView as NativeScrollView, Text, View } from "react-native";
import {
  MobileAction,
  MobileMessage,
  mobileStyles as s,
  mobileTouchSize,
  useAppActive,
  type MobileTheme,
} from "./ui";

type AgentDraft = { text: string; messageId?: string };

type AgentHandle = ReturnType<ReturnType<typeof usePaseo>["agents"]["ref"]>;
const pageSize = 60;
const historyLimit = 240;
const draftScope = "deck-mobile-chat-draft";

function useChatHistory(agent: AgentHandle, hostId: string, limit: number) {
  const active = useAppActive();
  const [observing, setObserving] = useState(false);
  const available = typeof agent.timeline?.refetch === "function";
  const history = useQuery({
    queryKey: ["deck-mobile-chat", hostId, agent.id, limit],
    enabled: active && available,
    queryFn: async () => {
      const page = await agent.timeline.refetch({
        direction: "tail",
        projection: "projected",
        limit,
      });
      if (page.error) throw new Error(page.error);
      if (!page.agent) await agent.refresh();
      const entries = page.entries.filter(
        ({ item }) =>
          item.type === "assistant_message" ||
          item.type === "user_message" ||
          item.type === "error",
      );
      return {
        agent: page.agent ?? agent.current(),
        entries,
        epoch: page.epoch,
        hasOlder: page.hasOlder,
      };
    },
    placeholderData: keepPreviousData,
    refetchInterval: (query) => {
      const status = query.state.data?.agent?.status;
      return active &&
        (!observing || status === "running" || status === "initializing")
        ? 1800
        : false;
    },
    retry: false,
  });
  const { refetch } = history;

  useEffect(() => {
    setObserving(false);
    if (!active || !available || typeof agent.timeline.subscribe !== "function")
      return;

    let closed = false;
    let pending = false;
    let refreshing = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function scheduleRefresh() {
      pending = true;
      if (closed || timer || refreshing) return;
      // Use the daemon's projection for stream chunks and rewinds. Fetch at most
      // once per interval and again if a change arrived during the active read.
      timer = setTimeout(() => {
        timer = undefined;
        pending = false;
        refreshing = true;
        void refetch({ cancelRefetch: false }).finally(() => {
          refreshing = false;
          if (pending) scheduleRefresh();
        });
      }, 180);
    }

    const unsubscribe = agent.timeline.subscribe(({ event }) => {
      if (closed) return;
      if (event.type === "error") setObserving(false);
      if (
        event.type === "timeline" &&
        event.item.type !== "assistant_message" &&
        event.item.type !== "user_message" &&
        event.item.type !== "error"
      )
        return;
      scheduleRefresh();
    });
    if (unsubscribe.ready) {
      void unsubscribe.ready.then(
        () => {
          if (closed) return;
          setObserving(true);
          scheduleRefresh();
        },
        () => {
          // Poll while the drawer is open if this host cannot observe the timeline.
        },
      );
    }
    return () => {
      closed = true;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [active, agent, available, refetch]);

  return { history, available };
}

export function SdkAgentChat({
  agentId,
  hostId,
  theme,
  onOpenOriginal,
}: {
  agentId: string;
  hostId: string;
  theme: MobileTheme;
  onOpenOriginal?(): void;
}) {
  const paseo = usePaseo();
  const { colors } = theme;
  const agent = useMemo(() => paseo.agents.ref(agentId), [paseo, agentId]);
  const queryClient = useQueryClient();
  const draftKey = useMemo(
    () => [draftScope, hostId, agentId],
    [hostId, agentId],
  );
  useEffect(() => {
    queryClient.setQueryDefaults([draftScope], { gcTime: Infinity });
  }, [queryClient]);
  // Native TextInput needs updates on the input event; query observers batch them later.
  const readDraft = useCallback(
    () => queryClient.getQueryData<AgentDraft | null>(draftKey) ?? null,
    [draftKey, queryClient],
  );
  const subscribeDraft = useCallback(
    (listener: () => void) => queryClient.getQueryCache().subscribe(listener),
    [queryClient],
  );
  const draft = useSyncExternalStore(subscribeDraft, readDraft, readDraft);
  const [limit, setLimit] = useState(pageSize);
  const { history, available } = useChatHistory(agent, hostId, limit);
  const scroll = useRef<NativeScrollView>(null);
  const following = useRef(true);
  const lastScrollY = useRef<number | undefined>(undefined);
  const requestedLimit = useRef(pageSize);
  const historySize = useRef<{
    content?: number;
    viewport?: number;
    rows?: number;
  }>({});
  const { data, refetch } = history;
  const visibleRows = data?.entries.length ?? 0;
  const prompt = draft?.text ?? "";
  const mutationKey = ["deck-mobile-chat-send", hostId, agentId];
  const sending = useIsMutating({ mutationKey, exact: true }) > 0;
  const send = useMutation({
    mutationKey,
    mutationFn: (message: Required<AgentDraft>) =>
      agent.send(message.text, {
        messageId: message.messageId,
        activeTurnBehavior: "steer",
      }),
    onSuccess: (_, sent) => {
      queryClient.setQueryData<AgentDraft | null>(draftKey, (current) =>
        current?.messageId === sent.messageId ? null : current,
      );
      void refetch({ cancelRefetch: false });
    },
    retry: false,
  });
  const snapshot = data?.agent;
  const archived = Boolean(snapshot?.archivedAt);
  const needsAction = Boolean(snapshot?.pendingPermissions?.length);
  const running =
    snapshot?.status === "running" || snapshot?.status === "initializing";
  const canSend =
    !!snapshot && !archived && !needsAction && !running && !history.isError;

  const problem = !available
    ? "此 Paseo 客户端未提供会话记录接口。"
    : history.isError
      ? history.error.message
      : data && !snapshot
        ? "原会话已不可用。"
        : null;
  const note = archived
    ? "此会话已归档。"
    : needsAction
      ? "Agent 正在等待确认。"
      : running
        ? "Agent 正在回复…"
        : null;
  const originalLink = onOpenOriginal && (needsAction || problem || archived);

  const loadOlder = useCallback(
    (fillViewport = false) => {
      if (
        !data?.hasOlder ||
        limit >= historyLimit ||
        limit < requestedLimit.current ||
        history.isPlaceholderData ||
        history.isError
      )
        return;
      if (!fillViewport) following.current = false;
      requestedLimit.current = limit + pageSize;
      setLimit(requestedLimit.current);
    },
    [data?.hasOlder, history.isError, history.isPlaceholderData, limit],
  );
  const fillShortHistory = useCallback(() => {
    const { content, viewport, rows } = historySize.current;
    if (
      rows === visibleRows &&
      content !== undefined &&
      viewport &&
      content <= viewport
    )
      loadOlder(true);
  }, [loadOlder, visibleRows]);
  useEffect(fillShortHistory, [fillShortHistory]);

  function submit() {
    if (
      !canSend ||
      !prompt.trim() ||
      queryClient.isMutating({ mutationKey, exact: true }) > 0
    )
      return;

    const message = {
      text: prompt,
      messageId:
        draft?.messageId ??
        `deck-message-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
    };
    following.current = true;
    queryClient.setQueryData(draftKey, message);
    send.mutate(message);
  }

  return (
    <View style={s.fill} testID="mobile-deck-sdk-agent">
      <ScrollView
        ref={scroll}
        style={s.fill}
        testID="mobile-deck-sdk-history"
        keyboardShouldPersistTaps="handled"
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        scrollEventThrottle={32}
        contentContainerStyle={{
          paddingHorizontal: 12,
          paddingVertical: 8,
          gap: 8,
        }}
        onScroll={({ nativeEvent }) => {
          const { contentSize, contentOffset, layoutMeasurement } = nativeEvent;
          const offset = Math.max(0, contentOffset.y);
          const previous = lastScrollY.current;
          lastScrollY.current = offset;
          following.current =
            contentSize.height - offset - layoutMeasurement.height < 64;
          if (previous !== undefined && offset < previous && offset <= 32)
            loadOlder();
        }}
        onScrollBeginDrag={({ nativeEvent }) => {
          if (nativeEvent.contentOffset.y <= 32) loadOlder();
        }}
        onLayout={({ nativeEvent }) => {
          historySize.current.viewport = nativeEvent.layout.height;
          fillShortHistory();
        }}
        onContentSizeChange={(_, height) => {
          historySize.current.content = height;
          historySize.current.rows = visibleRows;
          if (following.current)
            scroll.current?.scrollToEnd({ animated: false });
          fillShortHistory();
        }}
      >
        {!data && !problem && (
          <MobileMessage theme={theme} text="正在加载会话…" />
        )}
        {data && !problem && !data.entries.length && (
          <MobileMessage theme={theme} text="这个会话还没有消息。" />
        )}
        {data?.entries.map(({ item, seqStart }) => (
          <View key={`${data.epoch}:${seqStart}`}>
            {item.type === "assistant_message" && (
              <Markdown>{item.text}</Markdown>
            )}
            {item.type === "user_message" && (
              <Text
                selectable
                style={{
                  alignSelf: "flex-end",
                  maxWidth: "88%",
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderRadius: 12,
                  backgroundColor: colors.surface2,
                  color: colors.foreground,
                  fontSize: 15,
                  lineHeight: 21,
                }}
              >
                {item.text}
              </Text>
            )}
            {item.type === "error" && (
              <MobileMessage theme={theme} error text={item.message} />
            )}
          </View>
        ))}
      </ScrollView>
      <View
        style={{
          gap: 4,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderTopWidth: 1,
          borderColor: colors.border,
        }}
      >
        {(problem || send.error) && (
          <Text
            accessibilityLiveRegion="polite"
            style={{ color: colors.statusDanger }}
          >
            {send.error ? `发送失败。${send.error.message}` : problem}
          </Text>
        )}
        {note && (
          <Text
            accessibilityLiveRegion="polite"
            style={[s.caption, { color: colors.foregroundMuted }]}
          >
            {note}
          </Text>
        )}
        {(originalLink || history.isError) && (
          <View style={[s.row, { flexWrap: "wrap" }]}>
            {originalLink && (
              <MobileAction
                theme={theme}
                label="打开原会话"
                icon="ArrowUpRight"
                quiet
                onPress={onOpenOriginal}
              />
            )}
            {history.isError && (
              <MobileAction
                theme={theme}
                label="重试加载"
                quiet
                onPress={() => void refetch()}
              />
            )}
          </View>
        )}
        {available && snapshot && !archived && (
          <View style={[s.row, { alignItems: "flex-end" }]}>
            <TextInput
              accessibilityLabel="给 Agent 发消息"
              testID="mobile-deck-agent-input"
              value={prompt}
              multiline
              placeholder="发消息"
              placeholderTextColor={colors.foregroundMuted}
              onChangeText={(text) =>
                queryClient.setQueryData(draftKey, text ? { text } : null)
              }
              style={[
                s.input,
                {
                  minHeight: mobileTouchSize,
                  maxHeight: 120,
                  paddingVertical: 8,
                  borderColor: colors.border,
                  color: colors.foreground,
                  backgroundColor: colors.surface1,
                },
              ]}
            />
            <MobileAction
              theme={theme}
              label="发送"
              primary
              testID="mobile-deck-agent-send"
              disabled={!canSend || !prompt.trim()}
              busy={sending}
              onPress={submit}
            />
          </View>
        )}
      </View>
    </View>
  );
}
