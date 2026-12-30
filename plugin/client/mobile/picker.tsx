import { useRpc } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import {
  mobileDirectoryRpc,
  mobilePageUrl,
  type MobileCard,
  type MobileKind,
} from "../../shared/mobile-deck";
import { collectRunningPickerAgents } from "../agent-picker";
import { type Directory, workspaceLabel } from "../directory";
import type { PaseoWorkspace } from "../paseo-types";
import {
  activeWorkspaces,
  localCardKey,
  cardDetails,
  cardForWorkspace,
  projectIdentity,
  workspaceIdentity,
  workspaceTabAgents,
  workspaceTabIdentity,
} from "./data";
import { pickerDirectory } from "./deck-actions";
import { MobileAgentCreator } from "./agent-creator";
import { MobileResourceIcon } from "./resource-icon";
import {
  MobileAction,
  MobileCategories,
  MobileMessage,
  MobileSheet,
  MobileProjectIcon,
  kindLabels,
  mobileKinds,
  mobileStyles as s,
  type MobileTheme,
} from "./ui";

type WorkspaceGroup = { source: PaseoWorkspace; rows: ReactNode };
type Choice = { card: MobileCard; detail?: string };

function groupedWorkspaces(
  workspaces: PaseoWorkspace[],
  renderRows: (workspace: PaseoWorkspace) => ReactNode,
) {
  const groups = new Map<string, WorkspaceGroup[]>();
  for (const workspace of workspaces) {
    const rows = renderRows(workspace);
    if (!rows) continue;
    const siblings = groups.get(workspace.projectId) ?? [];
    siblings.push({ source: workspace, rows });
    groups.set(workspace.projectId, siblings);
  }
  return groups;
}

function ChoiceRow({
  label,
  detail,
  icon,
  leading,
  selected,
  added,
  theme: { colors },
  onPress,
  testID,
}: {
  label: string;
  detail?: string;
  icon?: string;
  leading?: ReactNode;
  selected?: boolean;
  added?: boolean;
  theme: MobileTheme;
  onPress(): void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole={selected === undefined ? "button" : "checkbox"}
      accessibilityState={
        selected === undefined
          ? { disabled: added }
          : { checked: selected, disabled: added }
      }
      onPress={onPress}
      disabled={added}
      style={({ pressed }) => [
        s.tile,
        {
          backgroundColor:
            selected || pressed ? colors.surface2 : colors.surface1,
          borderColor: selected ? colors.accent : colors.border,
        },
      ]}
    >
      {leading}
      {icon && <Icon name={icon} size={16} color={colors.foregroundMuted} />}
      <View style={s.textColumn}>
        <Text style={[s.title, { color: colors.foreground }]}>{label}</Text>
        {detail ? (
          <Text
            numberOfLines={2}
            style={[s.caption, { color: colors.foregroundMuted }]}
          >
            {detail}
          </Text>
        ) : null}
      </View>
      {added ? (
        <Text style={[s.caption, { color: colors.foregroundMuted }]}>
          已添加
        </Text>
      ) : (
        <Icon
          name={
            selected === undefined
              ? "ChevronRight"
              : selected
                ? "SquareCheck"
                : "Square"
          }
          size={17}
          color={selected ? colors.accent : colors.foregroundMuted}
        />
      )}
    </Pressable>
  );
}

