import { useSettings, type PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { Pressable, SectionList, Text, View } from "react-native";
import {
  appendMobileCards,
  isWorkspaceRelativePath,
  mobileCardKey,
  mobileDeckSettings,
  type MobileCard,
  type MobileKind,
} from "../../shared/mobile-deck";
import type { Target } from "../../shared/model";
import { DeckIcon } from "../deck-icon";
import { useDirectory } from "../directory";
import { cardDetails, cardForWorkspace, useMobileDeckMutation } from "./data";
import {
  MobileBrowser,
  MobileFile,
  MobileTerminal,
  MobileAgentPanel,
  type FileDraft,
  useMobileWebBridge,
} from "./panels";
import { MobilePicker } from "./picker";
import {
  KindIcon,
  MobileAction,
  MobileCategories,
  MobileIconAction,
  MobileMessage,
  MobileProjectIcon,
  MobileSheet,
  SourceLine,
  kindLabels,
  mobileKinds,
  mobileStyles as s,
  type MobileTheme,
} from "./ui";

const categories = ["all", ...mobileKinds] as const;
const emptyCards: MobileCard[] = [];
type Category = (typeof categories)[number];
type Drawer =
  | { type: "add" }
  | { type: "resource"; card: MobileCard; parent?: MobileCard; saved: boolean };
type CardDetails = ReturnType<typeof cardDetails>;

export function MobileDeck(props: PluginScreenProps) {
  if (typeof useSettings !== "function") {
    return (
      <MobileMessage
        theme={props.theme}
        text="请升级 Paseo 客户端以使用移动 Deck。"
      />
    );
  }
  return <MobileHostDeck key={props.host.id} {...props} />;
}

function MobileHostDeck({ host, theme, navigation }: PluginScreenProps) {
  const { colors } = theme;
  const toast = useToast();
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [category, setCategory] = useState<Category>("all");
  const [saving, setSaving] = useState(false);
  const committing = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [fileDrafts, setFileDrafts] = useState<Record<string, FileDraft>>({});
  const [terminalInputs, setTerminalInputs] = useState<Record<string, string>>(
    {},
  );
  const { data: webBridge, isLoading: loadingWebBridge } = useMobileWebBridge();
  const expandedWebSheet = webBridge?.supportsMobileSheetLayout === true;
  const directory = useDirectory(
    host.id,
    true,
    drawer?.type === "add",
    undefined,
    true,
  );
  const settings = useSettings(mobileDeckSettings);
  const updateCards = useMobileDeckMutation();
  const cards =
    settings.status === "ready" ? settings.values.cards : emptyCards;
  const sections = (category === "all" ? mobileKinds : [category]).flatMap(
    (kind) => {
      const data = cards.filter(({ target }) => target.kind === kind);
      return data.length ? [{ kind, key: kind, data }] : [];
    },
  );
  const activeCard =
    drawer?.type === "resource"
      ? cardDetails(drawer.card, directory.data)
      : null;
  const activeKey = activeCard ? mobileCardKey(activeCard) : "";
  const unavailable =
    settings.status === "error" || settings.status === "invalid"
      ? settings.error
      : null;

  function closeDrawer() {
    if (!committing.current) {
      setDrawer(null);
      setError(null);
    }
  }
  async function commit(
    update: (current: MobileCard[]) => MobileCard[],
    success?: () => void,
  ) {
    if (committing.current) return;
    committing.current = true;
    setSaving(true);
    setError(null);
    try {
      await updateCards(update);
      await settings.reload();
      setDrawer(null);
      success?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
      committing.current = false;
    }
  }
  function addCards(selected: MobileCard[]) {
    if (!selected.length) return;
    void commit(
      (current) => appendMobileCards(current, selected),
      () => {
        if (
          category !== "all" &&
          selected.some(({ target }) => target.kind !== category)
        )
          setCategory("all");
        toast.show("已添加到 Deck");
      },
    );
  }
  function removeCard(key: string) {
    void commit((current) =>
      current.filter((card) => mobileCardKey(card) !== key),
    );
  }

  const activeAgentId =
    activeCard?.target.kind === "agent" ? activeCard.target.agentId : undefined;
  const openAgent = navigation?.openAgent;
  const openOriginal =
    activeAgentId && openAgent
      ? () => {
          closeDrawer();
          openAgent({ agentId: activeAgentId, serverId: host.id });
        }
      : undefined;

  function openNativeTarget(
    target: Target,
    workspaceId = activeCard?.workspaceId,
  ) {
    if (!activeCard || !workspaceId) return;
    const workspace = directory.data?.workspaces.find(
      ({ id }) => id === workspaceId,
    );
    if (!workspace) {
      toast.error("此 Workspace 已不可用。");
      return;
    }
    const parent =
      drawer?.type === "resource" ? (drawer.parent ?? drawer.card) : activeCard;
    let card: MobileCard | null = null;
    if (target.kind === "agent") {
      const title =
        directory.data?.agents.find(({ id }) => id === target.agentId)?.title ||
        "Agent";
      card = cardForWorkspace(workspace, target, title);
    } else if (target.kind === "file") {
      const root = workspace.workspaceDirectory
        ?.replace(/\\/g, "/")
        .replace(/\/+$/, "");
      const path = target.path.replace(/\\/g, "/");
      const relative =
        root && path.startsWith(`${root}/`)
          ? path.slice(root.length + 1)
          : path;
      if (isWorkspaceRelativePath(relative)) {
        card = cardForWorkspace(
          workspace,
          { kind: "file", path: relative },
          relative.split("/").at(-1) || relative,
        );
      }
    }
    if (card) setDrawer({ type: "resource", card, parent, saved: false });
    else if (navigation?.openWorkspace) {
      closeDrawer();
      navigation.openWorkspace({ workspaceId, serverId: host.id });
    }
  }
  function updateFileDraft(
    update: (previous: FileDraft | undefined) => FileDraft | undefined,
  ) {
    setFileDrafts((previous) => {
      const draft = update(previous[activeKey]);
      if (draft) return { ...previous, [activeKey]: draft };
      const next = { ...previous };
      delete next[activeKey];
      return next;
    });
  }

  return (
    <View
      testID="mobile-deck"
      style={[s.fill, { backgroundColor: colors.surface0 }]}
    >
      <View style={[s.pageInset, s.row, { minHeight: 52, paddingVertical: 4 }]}>
        <DeckIcon size={28} color={colors.foreground} />
        <View style={s.textColumn}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.foreground,
              fontSize: 20,
              fontWeight: "700",
            }}
          >
            Deck
          </Text>
        </View>
        <MobileAction
          theme={theme}
          label="添加"
          icon="Plus"
          primary
          testID="mobile-deck-add"
          disabled={settings.status !== "ready"}
          onPress={() => setDrawer({ type: "add" })}
        />
      </View>
      <View style={s.pageInset}>
        <MobileCategories
          values={categories}
          selected={category}
          onSelect={setCategory}
          theme={theme}
        />
      </View>
      {unavailable && (
        <View style={s.pageInset}>
          <MobileMessage theme={theme} error text={unavailable} />
          <MobileAction
            theme={theme}
            label="重试"
            onPress={() => void settings.reload()}
          />
        </View>
      )}
      <SectionList
        sections={sections}
        style={s.fill}
        contentContainerStyle={[
          s.pageInset,
          { paddingTop: 2, paddingBottom: 16 },
        ]}
        stickySectionHeadersEnabled={false}
        keyExtractor={mobileCardKey}
        renderSectionHeader={({ section }) => (
          <View style={[s.row, { paddingTop: 6, marginBottom: 4 }]}>
            <KindIcon kind={section.kind} theme={theme} />
            <Text
              accessibilityRole="header"
              style={[
                s.caption,
                { color: colors.foregroundMuted, flex: 1, fontWeight: "600" },
              ]}
            >
              {kindLabels[section.kind]}
            </Text>
            <Text style={[s.caption, { color: colors.foregroundMuted }]}>
              {section.data.length}
            </Text>
          </View>
        )}
        renderItem={({ item }) => {
          const card = cardDetails(item, directory.data);
          const dirty = !!fileDrafts[mobileCardKey(item)];
          return (
            <ResourceCard
              card={card}
              dirty={dirty}
              hostId={host.id}
              theme={theme}
              onPress={() =>
                setDrawer({ type: "resource", card: item, saved: true })
              }
            />
          );
        }}
        ListEmptyComponent={
          !unavailable ? (
            <MobileMessage
              theme={theme}
              text={
                settings.status === "loading"
                  ? "正在读取 Deck…"
                  : !cards.length
                    ? "点「添加」，选择已有资源放入 Deck。"
                    : "这个分类还没有卡片。"
              }
            />
          ) : null
        }
      />
      {drawer && loadingWebBridge && (
        <MobileMessage theme={theme} text="正在打开抽屉…" />
      )}
      {drawer?.type === "add" && !loadingWebBridge && (
        <MobileSheet
          title="添加到 Deck"
          layout={expandedWebSheet ? "picker" : undefined}
          onClose={closeDrawer}
          icon={<Icon name="Plus" size={19} color={colors.accent} />}
        >
          <MobilePicker
            theme={theme}
            hostId={host.id}
            directory={directory.data}
            directoryError={directory.error?.message ?? null}
            initialKind={category === "all" ? "agent" : category}
            cards={cards}
            saving={saving}
            error={error}
            onAdd={addCards}
          />
        </MobileSheet>
      )}
      {drawer?.type === "resource" && activeCard && !loadingWebBridge && (
        <MobileSheet
          title={activeCard.title}
          layout={expandedWebSheet ? "resource" : undefined}
          onClose={closeDrawer}
        >
          <ResourceDrawerHeader
            key={activeKey}
            card={activeCard}
            theme={theme}
            saving={saving}
            onClose={expandedWebSheet ? closeDrawer : undefined}
            onOpenOriginal={openOriginal}
            onRemove={drawer.saved ? () => removeCard(activeKey) : undefined}
            onBack={
              drawer.parent &&
              (() => {
                const parent = drawer.parent;
                if (!parent) return;
                setDrawer({
                  type: "resource",
                  card: parent,
                  saved: cards.some(
                    (card) => mobileCardKey(card) === mobileCardKey(parent),
                  ),
                });
              })
            }
          />
          {error && <MobileMessage theme={theme} error text={error} />}
          <View key={activeKey} style={s.fill}>
            {activeCard.target.kind === "agent" && (
              <MobileAgentPanel
                card={activeCard}
                hostId={host.id}
                theme={theme}
                webBridge={webBridge}
                onClose={closeDrawer}
                onOpenOriginal={openOriginal}
                onOpenTarget={openNativeTarget}
              />
            )}
            {activeCard.target.kind === "terminal" && (
              <MobileTerminal
                terminalId={activeCard.target.terminalId}
                hostId={host.id}
                theme={theme}
                input={terminalInputs[activeKey] ?? ""}
                onChangeInput={(input) =>
                  setTerminalInputs((previous) => ({
                    ...previous,
                    [activeKey]: input,
                  }))
                }
              />
            )}
            {activeCard.target.kind === "file" && (
              <MobileFile
                path={activeCard.target.path}
                workspaceId={activeCard.workspaceId}
                hostId={host.id}
                theme={theme}
                draft={fileDrafts[activeKey]}
                onChangeDraft={updateFileDraft}
              />
            )}
            {activeCard.target.kind === "browser" && (
              <MobileBrowser url={activeCard.target.url} theme={theme} />
            )}
          </View>
        </MobileSheet>
      )}
    </View>
  );
}

