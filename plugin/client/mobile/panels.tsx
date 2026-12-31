import { openExternalUrl, usePaseo, useRpc } from "@getpaseo/plugin/client";
import * as PluginUi from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from "react";
import {
  Platform,
  ScrollView as NativeScrollView,
  Text,
  View,
} from "react-native";
import {
  mobileCardKey,
  readMobileFileRpc,
  writeMobileFileRpc,
  type MobileCard,
  type MobileFileContents,
} from "../../shared/mobile-deck";
import { bridgeInfoRpc } from "../../shared/bridge";
import { afterSave, writeDraft, type FileDraft } from "./file-drafts";
import { isPreviewablePath } from "../../shared/file-preview";
import { OpenFileInBrowser } from "../file-preview";
import type { Pane, Target } from "../../shared/model";
import { NativePane } from "../native-pane";
import type { NativeBridge } from "../native-types";
import { hideMobileWebComposerHint, loadNativeBridge } from "../web";
import { SdkAgentChat } from "./agent-chat";
import {
  codeFont,
  MobileAction,
  MobileMessage,
  mobileStyles as s,
  useAppActive,
  type MobileTheme,
} from "./ui";

const { ScrollView, TextInput } = PluginUi;
const AgentChat = (
  PluginUi as typeof PluginUi & {
    AgentChat?: ComponentType<{
      agentId: string;
      hostId: string;
      composer?: false | { controls: "all" };
      testID?: string;
    }>;
  }
).AgentChat;
const ignore = () => {};

export function useMobileWebBridge() {
  const bridgeInfo = useRpc(bridgeInfoRpc);
  return useQuery({
    queryKey: ["deck-mobile-web-bridge"],
    queryFn: () => loadNativeBridge(() => bridgeInfo({})),
    enabled: Platform.OS === "web",
    retry: false,
    staleTime: Infinity,
  });
}

export function MobileAgentPanel({
  card,
  preview = false,
  hostId,
  theme,
  webBridge,
  onClose,
  onOpenOriginal,
  onOpenTarget,
}: {
  card: MobileCard;
  preview?: boolean;
  hostId: string;
  theme: MobileTheme;
  webBridge?: NativeBridge;
  onClose(): void;
  onOpenOriginal?(): void;
  onOpenTarget(target: Target, workspaceId?: string): void;
}) {
  const hasAgentChat = typeof AgentChat === "function";
  if (card.target.kind !== "agent") return null;
  const { agentId } = card.target;
  if (hasAgentChat) {
    return (
      <AgentChat
        agentId={agentId}
        hostId={hostId}
        composer={preview ? false : { controls: "all" }}
        testID={preview ? "mobile-agent-preview" : "mobile-deck-agent-chat"}
      />
    );
  }
  // Legacy panels cannot display a preview without taking focus.
  if (preview) {
    return (
      <Text
        style={[
          s.title,
          { textAlign: "center", color: theme.colors.foregroundMuted },
        ]}
      >
        {card.title}
      </Text>
    );
  }
  if (webBridge?.hasPanel("agent")) {
    return (
      <MobileWebAgent
        card={card}
        hostId={hostId}
        theme={theme}
        bridge={webBridge}
        onClose={onClose}
        onOpenTarget={onOpenTarget}
      />
    );
  }
  return (
    <SdkAgentChat
      agentId={agentId}
      hostId={hostId}
      theme={theme}
      onOpenOriginal={onOpenOriginal}
    />
  );
}

function MobileWebAgent({
  card,
  hostId,
  theme,
  bridge,
  onOpenTarget,
  onClose,
}: {
  card: MobileCard;
  hostId: string;
  theme: MobileTheme;
  bridge: NonNullable<Awaited<ReturnType<typeof loadNativeBridge>>>;
  onOpenTarget(target: Target, workspaceId?: string): void;
  onClose(): void;
}) {
  const [state, setState] = useState<Pane["state"]>();
  useEffect(hideMobileWebComposerHint, []);
  if (card.target.kind !== "agent") return null;
  const tabId = `mobile:${mobileCardKey(card)}`;
  return (
    <View style={s.fill} testID="mobile-deck-web-agent">
      <NativePane
        tabId={tabId}
        bridge={bridge}
        theme={theme}
        compact
        visible
        focused
        pane={{
          id: tabId,
          serverId: hostId,
          workspaceId: card.workspaceId,
          workspaceName: card.workspaceName,
          title: card.title,
          target: card.target,
          state,
        }}
        onFocus={ignore}
        onOpen={onOpenTarget}
        onOpenSubagent={onOpenTarget}
        onOpenSide={onOpenTarget}
        onRetarget={onOpenTarget}
        onState={setState}
        onClose={onClose}
        onImport={ignore}
      />
    </View>
  );
}

