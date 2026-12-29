import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import {
  BackHandler,
  Platform,
  Pressable,
  SectionList,
  Text,
  View,
} from "react-native";
import { OpenFileInBrowser } from "../file-preview";
import {
  mobileCardKind,
  mobileCardKey,
  type MobileCard,
} from "../../shared/mobile-deck";
import { paneFromMobileCard } from "../../shared/board-sync";
import { boardGeometry } from "../../shared/layout";
import {
  activateTab,
  addPane,
  moveTab,
  removeTab,
  resourceKey,
  type Board,
  type Pane,
  type Target,
} from "../../shared/model";
import type { BoardEdit } from "../board-sync";
import {
  editBoard,
  readBoardSnapshot,
  refreshBoardSync,
  subscribeBoardSnapshot,
  useBoardSyncStatus,
} from "../board-state";
import { MobileResourceIcon } from "./resource-icon";
import { DeckIcon } from "../deck-icon";
import { useDirectory } from "../directory";
import { focusControl, scheduleFrame } from "../web";
import {
  type CardDetails,
  cardDetails,
  cardForPane,
  cardForWorkspace,
  mobileFilePath,
  paneIdentity,
} from "./data";
import {
  MobileBrowser,
  MobileFile,
  MobileTerminal,
  MobileAgentPanel,
  type FileDraft,
  useMobileWebBridge,
} from "./panels";
import { AgentHeader, AgentPager, useAgentHeader } from "./agent-focus";
import { agentTabIds } from "./agent-navigation";
import { MobilePicker } from "./picker";
import {
  MobileAction,
  MobileCategories,
  MobileIconAction,
  MobileMessage,
  MobileSheet,
  SourceLine,
  mobileKinds,
  mobileStyles as s,
  mobileTouchSize,
  type MobileTheme,
} from "./ui";

const categories = ["all", ...mobileKinds] as const;
type Category = (typeof categories)[number];
type Sheet = { type: "add"; groupId: string } | { type: "agents" | "actions" };
type Drawer =
  | { type: "resource"; card: MobileCard; parent?: MobileCard; tabId?: string }
  | { type: "unavailable"; pane: Pane };

export function MobileDeck(props: PluginScreenProps) {
  return <MobileHostDeck key={props.host.id} {...props} />;
}