function ResourceDrawerHeader({
  card,
  theme,
  saving,
  onOpenOriginal,
  onRemove,
  onBack,
  onClose,
}: {
  card: CardDetails;
  theme: MobileTheme;
  saving: boolean;
  onOpenOriginal?(): void;
  onRemove?(): void;
  onBack?(): void;
  onClose?(): void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { colors } = theme;

  return (
    <View
      style={[
        s.pageInset,
        { borderBottomWidth: 1, borderColor: colors.border },
      ]}
    >
      <View style={[s.row, { minHeight: 32 }]}>
        {onBack && (
          <MobileIconAction
            theme={theme}
            icon="ChevronLeft"
            label="返回"
            onPress={onBack}
          />
        )}
        <View style={s.textColumn}>
          <SourceLine
            {...card}
            theme={theme}
            detail={card.target.kind === "browser" ? undefined : card.detail}
          />
        </View>
        {(onOpenOriginal || onRemove) && (
          <MobileIconAction
            theme={theme}
            label="卡片操作"
            icon="Ellipsis"
            expanded={expanded}
            testID="mobile-card-actions"
            onPress={() => setExpanded((current) => !current)}
          />
        )}
        {onClose && (
          <MobileIconAction
            theme={theme}
            label="关闭抽屉"
            icon="X"
            testID="mobile-resource-close"
            onPress={onClose}
          />
        )}
      </View>
      {expanded && (
        <View style={[s.row, { justifyContent: "flex-end", flexWrap: "wrap" }]}>
          {onOpenOriginal && (
            <MobileAction
              theme={theme}
              label="打开原会话"
              icon="ArrowUpRight"
              quiet
              disabled={saving}
              testID="mobile-open-original-agent"
              onPress={onOpenOriginal}
            />
          )}
          {onRemove && (
            <MobileAction
              theme={theme}
              label="移除卡片"
              icon="Trash2"
              quiet
              busy={saving}
              testID="mobile-remove-card"
              onPress={onRemove}
            />
          )}
        </View>
      )}
    </View>
  );
}

function ResourceCard({
  card,
  dirty,
  hostId,
  theme,
  onPress,
}: {
  card: CardDetails;
  dirty: boolean;
  hostId: string;
  theme: MobileTheme;
  onPress(): void;
}) {
  const { colors } = theme;
  const status = dirty ? "未保存" : card.status;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`打开 ${card.title}，${card.projectName} / ${card.workspaceName}${status ? `，${status}` : ""}`}
      testID={`mobile-card-${card.target.kind}`}
      onPress={onPress}
      style={({ pressed }) => [
        s.tile,
        {
          marginBottom: 4,
          paddingVertical: 6,
          minHeight: 56,
          borderColor: colors.border,
          backgroundColor: pressed ? colors.surface2 : colors.surface1,
        },
      ]}
    >
      <MobileProjectIcon {...card} hostId={hostId} theme={theme} size={30} />
      <View style={s.textColumn}>
        <View style={s.row}>
          <Text
            numberOfLines={1}
            style={[
              s.title,
              { flex: 1, minWidth: 0, color: colors.foreground },
            ]}
          >
            {card.title}
          </Text>
          {status && (
            <Text
              numberOfLines={1}
              style={[
                s.caption,
                {
                  maxWidth: "35%",
                  color: dirty ? colors.statusWarning : colors.foregroundMuted,
                },
              ]}
            >
              {status}
            </Text>
          )}
        </View>
        <SourceLine
          {...card}
          theme={theme}
          detail={card.target.kind === "browser" ? undefined : card.detail}
        />
      </View>
      <Icon name="ChevronUp" size={15} color={colors.foregroundMuted} />
    </Pressable>
  );
}