export function MobileTerminal({
  terminalId,
  hostId,
  theme,
  input,
  onChangeInput,
}: {
  terminalId: string;
  hostId: string;
  theme: MobileTheme;
  input: string;
  onChangeInput(value: string): void;
}) {
  const paseo = usePaseo();
  const { colors } = theme;
  const [sendError, setSendError] = useState<string | null>(null);
  const scroll = useRef<NativeScrollView>(null);
  const following = useRef(true);
  const active = useAppActive();
  const terminal = useMemo(
    () => paseo.terminals.ref(terminalId),
    [paseo, terminalId],
  );
  const output = useQuery({
    queryKey: ["deck-mobile-terminal", hostId, terminalId],
    queryFn: () => terminal.capture({ start: -240, stripAnsi: true }),
    enabled: active,
    refetchInterval: active ? 1250 : false,
    retry: false,
  });

  function send(command: "enter" | "interrupt" | "tab") {
    try {
      if (command === "enter") {
        terminal.write(`${input}\r`);
      } else {
        if (command === "tab" && input) terminal.write(input);
        terminal.sendKeys([command === "interrupt" ? "C-c" : "Tab"]);
      }
      onChangeInput("");
      setSendError(null);
      void output.refetch();
    } catch (error) {
      setSendError(error instanceof Error ? error.message : String(error));
    }
  }
  return (
    <View style={s.fill}>
      {output.isError && (
        <MobileMessage theme={theme} error text={output.error.message} />
      )}
      {sendError && <MobileMessage theme={theme} error text={sendError} />}
      <ScrollView
        ref={scroll}
        style={[s.fill, { backgroundColor: colors.surface0 }]}
        contentContainerStyle={{ padding: 14 }}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={80}
        onScroll={({
          nativeEvent: { contentOffset, layoutMeasurement, contentSize },
        }) => {
          following.current =
            contentSize.height - contentOffset.y - layoutMeasurement.height <
            48;
        }}
        onContentSizeChange={() => {
          if (following.current)
            scroll.current?.scrollToEnd({ animated: false });
        }}
      >
        <Text
          selectable
          testID="mobile-terminal-output"
          style={{
            color: colors.foreground,
            fontFamily: codeFont,
            fontSize: 13,
            lineHeight: 20,
          }}
        >
          {output.data
            ? output.data.lines.join("\n").replace(/(?:\n[ \t]*)+$/, "")
            : output.isPending
              ? "正在读取终端…"
              : ""}
        </Text>
      </ScrollView>
      <View
        style={{
          borderTopWidth: 1,
          borderColor: colors.border,
          padding: 12,
          gap: 8,
          backgroundColor: colors.surface1,
        }}
      >
        <View style={[s.row, { flexWrap: "wrap" }]}>
          <MobileAction
            theme={theme}
            label="Ctrl+C"
            disabled={output.isError || !output.data}
            onPress={() => send("interrupt")}
          />
          <MobileAction
            theme={theme}
            label="Tab"
            disabled={output.isError || !output.data}
            onPress={() => send("tab")}
          />
        </View>
        <View style={s.row}>
          <TextInput
            testID="mobile-terminal-input"
            accessibilityLabel="终端命令"
            value={input}
            onChangeText={onChangeInput}
            onSubmitEditing={() => {
              if (output.data && !output.isError) send("enter");
            }}
            submitBehavior="submit"
            autoCorrect={false}
            autoCapitalize="none"
            placeholder="输入命令"
            placeholderTextColor={colors.foregroundMuted}
            style={[
              s.input,
              {
                fontFamily: codeFont,
                color: colors.foreground,
                borderColor: colors.border,
              },
            ]}
          />
          <MobileAction
            theme={theme}
            label="执行"
            primary
            testID="mobile-terminal-send"
            disabled={output.isError || !output.data}
            onPress={() => send("enter")}
          />
        </View>
      </View>
    </View>
  );
}