function MobileHostDeck({
  host,
  theme,
  navigation,
  layout,
}: PluginScreenProps) {
  const { colors } = theme;
  const toast = useToast();
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const header = useAgentHeader(layout.compact);
  const [category, setCategory] = useState<Category>("all");
  const [error, setError] = useState<string | null>(null);
  const [fileDrafts, setFileDrafts] = useState<Record<string, FileDraft>>({});
  const [terminalInputs, setTerminalInputs] = useState<Record<string, string>>(
    {},
  );
  const { data: webBridge, isLoading: loadingWebBridge } = useMobileWebBridge();
  const expandedWebPicker = webBridge?.supportsMobileSheetLayout === true;
  const directory = useDirectory(
    host.id,
    true,
    sheet?.type === "add",
    undefined,
    true,
  );
  const board = useSyncExternalStore(
    subscribeBoardSnapshot,
    () => readBoardSnapshot(host.id),
    () => readBoardSnapshot(host.id),
  );
  const sync = useBoardSyncStatus(host.id);
  const canEdit = sync.status === "ready";
  const items = useMemo(
    () =>
      new Map(
        board.panes.map((pane) => [
          pane.id,
          { pane, card: cardForPane(pane, directory.data) },
        ]),
      ),
    [board.panes, directory.data],
  );
  const cards = Array.from(items.values()).flatMap(({ card }) =>
    card ? [card] : [],
  );
  const splitOptions = board.groups.map((group, index) => ({
    value: group.id,
    label: `分屏 ${index + 1}`,
  }));
  const sections = board.groups.flatMap((group, index) => {
    const data = group.tabIds
      .map((id) => items.get(id)!)
      .filter(
        ({ card }) =>
          category === "all" || (card && mobileCardKind(card) === category),
      );
    return data.length || (category === "all" && board.groups.length > 1)
      ? [
          {
            key: group.id,
            index,
            data,
            count: group.tabIds.length,
            activeTabId: group.activeTabId,
          },
        ]
      : [];
  });
  const agentTabs = useMemo(() => agentTabIds(board), [board]);
  const savedTab =
    drawer?.type === "resource" && drawer.tabId
      ? items.get(drawer.tabId)
      : undefined;
  const activeCard =
    drawer?.type === "resource"
      ? cardDetails(savedTab?.card ?? drawer.card, directory.data)
      : null;
  const agentIndex = savedTab ? agentTabs.indexOf(savedTab.pane.id) : -1;
  const activeGroup =
    savedTab &&
    board.groups.find((group) => group.tabIds.includes(savedTab.pane.id));
  const activeKey = activeCard ? mobileCardKey(activeCard) : "";
  const resourceOpen =
    drawer?.type === "resource" && activeCard !== null && !loadingWebBridge;
  const unavailable =
    sync.status === "error"
      ? sync.error
      : sync.status === "local"
        ? "请升级 Paseo 主机以在移动端同步 Deck。"
        : null;

  const closeSheet = useCallback(() => {
    setSheet(null);
    setError(null);
  }, []);
  const closeDrawer = useCallback(() => {
    setDrawer(null);
    setSheet(null);
    setError(null);
  }, []);
  const parent = drawer?.type === "resource" ? drawer.parent : undefined;
  const backToParent = useCallback(
    (parent: MobileCard) => {
      const tab = Array.from(items.values()).find(
        ({ card }) => card && mobileCardKey(card) === mobileCardKey(parent),
      );
      setError(null);
      if (canEdit && tab)
        editBoard(host.id, (current) => activateTab(current, tab.pane.id));
      setDrawer({ type: "resource", card: parent, tabId: tab?.pane.id });
    },
    [items, canEdit, host.id],
  );
  const back = useCallback(() => {
    if (sheet) return closeSheet();
    if (parent) return backToParent(parent);
    closeDrawer();
  }, [sheet, parent, backToParent, closeDrawer, closeSheet]);
  useEffect(() => {
    if (!resourceOpen || sheet) return;
    if (Platform.OS === "android") {
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          back();
          return true;
        },
      );
      return () => subscription.remove();
    }
  }, [resourceOpen, sheet, back]);

  useEffect(() => {
    // A resource opened from a sheet replaces the focused menu item.
    if (resourceOpen && !sheet)
      return scheduleFrame(() => focusControl("mobile-resource-close"));
  }, [resourceOpen, activeKey, sheet]);

  function onResourceKeyDown(
    event: KeyboardEvent & { nativeEvent: { isComposing?: boolean } },
  ) {
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    back();
  }

  function commit(update: BoardEdit, close = true) {
    setError(null);
    try {
      const next = editBoard(host.id, update);
      if (close) closeDrawer();
      return next;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
  }
  function addCards(selected: MobileCard[]) {
    if (!selected.length || sheet?.type !== "add") return;
    const targetGroup = sheet.groupId;
    const prefix = `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const panes = selected.map((card, index) =>
      paneFromMobileCard(card, host.id, `${prefix}-${index}`),
    );
    const nextBoard = commit((current) => {
      const groupId =
        current.groups.find(({ id }) => id === targetGroup)?.id ??
        current.groups[0].id;
      return panes.reduce(
        (next, pane, index) =>
          addPane(next, pane, {
            groupId,
            background: !resourceOpen || index !== 0,
          }),
        current,
      );
    }, !resourceOpen);
    if (!nextBoard) return;
    if (resourceOpen) {
      // An item might already exist if another device added it with the picker open.
      const firstKey = resourceKey(panes[0]);
      const added = nextBoard.panes.find(
        (pane) => resourceKey(pane) === firstKey,
      );
      closeSheet();
      setDrawer({
        type: "resource",
        card: selected[0],
        tabId: added?.id,
        parent: selected[0].target.kind === "agent" ? undefined : activeCard,
      });
    }
    if (
      category !== "all" &&
      selected.some((card) => mobileCardKind(card) !== category)
    )
      setCategory("all");
    toast.show("已添加到 Deck");
  }
  function openCard(pane: Pane, card: MobileCard | null, parent?: MobileCard) {
    closeSheet();
    if (canEdit) editBoard(host.id, (current) => activateTab(current, pane.id));
    setDrawer(
      card
        ? { type: "resource", card, tabId: pane.id, parent }
        : { type: "unavailable", pane },
    );
  }

  function selectAgent(id: string) {
    const entry = items.get(id);
    if (entry?.card?.target.kind === "agent") openCard(entry.pane, entry.card);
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
      const relative = mobileFilePath(
        target.path,
        workspace.workspaceDirectory,
      );
      if (relative) {
        card = cardForWorkspace(
          workspace,
          { kind: "file", path: relative },
          relative.split("/").at(-1) || relative,
        );
      }
    }
    if (card) setDrawer({ type: "resource", card, parent });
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

  function removeCard(id: string) {
    const neighbor =
      agentIndex >= 0
        ? items.get(agentTabs[agentIndex + 1] ?? agentTabs[agentIndex - 1])
        : null;
    if (!neighbor?.card) {
      if (commit((current) => removeTab(current, id), !parent) && parent) {
        closeSheet();
        backToParent(parent);
      }
      return;
    }
    if (
      commit(
        (current) => activateTab(removeTab(current, id), neighbor.pane.id),
        false,
      )
    ) {
      closeSheet();
      setDrawer({
        type: "resource",
        card: neighbor.card,
        tabId: neighbor.pane.id,
      });
    }
  }
  const removeCurrent =
    canEdit && savedTab ? () => removeCard(savedTab.pane.id) : undefined;
  const moveCurrent =
    canEdit && savedTab && activeGroup && splitOptions.length > 1
      ? {
          groupId: activeGroup.id,
          options: splitOptions,
          select: (groupId: string) => {
            if (
              commit(
                (current) => moveTab(current, savedTab.pane.id, groupId),
                false,
              )
            )
              closeSheet();
          },
        }
      : undefined;

  const deckContent = (
    <>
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
          disabled={!canEdit}
          onPress={() => setSheet({ type: "add", groupId: board.groups[0].id })}
        />
      </View>
      {board.groups.length > 1 && (
        <MobileLayoutPreview board={board} theme={theme} />
      )}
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
          {sync.status === "error" && (
            <MobileAction
              theme={theme}
              label="重试"
              onPress={() => void refreshBoardSync(host.id)}
            />
          )}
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
        keyExtractor={({ pane }) => pane.id}
        renderSectionHeader={({ section }) => (
          <View style={[s.row, { paddingTop: 6, marginBottom: 4 }]}>
            <Text
              accessibilityRole="header"
              testID={`mobile-split-${section.key}`}
              style={[
                s.caption,
                { color: colors.foregroundMuted, flex: 1, fontWeight: "600" },
              ]}
            >
              分屏 {section.index + 1}
            </Text>
            <Text style={[s.caption, { color: colors.foregroundMuted }]}>
              {section.count ? `${section.data.length} 个 Tab` : "空分屏"}
            </Text>
          </View>
        )}
        renderItem={({ item: { pane, card }, section }) => {
          const active = section.activeTabId === pane.id;
          return card ? (
            <ResourceCard
              card={cardDetails(card, directory.data)}
              dirty={!!fileDrafts[mobileCardKey(card)]}
              active={active}
              hostId={host.id}
              theme={theme}
              onPress={() => openCard(pane, card)}
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => openCard(pane, null)}
              style={({ pressed }) => [
                s.tile,
                {
                  marginBottom: 4,
                  borderColor: active ? colors.accent : colors.border,
                  backgroundColor: pressed ? colors.surface2 : colors.surface1,
                },
              ]}
            >
              <MobileResourceIcon
                resource={paneIdentity(pane, directory.data)}
                hostId={host.id}
                theme={theme}
              />
              <View style={s.textColumn}>
                <Text
                  numberOfLines={1}
                  style={[s.title, { color: colors.foreground }]}
                >
                  {pane.title}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[s.caption, { color: colors.foregroundMuted }]}
                >
                  {pane.workspaceName}
                </Text>
              </View>
              <Icon name="ChevronUp" size={15} color={colors.foregroundMuted} />
            </Pressable>
          );
        }}
        ListEmptyComponent={
          !unavailable ? (
            <MobileMessage
              theme={theme}
              text={
                sync.status === "loading"
                  ? "正在读取 Deck…"
                  : !board.panes.length
                    ? "点「添加」，选择已有资源放入 Deck。"
                    : "这个分类还没有卡片。"
              }
            />
          ) : null
        }
      />
    </>
  );

  return (
    <View
      ref={header.anchor}
      onLayout={header.measure}
      testID="mobile-deck"
      style={[s.fill, { backgroundColor: colors.surface0 }]}
    >
      <View style={[s.fill, resourceOpen && { display: "none" }]}>
        {deckContent}
      </View>
      {(drawer || sheet) && loadingWebBridge && (
        <MobileMessage theme={theme} text="正在打开抽屉…" />
      )}
      {sheet?.type === "add" && !loadingWebBridge && (
        <MobileSheet
          title="添加到 Deck"
          expanded={expandedWebPicker}
          onClose={closeSheet}
          icon={<Icon name="Plus" size={19} color={colors.accent} />}
        >
          {splitOptions.length > 1 && (
            <View style={s.pageInset}>
              <SplitPicker
                label="添加到分屏"
                theme={theme}
                value={
                  splitOptions.find(({ value }) => value === sheet.groupId)
                    ?.value ?? splitOptions[0].value
                }
                options={splitOptions}
                onSelect={(groupId) => setSheet({ type: "add", groupId })}
              />
            </View>
          )}
          <MobilePicker
            theme={theme}
            hostId={host.id}
            directory={directory.data}
            directoryError={directory.error?.message ?? null}
            initialKind={
              activeAgentId || category === "all" ? "agent" : category
            }
            cards={cards}
            saving={!canEdit}
            error={error ?? unavailable}
            onAdd={addCards}
          />
        </MobileSheet>
      )}
      {drawer?.type === "unavailable" && !loadingWebBridge && (
        <MobileSheet
          title={drawer.pane.title}
          onClose={closeDrawer}
          expanded={false}
        >
          <MobileMessage theme={theme} text="此 Tab 在桌面版 Deck 中打开。" />
          <View
            style={[
              s.pageInset,
              s.row,
              { flexWrap: "wrap", paddingBottom: 12 },
            ]}
          >
            {navigation?.openWorkspace && (
              <MobileAction
                theme={theme}
                label="打开工作区"
                icon="ArrowUpRight"
                onPress={() => {
                  const { workspaceId } = drawer.pane;
                  closeDrawer();
                  navigation.openWorkspace({ workspaceId, serverId: host.id });
                }}
              />
            )}
            {canEdit && (
              <MobileAction
                theme={theme}
                label="移除 Tab"
                icon="Trash2"
                onPress={() => {
                  const { id } = drawer.pane;
                  commit((current) => removeTab(current, id));
                }}
              />
            )}
          </View>
        </MobileSheet>
      )}
      {/* Resource panels fill Deck and let their own scroll views handle swipes. */}
      {resourceOpen && (
        <View
          style={[
            s.fill,
            { backgroundColor: colors.surface0 },
            (activeAgentId || parent?.target.kind === "agent") && {
              marginTop: -header.overlap,
            },
          ]}
          role="region"
          accessibilityLabel={activeCard.title}
          onAccessibilityEscape={back}
          testID="mobile-resource-drawer"
          {...(Platform.OS === "web" && { onKeyDown: onResourceKeyDown })}
        >
          {activeAgentId ? (
            <AgentHeader
              theme={theme}
              hostId={host.id}
              card={activeCard}
              index={agentIndex}
              count={agentTabs.length}
              onClose={closeDrawer}
              onBack={parent ? back : undefined}
              onSwitch={() => setSheet({ type: "agents" })}
              onActions={() => setSheet({ type: "actions" })}
            />
          ) : (
            <ResourceDrawerHeader
              key={`header:${activeKey}`}
              hostId={host.id}
              card={activeCard}
              theme={theme}
              onClose={closeDrawer}
              onBack={parent ? back : undefined}
              onRemove={removeCurrent}
              move={moveCurrent}
            />
          )}
          {activeAgentId &&
            (sheet?.type === "agents" || sheet?.type === "actions") && (
              <MobileSheet
                title={
                  sheet.type === "agents" ? "切换 Agent" : activeCard.title
                }
                icon={
                  sheet.type === "actions" ? (
                    <MobileResourceIcon
                      resource={activeCard}
                      hostId={host.id}
                      theme={theme}
                      size={26}
                    />
                  ) : undefined
                }
                onClose={closeSheet}
                expanded={false}
              >
                <ScrollView
                  style={s.fill}
                  contentContainerStyle={[s.pageInset, { paddingBottom: 16 }]}
                  keyboardShouldPersistTaps="handled"
                >
                  {sheet.type === "actions" && (
                    <View style={{ gap: 6, paddingBottom: 8 }}>
                      <SourceLine
                        {...activeCard}
                        detail={activeCard.detail}
                        theme={theme}
                      />
                      <MobileAction
                        theme={theme}
                        icon="MessagesSquare"
                        label="切换 Agent"
                        onPress={() => setSheet({ type: "agents" })}
                      />
                    </View>
                  )}
                  {board.groups.map((group, i) => {
                    const resources = group.tabIds.flatMap((id) => {
                      const entry = items.get(id);
                      if (
                        !entry?.card ||
                        (entry.card.target.kind === "agent") !==
                          (sheet.type === "agents")
                      )
                        return [];
                      const { pane, card } = entry;
                      return [
                        <ResourceCard
                          key={id}
                          hostId={host.id}
                          theme={theme}
                          card={cardDetails(card, directory.data)}
                          dirty={!!fileDrafts[mobileCardKey(card)]}
                          active={id === savedTab?.pane.id}
                          onPress={() =>
                            card.target.kind === "agent"
                              ? selectAgent(id)
                              : openCard(pane, card, activeCard)
                          }
                        />,
                      ];
                    });
                    if (!resources.length) return null;
                    return (
                      <View key={group.id}>
                        <Text
                          style={[
                            s.caption,
                            {
                              fontWeight: "600",
                              color: colors.foregroundMuted,
                              paddingVertical: 8,
                            },
                          ]}
                        >
                          {sheet.type === "actions" ? "Deck 资源 · " : ""}分屏{" "}
                          {i + 1}
                        </Text>
                        {resources}
                      </View>
                    );
                  })}
                  <MobileAction
                    theme={theme}
                    label="添加到 Deck"
                    icon="Plus"
                    disabled={!canEdit}
                    testID="mobile-agent-add"
                    onPress={() =>
                      setSheet({
                        type: "add",
                        groupId: activeGroup?.id ?? board.groups[0].id,
                      })
                    }
                  />
                  {sheet.type === "actions" && (
                    <ResourceActions
                      theme={theme}
                      onOpenOriginal={openOriginal}
                      onRemove={removeCurrent}
                      move={moveCurrent}
                    />
                  )}
                  {error && <MobileMessage theme={theme} error text={error} />}
                </ScrollView>
              </MobileSheet>
            )}
          {error && <MobileMessage theme={theme} error text={error} />}
          <View key={activeAgentId ? "agents" : activeKey} style={s.fill}>
            {activeAgentId && (
              <AgentPager
                // Recreate the native scroll range only when page order changes.
                key={agentIndex < 0 ? activeKey : JSON.stringify(agentTabs)}
                tabs={agentIndex < 0 ? [activeKey] : agentTabs}
                index={Math.max(0, agentIndex)}
                onSelect={selectAgent}
                renderPage={(id, active) => {
                  const card = active ? activeCard : items.get(id)?.card;
                  return (
                    card && (
                      <MobileAgentPanel
                        card={card}
                        preview={!active}
                        hostId={host.id}
                        theme={theme}
                        webBridge={webBridge}
                        onClose={closeDrawer}
                        onOpenOriginal={openOriginal}
                        onOpenTarget={openNativeTarget}
                      />
                    )
                  );
                }}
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
            {activeCard.target.kind === "file" &&
              (activeCard.target.preview ? (
                <View style={s.pageInset}>
                  <MobileMessage
                    theme={theme}
                    text="请在与 Paseo 主机相同的局域网内打开预览。"
                  />
                  <OpenFileInBrowser
                    theme={theme}
                    path={activeCard.target.path}
                    workspaceId={activeCard.workspaceId}
                  />
                </View>
              ) : (
                <MobileFile
                  path={activeCard.target.path}
                  workspaceId={activeCard.workspaceId}
                  hostId={host.id}
                  theme={theme}
                  draft={fileDrafts[activeKey]}
                  onChangeDraft={updateFileDraft}
                />
              ))}
            {activeCard.target.kind === "browser" && (
              <MobileBrowser url={activeCard.target.url} theme={theme} />
            )}
          </View>
        </View>
      )}
    </View>
  );
}

type SplitOption = { value: string; label: string };

function SplitPicker({
  label,
  value,
  options,
  onSelect,
  theme: { colors },
}: {
  label: string;
  value: string;
  options: SplitOption[];
  onSelect(value: string): void;
  theme: MobileTheme;
}) {
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{ paddingVertical: 4 }}
    >
      <Text style={[s.caption, { color: colors.foregroundMuted }]}>
        {label}
      </Text>
      <View style={[s.row, { flexWrap: "wrap", gap: 4 }]}>
        {options.map((option) => (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: option.value === value }}
            onPress={() => onSelect(option.value)}
            style={({ pressed }) => ({
              minHeight: mobileTouchSize,
              paddingHorizontal: 10,
              borderRadius: 8,
              justifyContent: "center",
              backgroundColor:
                pressed || option.value === value
                  ? colors.surface2
                  : colors.surface1,
            })}
          >
            <Text
              style={[
                s.caption,
                {
                  color:
                    option.value === value ? colors.accent : colors.foreground,
                },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function MobileLayoutPreview({
  board,
  theme: { colors },
}: {
  board: Board;
  theme: MobileTheme;
}) {
  const [width, setWidth] = useState(0);
  const height = 56;
  const { rects } = boardGeometry(board, width, height);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`桌面分屏布局，共 ${board.groups.length} 个分屏`}
      testID="mobile-split-layout"
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={{ height, marginHorizontal: 12, marginBottom: 6 }}
    >
      {width > 0 &&
        board.groups.map((group, index) => {
          const rect = rects.get(group.id)!;
          return (
            <View
              key={group.id}
              style={{
                position: "absolute",
                left: rect.left + 2,
                top: rect.top + 2,
                width: Math.max(0, rect.width - 4),
                height: Math.max(0, rect.height - 4),
                borderRadius: 5,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surface1,
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
              }}
            >
              {rect.width >= 24 && rect.height >= 18 && (
                <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
                  {index + 1}
                </Text>
              )}
            </View>
          );
        })}
    </View>
  );
}

type ResourceActionProps = {
  theme: MobileTheme;
  onOpenOriginal?(): void;
  onRemove?(): void;
  move?: {
    groupId: string;
    options: SplitOption[];
    select(groupId: string): void;
  };
};

function ResourceActions({
  theme,
  onOpenOriginal,
  onRemove,
  move,
}: ResourceActionProps) {
  return (
    <>
      <View style={[s.row, { justifyContent: "flex-end", flexWrap: "wrap" }]}>
        {onOpenOriginal && (
          <MobileAction
            theme={theme}
            label="打开原会话"
            icon="ArrowUpRight"
            quiet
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
            testID="mobile-remove-card"
            onPress={onRemove}
          />
        )}
      </View>
      {move && (
        <SplitPicker
          label="移到分屏"
          theme={theme}
          value={move.groupId}
          options={move.options}
          onSelect={move.select}
        />
      )}
    </>
  );
}

function ResourceDrawerHeader({
  hostId,
  card,
  theme,
  onRemove,
  move,
  onBack,
  onClose,
}: Omit<ResourceActionProps, "onOpenOriginal"> & {
  hostId: string;
  card: CardDetails;
  onBack?(): void;
  onClose(): void;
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
        <MobileResourceIcon
          resource={card}
          hostId={hostId}
          theme={theme}
          size={26}
        />
        <View style={s.textColumn}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={[s.title, { color: colors.foreground }]}
          >
            {card.title}
          </Text>
          <SourceLine
            {...card}
            theme={theme}
            detail={card.target.kind === "browser" ? undefined : card.detail}
          />
        </View>
        {(onRemove || move) && (
          <MobileIconAction
            theme={theme}
            label="卡片操作"
            icon="Ellipsis"
            expanded={expanded}
            testID="mobile-card-actions"
            onPress={() => setExpanded((current) => !current)}
          />
        )}
        <MobileIconAction
          theme={theme}
          label="关闭抽屉"
          icon="X"
          testID="mobile-resource-close"
          onPress={onClose}
        />
      </View>
      {expanded && (
        <ResourceActions theme={theme} onRemove={onRemove} move={move} />
      )}
    </View>
  );
}

function ResourceCard({
  card,
  dirty,
  active,
  hostId,
  theme,
  onPress,
}: {
  card: CardDetails;
  dirty: boolean;
  active: boolean;
  hostId: string;
  theme: MobileTheme;
  onPress(): void;
}) {
  const { colors } = theme;
  const status = dirty ? "未保存" : card.status;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`打开 ${card.title}，${card.projectName} / ${card.workspaceName}${status ? `，${status}` : ""}`}
      testID={`mobile-card-${mobileCardKind(card)}`}
      onPress={onPress}
      style={({ pressed }) => [
        s.tile,
        {
          marginBottom: 4,
          paddingVertical: 6,
          minHeight: 56,
          borderColor: active ? colors.accent : colors.border,
          backgroundColor: pressed ? colors.surface2 : colors.surface1,
        },
      ]}
    >
      <MobileResourceIcon resource={card} hostId={hostId} theme={theme} />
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
