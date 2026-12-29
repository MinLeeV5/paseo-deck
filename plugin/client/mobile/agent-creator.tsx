import { usePaseo } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import type { MobileCard } from "../../shared/mobile-deck";
import { directoryKey, workspaceLabel, type Directory } from "../directory";
import { providerIconFor } from "../provider-icons";
import {
  activeWorkspaces,
  cardForWorkspace,
  workspaceTabAgents,
  workspaceTabIdentity,
} from "./data";
import { MobileResourceIcon } from "./resource-icon";
import { MenuRow } from "./menu-row";
import {
  agentModels,
  agentRequest,
  preferredModel,
  providerEntries,
} from "./new-agent";
import {
  MobileAction,
  MobileMessage,
  mobileStyles as s,
  type MobileTheme,
} from "./ui";

export function MobileAgentCreator({
  hostId,
  theme,
  directory,
  defaultWorkspaceId,
  defaultAgentId,
  disabled,
  busy,
  onBusy,
  onBack,
  onCreated,
}: {
  hostId: string;
  theme: MobileTheme;
  directory: Directory | undefined;
  defaultWorkspaceId?: string;
  defaultAgentId?: string;
  disabled: boolean;
  busy: boolean;
  onBusy(value: boolean): void;
  onBack(): void;
  onCreated(card: MobileCard): boolean;
}) {
  const { colors } = theme;
  const paseo = usePaseo();
  const cache = useQueryClient();
  const [page, setPage] = useState<"form" | "workspace" | "model">("form");
  const [query, setQuery] = useState("");
  // The active Tab can change on another device while a title is being typed.
  // Capture the defaults once and keep workspace and split choices independent.
  const [workspaceId, setWorkspaceId] = useState(defaultWorkspaceId);
  const [initialAgentId] = useState(defaultAgentId);
  const [selection, setSelection] = useState<string>();
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string>();
  const [created, setCreated] = useState<MobileCard>();
  const pending = useRef(false);
  const lastRequest = useRef<ReturnType<typeof agentRequest> | undefined>(
    undefined,
  );
  const workspaces = activeWorkspaces(directory).filter(
    (w) => !!w.workspaceDirectory,
  );
  const workspace =
    workspaces.find((w) => w.id === workspaceId) ??
    (!workspaceId && workspaces.length === 1 ? workspaces[0] : undefined);
  const cwd = workspace?.workspaceDirectory;
  const catalog = useQuery({
    queryKey: ["mobile-agent-models", hostId, cwd],
    enabled: !!cwd,
    queryFn: async () => {
      const snapshot = await paseo.providers.snapshot({ cwd });
      return providerEntries(snapshot);
    },
    refetchInterval: (q) =>
      q.state.data?.some((entry) => entry.enabled && entry.status === "loading")
        ? 2500
        : false,
    staleTime: (q) => (q.state.data?.length ? 30000 : 0),
    retry: false,
  });
  const models = agentModels(catalog.data ?? []);
  const loading =
    catalog.isPending ||
    (catalog.isFetching && !models.length) ||
    catalog.data?.some((entry) => entry.enabled && entry.status === "loading");
  const agents = useMemo(
    () => workspaceTabAgents(directory?.agents ?? [], initialAgentId),
    [directory?.agents, initialAgentId],
  );
  const source = workspace && agents.get(workspace.id);
  const formIcon = (name: "Folder" | "Cpu") => (
    <View style={{ width: 32, alignItems: "center" }}>
      <Icon name={name} size={20} color={colors.foregroundMuted} />
    </View>
  );
  const workspaceIcon = (w: (typeof workspaces)[number]) => (
    <MobileResourceIcon
      theme={theme}
      hostId={hostId}
      size={32}
      resource={workspaceTabIdentity(w, directory, agents.get(w.id))}
    />
  );
  const waitingForSource = catalog.data?.some(
    (entry) =>
      entry.enabled &&
      entry.provider === source?.provider &&
      entry.status === "loading",
  );
  const model = selection
    ? models.find((m) => m.value === selection)
    : waitingForSource
      ? undefined
      : preferredModel(models, source);
  const locked = busy || !!created;
  function navigate(next: typeof page) {
    setQuery("");
    setError(undefined);
    setPage(next);
  }
  async function create() {
    if (disabled || pending.current) return;
    if (created) {
      onCreated(created);
      return;
    }
    if (!workspace || !model) return;
    pending.current = true;
    onBusy(true);
    setError(undefined);
    const request = agentRequest(
      workspace.id,
      model.value,
      title,
      lastRequest.current,
    );
    lastRequest.current = request;
    try {
      const agent = await paseo.workspaces
        .ref(workspace.id)
        .agents.create(request.options);
      const card = cardForWorkspace(
        workspace,
        { kind: "agent", agentId: agent.id },
        agent.current()?.title?.trim() || title.trim() || "新 Agent",
      );
      void cache.invalidateQueries({ queryKey: directoryKey(hostId) });
      // Keep the real ID if the split is no longer writable. Retry the Deck
      // edit without asking the provider for another session.
      if (!onCreated(card)) setCreated(card);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      pending.current = false;
      onBusy(false);
    }
  }

  const inputStyle = [
    s.input,
    { flexGrow: 0, color: colors.foreground, borderColor: colors.border },
  ];
  const muted = [s.caption, { color: colors.foregroundMuted }];
  if (page !== "form") {
    const choosingWorkspace = page === "workspace";
    const placeholder = choosingWorkspace
      ? "搜索项目或工作区"
      : "搜索服务商或模型";
    const terms = query.trim().toLowerCase().split(/\s+/);
    const matches = (s: string) =>
      terms.every((term) => s.toLowerCase().includes(term));
    const spaces = workspaces.filter((w) => matches(workspaceLabel(w)));
    const options = models
      .filter((m) =>
        matches(m.providerLabel + " " + m.modelLabel + " " + m.value),
      )
      .sort(
        (a, b) =>
          Number(b.provider === model?.provider) -
          Number(a.provider === model?.provider),
      );
    return (
      <View style={s.fill}>
        <View style={[s.pageInset, { gap: 4 }]}>
          <MenuRow
            label={choosingWorkspace ? "选择工作区" : "选择模型"}
            testID="mobile-new-agent-return"
            theme={theme}
            icon="ChevronLeft"
            onPress={() => navigate("form")}
          />
          <TextInput
            accessibilityLabel={placeholder}
            placeholder={placeholder}
            testID="mobile-new-agent-search"
            placeholderTextColor={colors.foregroundMuted}
            style={inputStyle}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          style={s.fill}
          contentContainerStyle={[s.pageInset, { paddingVertical: 8 }]}
        >
          {choosingWorkspace
            ? spaces.map((w) => (
                <MenuRow
                  key={w.id}
                  theme={theme}
                  testID="mobile-new-agent-workspace-option"
                  label={w.title || w.name}
                  detail={w.projectCustomName || w.projectDisplayName}
                  icon={workspaceIcon(w)}
                  selected={w.id === workspace?.id}
                  onPress={() => {
                    if (w.id !== workspace?.id) {
                      setWorkspaceId(w.id);
                      setSelection(undefined);
                    }
                    navigate("form");
                  }}
                />
              ))
            : options.map((m, i) => (
                <View key={m.value}>
                  {options[i - 1]?.provider !== m.provider && (
                    <View
                      style={[
                        s.row,
                        { paddingHorizontal: 10, paddingVertical: 8 },
                      ]}
                    >
                      <Icon
                        icon={providerIconFor(m.provider)}
                        size={16}
                        color={colors.foregroundMuted}
                      />
                      <Text style={muted}>{m.providerLabel}</Text>
                    </View>
                  )}
                  <MenuRow
                    theme={theme}
                    testID="mobile-new-agent-model-option"
                    label={m.modelLabel}
                    icon="Cpu"
                    selected={m.value === model?.value}
                    onPress={() => {
                      setSelection(m.value);
                      navigate("form");
                    }}
                  />
                </View>
              ))}
          {!(choosingWorkspace ? spaces : options).length && (
            <MobileMessage theme={theme} text="没有匹配的结果。" />
          )}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={s.fill}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={s.fill}
        contentContainerStyle={[s.pageInset, { gap: 8, paddingBottom: 12 }]}
      >
        <MenuRow
          label="返回添加列表"
          icon="ChevronLeft"
          testID="mobile-new-agent-back"
          theme={theme}
          disabled={busy}
          onPress={onBack}
        />
        <View
          style={{
            backgroundColor: colors.surface1,
            borderRadius: 14,
            padding: 4,
          }}
        >
          <MenuRow
            theme={theme}
            testID="mobile-new-agent-workspace"
            label="工作区"
            detail={workspace ? workspaceLabel(workspace) : "请选择已有工作区"}
            icon={workspace ? workspaceIcon(workspace) : formIcon("Folder")}
            sub
            disabled={locked || !workspaces.length}
            onPress={() => navigate("workspace")}
          />
          <MenuRow
            theme={theme}
            testID="mobile-new-agent-model"
            label="模型"
            detail={
              !workspace
                ? "先选择工作区"
                : model
                  ? model.providerLabel + " · " + model.modelLabel
                  : loading
                    ? "正在获取模型…"
                    : "请选择可用模型"
            }
            icon={formIcon("Cpu")}
            sub
            disabled={locked || !models.length}
            onPress={() => navigate("model")}
          />
        </View>
        {!workspaces.length && (
          <MobileMessage
            theme={theme}
            text={
              directory
                ? "当前没有可用工作区。请先在 Paseo 中打开一个工作区。"
                : "正在获取工作区…"
            }
          />
        )}
        {workspace && !models.length && !loading && (
          <View style={s.row}>
            <View style={s.fill}>
              <MobileMessage
                error
                theme={theme}
                text={catalog.error?.message ?? "此工作区暂无可用模型。"}
              />
            </View>
            <MobileAction
              theme={theme}
              label="重试"
              busy={catalog.isFetching}
              onPress={() => void catalog.refetch()}
            />
          </View>
        )}
        <TextInput
          testID="mobile-new-agent-title"
          accessibilityLabel="Agent 名称（选填）"
          placeholder="Agent 名称（选填）"
          placeholderTextColor={colors.foregroundMuted}
          editable={!locked}
          style={inputStyle}
          value={title}
          onChangeText={setTitle}
          returnKeyType="done"
        />
        {error && <MobileMessage theme={theme} text={error} error />}
        {created && (
          <MobileMessage
            theme={theme}
            text="Agent 已创建，可重试添加到 Deck。"
          />
        )}
      </ScrollView>
      <View style={[s.footer, { borderColor: colors.border }]}>
        <Text style={[...muted, { flex: 1 }]}>创建后直接进入会话</Text>
        <MobileAction
          primary
          theme={theme}
          icon="Plus"
          label={created ? "重试添加" : "创建并打开"}
          testID="mobile-new-agent-create"
          disabled={disabled || (!created && (!workspace || !model))}
          busy={busy}
          onPress={() => void create()}
        />
      </View>
    </View>
  );
}