export function MobilePicker({
  hostId,
  theme,
  directory: allResources,
  lockedWorkspaceId,
  directoryError,
  cards,
  initialKind,
  saving,
  error,
  onAdd,
  onCreated,
  onClose,
  expanded,
  destination,
  defaultWorkspaceId,
  defaultAgentId,
}: {
  hostId: string;
  theme: MobileTheme;
  directory: Directory | undefined;
  lockedWorkspaceId?: string;
  directoryError: string | null;
  cards: readonly MobileCard[];
  initialKind: MobileKind;
  saving: boolean;
  error: string | null;
  onAdd(cards: MobileCard[]): void;
  onCreated(card: MobileCard): boolean;
  onClose(): void;
  expanded: boolean;
  destination: ReactNode;
  defaultWorkspaceId?: string;
  defaultAgentId?: string;
}) {
  const { colors } = theme;
  const directory = useMemo(
    () => pickerDirectory(allResources, lockedWorkspaceId),
    [allResources, lockedWorkspaceId],
  );
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState(initialKind);
  const [query, setQuery] = useState("");
  const [workspaceId, setWorkspaceId] = useState<string | null>(
    lockedWorkspaceId ?? null,
  );
  const [choosingWorkspace, setChoosingWorkspace] = useState(false);
  const [folder, setFolder] = useState(".");
  const [address, setAddress] = useState("");
  const [addressError, setAddressError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Record<string, MobileCard>>({});
  const listDirectory = useRpc(mobileDirectoryRpc);
  const workspaces = activeWorkspaces(directory);
  const workspace = workspaces.find((entry) => entry.id === workspaceId);
  const agents = useMemo(
    () => workspaceTabAgents(directory?.agents ?? [], defaultAgentId),
    [directory?.agents, defaultAgentId],
  );
  const workspaceIcon = (source: PaseoWorkspace, size = 28) => (
    <MobileResourceIcon
      theme={theme}
      hostId={hostId}
      size={size}
      resource={workspaceTabIdentity(source, directory, agents.get(source.id))}
    />
  );
  const selectedCards = Object.values(selected);
  const saved = useMemo(() => new Set(cards.map(localCardKey)), [cards]);
  const disabledChoice = (key: string) => !lockedWorkspaceId && saved.has(key);
  const pendingRunningCards = useMemo(() => {
    const active = activeWorkspaces(directory);
    const workspaceById = new Map(active.map((entry) => [entry.id, entry]));
    const { runningAgents } = collectRunningPickerAgents(
      directory?.agents ?? [],
      active,
    );
    return runningAgents.flatMap((agent) => {
      const owner = agent.workspaceId
        ? workspaceById.get(agent.workspaceId)
        : undefined;
      if (!owner) return [];
      const card = cardForWorkspace(
        owner,
        { kind: "agent", agentId: agent.id },
        agent.title?.trim() || "Agent",
      );
      return saved.has(localCardKey(card)) ? [] : [card];
    });
  }, [directory, saved]);
  const fileDirectory = useQuery({
    queryKey: ["deck-mobile-directory", hostId, workspaceId, folder],
    queryFn: () => listDirectory({ workspaceId: workspace!.id, path: folder }),
    enabled: kind === "file" && !!workspace && !choosingWorkspace,
    retry: false,
  });

  function setWorkspace(id: string | null) {
    setWorkspaceId(id);
    setChoosingWorkspace(false);
    setFolder(".");
    setQuery("");
  }
  function showKind(next: MobileKind) {
    setKind(next);
    setChoosingWorkspace(false);
  }
  const terms = query.toLowerCase().trim().split(/\s+/);
  const matches = (value: string) =>
    terms.every((term) => value.toLowerCase().includes(term));
  const needsWorkspace = kind === "file" || kind === "browser";
  const workspaceList = choosingWorkspace || (needsWorkspace && !workspace);
  const choices = useMemo(() => {
    const result = new Map<string, Choice[]>();
    const workspaceById = new Map(
      (directory?.workspaces ?? []).map((entry) => [entry.id, entry]),
    );
    function add(
      workspaceId: string,
      target: MobileCard["target"],
      title: string,
      detail?: string,
    ) {
      const owner = workspaceById.get(workspaceId);
      if (!owner) return;
      const entry = { card: cardForWorkspace(owner, target, title), detail };
      const list = result.get(workspaceId) ?? [];
      list.push(entry);
      result.set(workspaceId, list);
    }
    if (kind === "agent") {
      for (const agent of directory?.agents ?? []) {
        if (
          !agent.workspaceId ||
          agent.internal ||
          agent.background ||
          agent.archivedAt
        )
          continue;
        add(
          agent.workspaceId,
          { kind, agentId: agent.id },
          agent.title?.trim() || "Agent",
          agent.provider,
        );
      }
    } else if (kind === "terminal") {
      for (const terminal of directory?.terminals ?? []) {
        add(
          terminal.workspaceId,
          { kind, terminalId: terminal.id },
          terminal.title || terminal.name || "终端",
        );
      }
    }
    return result;
  }, [kind, directory]);

  function choose(card: MobileCard) {
    const key = localCardKey(card);
    if (disabledChoice(key)) return;
    setSelected((previous) => {
      const next = { ...previous };
      if (next[key]) delete next[key];
      else next[key] = card;
      return next;
    });
  }
  const renderChoice = ({ card, detail }: Choice) => {
    const key = localCardKey(card);
    return (
      <ChoiceRow
        key={key}
        testID={`mobile-pick-${card.target.kind}${disabledChoice(key) ? "-added" : ""}`}
        theme={theme}
        label={card.title}
        leading={
          <MobileResourceIcon
            resource={cardDetails(card, directory)}
            hostId={hostId}
            theme={theme}
            size={28}
          />
        }
        detail={
          lockedWorkspaceId && saved.has(key)
            ? "已在 Deck · 选择后保留或定位"
            : detail
        }
        selected={!!selected[key] || disabledChoice(key)}
        added={disabledChoice(key)}
        onPress={() => choose(card)}
      />
    );
  };
  function chooseBrowser() {
    const url = mobilePageUrl(address);
    if (!workspace || !url) {
      setAddressError("请输入完整的 HTTP 或 HTTPS 地址。");
      return;
    }
    const card = cardForWorkspace(
      workspace,
      { kind: "browser", url },
      url.split("/")[2],
    );
    const key = localCardKey(card);
    if (disabledChoice(key)) {
      setAddressError("此 Workspace 的网页链接已在 Deck 中。");
      return;
    }
    setSelected((previous) => ({ ...previous, [key]: card }));
    setAddress("");
    setAddressError(null);
  }

  const grouped = groupedWorkspaces(creating ? [] : workspaces, (source) => {
    const origin = workspaceLabel(source);
    if (workspaceList) {
      return matches(origin) ? (
        <ChoiceRow
          theme={theme}
          label={source.title || source.name}
          leading={workspaceIcon(source)}
          testID="mobile-workspace-choice"
          onPress={() => setWorkspace(source.id)}
        />
      ) : null;
    }
    if (!needsWorkspace && (!workspace || source.id === workspace.id)) {
      const filtered = (choices.get(source.id) ?? []).filter(
        ({ card, detail }) =>
          matches(`${origin} ${card.title} ${detail ?? ""}`),
      );
      return filtered.length ? filtered.map(renderChoice) : null;
    }
    return null;
  });
  const selectedBrowserLinks = selectedCards.filter(
    ({ target, workspaceId: id }) =>
      target.kind === "browser" && id === workspaceId,
  );
  const showProjectGroups = workspaceList || !needsWorkspace;

  const list = (
    <View style={s.fill}>
      <View style={[s.pageInset, { gap: 8, paddingBottom: 7 }]}>
        <MobileCategories
          values={mobileKinds}
          selected={kind}
          onSelect={showKind}
          theme={theme}
        />
        <View style={[s.row, { flexWrap: "wrap" }]}>
          {(kind !== "browser" || workspaceList) && (
            <TextInput
              testID="mobile-resource-search"
              accessibilityLabel={
                workspaceList ? "搜索 Project 或 Workspace" : "搜索资源"
              }
              placeholder={
                workspaceList ? "搜索 Project 或 Workspace" : "搜索资源"
              }
              placeholderTextColor={colors.foregroundMuted}
              value={query}
              onChangeText={setQuery}
              style={[
                s.input,
                {
                  flexBasis: 0,
                  color: colors.foreground,
                  borderColor: colors.border,
                },
              ]}
            />
          )}
          <View style={{ maxWidth: "56%" }}>
            <MobileAction
              theme={theme}
              label={
                workspace?.title ||
                workspace?.name ||
                (lockedWorkspaceId ? "绑定工作区" : "全部空间")
              }
              testID="mobile-workspace-filter"
              disabled={!!lockedWorkspaceId}
              icon={workspace ? workspaceIcon(workspace, 24) : "Folder"}
              onPress={() => {
                setQuery("");
                setChoosingWorkspace(!workspaceList);
              }}
            />
          </View>
        </View>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={s.fill}
        contentContainerStyle={[s.pageInset, { paddingBottom: 16, gap: 12 }]}
      >
        {kind === "agent" &&
          !workspaceList &&
          (!lockedWorkspaceId || workspace) && (
            <ChoiceRow
              testID="mobile-picker-new-agent"
              label="新建 Agent"
              theme={theme}
              leading={<Icon name="Plus" size={20} color={colors.accent} />}
              onPress={() => setCreating(true)}
            />
          )}
        {showProjectGroups && (
          <>
            {workspaceList && !needsWorkspace && (
              <ChoiceRow
                theme={theme}
                label="全部空间"
                icon="Layers"
                onPress={() => setWorkspace(null)}
              />
            )}
            {Array.from(grouped, ([projectId, group]) => {
              const { source } = group[0];
              const { projectName, revision } = projectIdentity(
                workspaceIdentity(source),
                directory,
                source,
              );
              return (
                <View key={projectId} style={{ gap: 6 }}>
                  <View style={s.row}>
                    <MobileProjectIcon
                      hostId={hostId}
                      projectId={projectId}
                      projectName={projectName}
                      size={24}
                      revision={revision}
                      theme={theme}
                    />
                    <Text
                      accessibilityRole="header"
                      style={[s.title, { color: colors.foreground }]}
                    >
                      {projectName}
                    </Text>
                  </View>
                  {group.map(({ source: owner, rows }) => (
                    <View
                      key={owner.id}
                      style={{
                        gap: 5,
                        marginLeft: 11,
                        paddingLeft: 11,
                        borderLeftWidth: 1,
                        borderColor: colors.border,
                      }}
                    >
                      {!workspaceList && (
                        <View style={[s.row, { marginVertical: 3 }]}>
                          {workspaceIcon(owner, 26)}
                          <Text
                            accessibilityRole="header"
                            numberOfLines={1}
                            style={[
                              s.caption,
                              {
                                flexShrink: 1,
                                color: colors.foreground,
                                fontWeight: "600",
                              },
                            ]}
                          >
                            {owner.title || owner.name}
                          </Text>
                        </View>
                      )}
                      {rows}
                    </View>
                  ))}
                </View>
              );
            })}
            {!grouped.size && !directoryError && (
              <MobileMessage
                theme={theme}
                text={!directory ? "正在读取资源…" : "没有匹配的资源。"}
              />
            )}
          </>
        )}
        {!showProjectGroups && workspace && kind === "file" && (
          <>
            <View style={[s.row, { flexWrap: "wrap" }]}>
              {folder !== "." && (
                <MobileAction
                  theme={theme}
                  label="上一级"
                  icon="ChevronLeft"
                  onPress={() => {
                    setFolder(folder.split("/").slice(0, -1).join("/") || ".");
                    setQuery("");
                  }}
                />
              )}
              <Text style={[s.caption, { color: colors.foregroundMuted }]}>
                {folder === "." ? "Workspace 根目录" : folder}
              </Text>
            </View>
            {fileDirectory.isPending ? (
              <MobileMessage theme={theme} text="正在读取目录…" />
            ) : null}
            {fileDirectory.isError && (
              <MobileMessage
                theme={theme}
                error
                text={fileDirectory.error.message}
              />
            )}
            {(fileDirectory.data ?? [])
              .filter(({ name, path }) => matches(`${name} ${path}`))
              .map((entry) =>
                entry.kind === "directory" ? (
                  <ChoiceRow
                    key={entry.path}
                    theme={theme}
                    label={entry.name}
                    icon="Folder"
                    onPress={() => {
                      setFolder(entry.path);
                      setQuery("");
                    }}
                  />
                ) : (
                  renderChoice({
                    card: cardForWorkspace(
                      workspace,
                      { kind: "file", path: entry.path },
                      entry.name,
                    ),
                    detail: entry.path,
                  })
                ),
              )}
            {fileDirectory.isSuccess &&
              !fileDirectory.data.some(({ name, path }) =>
                matches(`${name} ${path}`),
              ) && (
                <MobileMessage theme={theme} text="当前目录没有匹配的文件。" />
              )}
          </>
        )}
        {!showProjectGroups && workspace && kind === "browser" && (
          <>
            <MobileMessage
              theme={theme}
              text="添加网页链接后，连接同一主机的设备都可以打开。"
            />
            <View style={[s.row, { flexWrap: "wrap" }]}>
              <TextInput
                accessibilityLabel="网页地址"
                testID="mobile-browser-address"
                value={address}
                onChangeText={(value) => {
                  setAddress(value);
                  setAddressError(null);
                }}
                placeholder="https://example.com"
                placeholderTextColor={colors.foregroundMuted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={[
                  s.input,
                  { color: colors.foreground, borderColor: colors.border },
                ]}
              />
              <MobileAction
                theme={theme}
                label="选中链接"
                icon="Link"
                onPress={chooseBrowser}
              />
            </View>
            {addressError && (
              <MobileMessage theme={theme} text={addressError} error />
            )}
            {selectedBrowserLinks.map((card) =>
              renderChoice({
                card,
                detail: card.target.kind === "browser" ? card.target.url : "",
              }),
            )}
          </>
        )}
      </ScrollView>
      <View style={[s.footer, { borderColor: colors.border }]}>
        <Text style={[s.caption, { color: colors.foregroundMuted }]}>
          已选 {selectedCards.length} 项
        </Text>
        <View style={[s.row, { flexWrap: "wrap", justifyContent: "flex-end" }]}>
          {pendingRunningCards.length > 0 && (
            <MobileAction
              testID="mobile-picker-add-running"
              theme={theme}
              icon="Activity"
              label={`加入运行中 (${pendingRunningCards.length})`}
              disabled={saving}
              onPress={() => onAdd(pendingRunningCards)}
            />
          )}
          <MobileAction
            testID="mobile-picker-add"
            theme={theme}
            label="添加到 Deck"
            primary
            disabled={!selectedCards.length}
            busy={saving}
            onPress={() => onAdd(selectedCards)}
          />
        </View>
      </View>
    </View>
  );
  return (
    <MobileSheet
      title={creating ? "新建 Agent" : "添加到 Deck"}
      expanded={expanded}
      icon={<Icon name="Plus" size={19} color={colors.accent} />}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {destination && (
        <View pointerEvents={busy ? "none" : "auto"} style={s.pageInset}>
          {destination}
        </View>
      )}
      {error && <MobileMessage theme={theme} text={error} error />}
      {directoryError && !directory && (
        <MobileMessage theme={theme} text={directoryError} error />
      )}
      {creating ? (
        <MobileAgentCreator
          {...{ hostId, theme, directory, defaultAgentId, busy, onCreated }}
          defaultWorkspaceId={workspace?.id ?? defaultWorkspaceId}
          disabled={saving}
          onBusy={setBusy}
          onBack={() => setCreating(false)}
        />
      ) : (
        list
      )}
    </MobileSheet>
  );
}