export function MobileFile({
  path,
  workspaceId,
  hostId,
  theme,
  draft,
  onChangeDraft,
}: {
  path: string;
  workspaceId: string;
  hostId: string;
  theme: MobileTheme;
  draft: FileDraft | undefined;
  onChangeDraft(
    update: (previous: FileDraft | undefined) => FileDraft | undefined,
  ): void;
}) {
  const { colors } = theme;
  const [editing, setEditing] = useState(!!draft);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [discard, setDiscard] = useState<FileDraft>();
  const toast = PluginUi.useToast();
  const cache = useQueryClient();
  const readFile = useRpc(readMobileFileRpc);
  const writeFile = useRpc(writeMobileFileRpc);
  const key = ["deck-mobile-file", hostId, workspaceId, path];
  const file = useQuery({
    queryKey: key,
    queryFn: () => readFile({ path, workspaceId }),
    refetchOnMount: "always",
    retry: false,
  });
  const original = draft?.original ?? file.data;
  const text = draft?.text ?? file.data?.text;
  async function save() {
    if (!draft || saving || conflict) return;
    setSaving(true);
    setMessage(null);
    try {
      const saved = await writeDraft({ workspaceId, path }, draft, writeFile);
      if (!saved) {
        setConflict(true);
        setMessage("原文件已被修改，草稿已保留。可查看最新内容后合并。");
        void file.refetch();
        return;
      }
      await cache.cancelQueries({ queryKey: key });
      cache.setQueryData<MobileFileContents>(key, saved);
      onChangeDraft((current) => afterSave(current, draft, saved));
      setEditing(false);
      setMessage("已保存到原文件。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }

  // Text editing has a smaller size limit and cannot decode binary files.
  const preview = isPreviewablePath(path) && (
    <OpenFileInBrowser theme={theme} workspaceId={workspaceId} path={path} />
  );
  if (text === undefined) {
    const previewOnly =
      preview && file.isError && /too large|1 MB/i.test(file.error.message);
    return (
      <View style={s.pageInset}>
        <MobileMessage
          theme={theme}
          error={file.isError && !previewOnly}
          text={
            previewOnly
              ? "此文件超出文本编辑范围，可在同一局域网内用浏览器预览。"
              : (file.error?.message ?? "正在读取文件…")
          }
        />
        {preview}
      </View>
    );
  }
  return (
    <View style={s.fill}>
      {message && (
        <MobileMessage
          theme={theme}
          text={message}
          error={message !== "已保存到原文件。"}
        />
      )}
      {!message && file.error && (
        <MobileMessage theme={theme} error text={file.error.message} />
      )}
      {draft && (
        <View style={[s.row, s.pageInset, { flexWrap: "wrap" }]}>
          {discard === draft ? (
            <>
              <MobileAction
                theme={theme}
                label="确认放弃修改"
                testID="mobile-file-discard-confirm"
                disabled={saving}
                onPress={() => {
                  onChangeDraft((current) =>
                    current === discard ? undefined : current,
                  );
                  setDiscard(undefined);
                  setEditing(false);
                  setConflict(false);
                  setMessage(null);
                }}
              />
              <MobileAction
                theme={theme}
                label="取消"
                onPress={() => setDiscard(undefined)}
              />
            </>
          ) : (
            <>
              {typeof PluginUi.copyText === "function" && (
                <MobileAction
                  theme={theme}
                  label="复制草稿"
                  icon="Copy"
                  testID="mobile-file-copy"
                  onPress={() =>
                    void PluginUi.copyText(draft.text).then(
                      () => toast.show("草稿已复制"),
                      () => toast.error("复制失败，请长按文本复制。"),
                    )
                  }
                />
              )}
              <MobileAction
                theme={theme}
                label="放弃修改"
                disabled={saving}
                testID="mobile-file-discard"
                onPress={() => setDiscard(draft)}
              />
              {file.isError && (
                <MobileAction
                  theme={theme}
                  label="重试读取"
                  busy={file.isFetching}
                  onPress={() => void file.refetch()}
                />
              )}
            </>
          )}
        </View>
      )}
      {editing && !conflict ? (
        <TextInput
          testID="mobile-file-editor"
          accessibilityLabel="编辑文件"
          multiline
          value={text}
          editable={!saving}
          autoCorrect={false}
          autoCapitalize="none"
          onChangeText={(value) => {
            if (original)
              onChangeDraft((current) => {
                const baseline = current?.original ?? original;
                return value === baseline.text
                  ? undefined
                  : { original: baseline, text: value };
              });
          }}
          style={[
            s.fill,
            {
              color: colors.foreground,
              fontFamily: codeFont,
              fontSize: 15,
              lineHeight: 22,
              padding: 14,
              textAlignVertical: "top",
            },
          ]}
        />
      ) : (
        <ScrollView style={s.fill} contentContainerStyle={{ padding: 14 }}>
          <Text
            selectable
            testID="mobile-file-content"
            style={{
              color: colors.foreground,
              fontFamily: codeFont,
              fontSize: 13,
              lineHeight: 20,
            }}
          >
            {conflict ? (file.data?.text ?? "") : text}
          </Text>
        </ScrollView>
      )}
      <View style={[s.footer, { borderColor: colors.border }]}>
        {conflict ? (
          <>
            <MobileAction
              theme={theme}
              label="查看草稿"
              onPress={() => {
                setConflict(false);
                setEditing(true);
              }}
            />
            {file.data &&
              (file.data.modifiedAt !== draft?.original.modifiedAt ||
                file.data.revision !== draft?.original.revision) && (
                <MobileAction
                  theme={theme}
                  label="基于最新版继续编辑"
                  onPress={() => {
                    const latest = file.data;
                    if (latest)
                      onChangeDraft(
                        (current) =>
                          current && { ...current, original: latest },
                      );
                    setConflict(false);
                    setMessage(
                      "已保留草稿。请把需要的最新内容合并进草稿后再保存。",
                    );
                    setEditing(true);
                  }}
                />
              )}
          </>
        ) : editing ? (
          <>
            <MobileAction
              theme={theme}
              label="预览"
              disabled={saving}
              onPress={() => setEditing(false)}
            />
            <MobileAction
              theme={theme}
              label={message && draft ? "重试保存" : "保存文件"}
              primary
              disabled={!draft}
              busy={saving}
              testID="mobile-file-save"
              onPress={() => void save()}
            />
          </>
        ) : (
          <>
            <Text style={[s.caption, { color: colors.foregroundMuted }]}>
              {draft ? "未保存" : "原文件"}
            </Text>
            {preview}
            <MobileAction
              theme={theme}
              label="编辑文件"
              primary
              testID="mobile-file-edit"
              onPress={() => setEditing(true)}
            />
          </>
        )}
      </View>
    </View>
  );
}

export function MobileBrowser({
  url,
  theme,
}: {
  url: string;
  theme: MobileTheme;
}) {
  const [error, setError] = useState<string | null>(null);
  const open = useCallback(() => {
    setError(null);
    void openExternalUrl(url).catch((reason: unknown) =>
      setError(reason instanceof Error ? reason.message : String(reason)),
    );
  }, [url]);
  return (
    <ScrollView
      style={s.fill}
      contentContainerStyle={[s.pageInset, { gap: 14, paddingBottom: 16 }]}
    >
      <Text
        selectable
        testID="mobile-browser-url"
        style={{ color: theme.colors.foreground, fontSize: 15 }}
      >
        {url}
      </Text>
      {error && <MobileMessage theme={theme} text={error} error />}
      <MobileAction
        theme={theme}
        label="在浏览器中打开"
        icon="ExternalLink"
        primary
        onPress={open}
      />
    </ScrollView>
  );
}
