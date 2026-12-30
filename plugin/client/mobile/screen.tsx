import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { BackHandler, Platform, Pressable, Text, View } from "react-native";
import { OpenFileInBrowser } from "../file-preview";
import {
  mobileCardKind,
  mobileCardKey,
  type MobileCard,
} from "../../shared/mobile-deck";
import { paneFromMobileCard } from "../../shared/board-sync";
import {
  activateTab,
  closeBoardTabs,
  removeEmptyGroup,
  type TabGroup,
  addPane,
  moveTab,
  removeTab,
  resourceKey,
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
import { useDirectory } from "../directory";
import { focusControl, scheduleFrame } from "../web";
import {
  type CardDetails,
  cardDetails,
  cardForWorkspace,
  mobileFilePath,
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
  MobileIconAction,
  MobileMessage,
  MobileSheet,
  SourceLine,
  mobileStyles as s,
  mobileTouchSize,
  type MobileTheme,
} from "./ui";
import { MobileHome } from "./home";
import {
  canRestoreTab,
  defaultHome,
  homeItem,
  homeSections,
  reviewStep,
  restoreRemovedTab,
  type HomeView,
  type RemovedTab,
} from "./home-model";
import { splitTab } from "../../shared/layout";
import {
  changeLayout,
  closeConfirmedTabs,
  type MoveCommand,
  type LayoutCommand,
} from "../split-menu";
import { MobileMore } from "./more";
import { readDeckSettings } from "../settings-state";

type Sheet =
  | { type: "card"; id: string }
  | { type: "add"; groupId: string }
  | { type: "more"; groupId: string; id: string | null }
  | { type: "agents" | "actions" | "resources" };
type Drawer =
  | {
      type: "resource";
      card: MobileCard;
      parent?: MobileCard;
      tabId?: string;
      review?: string[];
    }
  | { type: "unavailable"; pane: Pane };

export function MobileDeck(props: PluginScreenProps) {
  return <MobileHostDeck key={props.host.id} {...props} />;
}

function MobileHostDeck({
  host,
  theme,
  navigation,
  layout,
  params = {},
}: PluginScreenProps) {
  const { colors } = theme;
  const toast = useToast();
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [lastGroup, setLastGroup] = useState<string>();
  const header = useAgentHeader(layout.compact);
  const [view, setView] = useState<HomeView>(defaultHome);
  const [removed, setRemoved] = useState<RemovedTab | null>(null);
  useEffect(() => {
    if (!removed) return;
    const timeout = setTimeout(() => setRemoved(null), 6000);
    return () => clearTimeout(timeout);
  }, [removed]);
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
  const undoAvailable = !!removed && canRestoreTab(board, removed);
  useEffect(() => {
    if (removed && !undoAvailable) setRemoved(null);
  }, [removed, undoAvailable]);
  const sync = useBoardSyncStatus(host.id);
  const canEdit = sync.status === "ready";
  const items = useMemo(
    () =>
      new Map(
        board.panes.map((pane) => [pane.id, homeItem(pane, directory.data)]),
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
  const addGroup =
    sheet?.type === "add"
      ? (board.groups.find((g) => g.id === sheet.groupId) ?? board.groups[0])
      : undefined;
  const addContext = addGroup?.activeTabId
    ? items.get(addGroup.activeTabId)?.pane
    : undefined;
  const result = useMemo(
    () => homeSections(board, items, view),
    [board, items, view],
  );
  const agentTabs = useMemo(() => agentTabIds(board), [board]);
  const savedTab =
    drawer?.type === "resource" && drawer.tabId
      ? items.get(drawer.tabId)
      : undefined;
  const activeCard =
    drawer?.type === "resource"
      ? (savedTab?.card ?? cardDetails(drawer.card, directory.data))
      : null;
  const agentIndex = savedTab ? agentTabs.indexOf(savedTab.pane.id) : -1;
  const activeGroup =
    savedTab &&
    board.groups.find((group) => group.tabIds.includes(savedTab.pane.id));
  const menuItem =
    sheet?.type === "actions"
      ? (savedTab ??
        (activeCard
          ? homeItem(
              paneFromMobileCard(
                activeCard,
                host.id,
                "temporary:" + mobileCardKey(activeCard),
              ),
              directory.data,
            )
          : undefined))
      : (sheet?.type === "card" || sheet?.type === "more") && sheet.id
        ? items.get(sheet.id)
        : undefined;
  const menuGroup = menuItem
    ? (board.groups.find((g) => g.tabIds.includes(menuItem.pane.id)) ??
      (sheet?.type === "actions" && !savedTab ? board.groups[0] : undefined))
    : sheet?.type === "more" && !sheet.id
      ? board.groups.find((g) => g.id === sheet.groupId)
      : undefined;
  const openGroupMenu = (group: TabGroup) =>
    setSheet({ type: "more", groupId: group.id, id: group.activeTabId });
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
  function addCards(selected: MobileCard[], openCreated = false) {
    if (!selected.length || !addGroup) return false;
    const targetGroup = addGroup.id;
    const prefix = `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const panes = selected.map((card, index) =>
      paneFromMobileCard(card, host.id, `${prefix}-${index}`),
    );
    const nextBoard = commit((current) => {
      const targetExists = current.groups.some(({ id }) => id === targetGroup);
      if (openCreated && !targetExists)
        throw new Error("目标分屏已关闭，请重新选择分屏。");
      const groupId = targetExists ? targetGroup : current.groups[0].id;
      return panes.reduce(
        (next, pane, index) =>
          addPane(next, pane, {
            groupId,
            background: index !== 0,
          }),
        current,
      );
    }, !resourceOpen && !openCreated);
    if (!nextBoard) return false;
    if (resourceOpen || openCreated) {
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
        parent:
          selected[0].target.kind === "agent"
            ? undefined
            : (activeCard ?? undefined),
      });
    }
    if (!resourceOpen)
      setView({
        ...defaultHome,
        folded: view.folded.filter((id) => id !== targetGroup),
      });
    if (openCreated) return true;
    const destination = nextBoard.groups.findIndex((g) => g.id === targetGroup);
    toast.show(
      destination >= 0
        ? `已添加 ${selected.length} 项到分屏 ${destination + 1}`
        : "已添加到 Deck",
    );
    return true;
  }
  function openCard(
    pane: Pane,
    card: MobileCard | null,
    parent?: MobileCard,
    review?: string[],
  ) {
    closeSheet();
    if (canEdit) editBoard(host.id, (current) => activateTab(current, pane.id));
    setDrawer(
      card
        ? { type: "resource", card, tabId: pane.id, parent, review }
        : { type: "unavailable", pane },
    );
  }

  // Native joins open this screen with the new Tab, matching the desktop board's
  // focus behavior. Wait for both the request and the shared board to arrive.
  const handledEntry = useRef("");
  useEffect(() => {
    if (!params.tabId) return;
    const entry = `tab:${params.tabId}:${params.request ?? ""}`;
    if (handledEntry.current === entry) return;
    const item = items.get(params.tabId);
    if (!item?.card) return;
    handledEntry.current = entry;
    openCard(item.pane, item.card);
  }, [params.tabId, params.request, items]);

  // A review is a snapshot. New requests stay on the overview until the next
  // pass, and swiping normally leaves review mode. Only Paseo handles approval.
  const review = drawer?.type === "resource" ? drawer.review : undefined;
  const step = review && reviewStep(review, items);
  function reviewCards(ids: string[]) {
    const first = items.get(ids[0]);
    if (first?.card) openCard(first.pane, first.card, undefined, ids);
    else closeDrawer();
  }
  useEffect(() => {
    if (step?.resolved && !sheet) reviewCards(step.remaining);
  }, [review, sheet, items]);
  useEffect(() => {
    if ((sheet?.type === "card" || sheet?.type === "more") && !menuGroup)
      closeSheet();
  }, [sheet, menuGroup, closeSheet]);

  function selectAgent(id: string) {
    const entry = items.get(id);
    if (entry?.card?.target.kind === "agent") openCard(entry.pane, entry.card);
  }

  useEffect(() => {
    if (activeGroup) setLastGroup(activeGroup.id);
  }, [activeGroup?.id]);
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
  function applyMenuEdit(update: BoardEdit, message: string) {
    const next = commit(update, false);
    if (!next) return;
    const destination = next.groups.find(
      (g) => menuItem && g.tabIds.includes(menuItem.pane.id),
    );
    if (destination) setLastGroup(destination.id);
    setView((current) => ({
      ...current,
      groupId:
        current.groupId && destination ? destination.id : current.groupId,
      folded: current.folded.filter((id) => id !== destination?.id),
    }));
    closeSheet();
    toast.show(message);
  }
  function moveCurrent(command: MoveCommand) {
    if (!menuGroup || !menuItem) return;
    const id = menuItem.pane.id;
    const source = menuGroup.id;
    const options = readDeckSettings(host.id);
    const keepEmptySource = options.emptySplitBehavior === "keep";
    const newId = `group-mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    applyMenuEdit(
      (current) => {
        if (!current.groups.find((g) => g.id === source)?.tabIds.includes(id))
          return current;
        switch (command.kind) {
          case "split":
            return splitTab(current, id, source, command.edge, newId, {
              keepEmptySource,
              autoEqualize: options.autoEqualizeSplits,
            });
          case "reorder":
            return moveTab(current, id, source, false, command.index);
          case "move":
            return moveTab(current, id, command.destination, false, undefined, {
              keepEmptySource,
            });
        }
      },
      command.kind === "split" ? "已移至新分屏" : "已移动 Tab",
    );
  }
  function setLayout(command: LayoutCommand) {
    applyMenuEdit(
      (current) => changeLayout(current, command, menuItem?.pane.id),
      "已更新分屏排版",
    );
  }
  function closeTabs(panes: Pane[], all: boolean) {
    const ids = panes.map((p) => p.id);
    const next = commit(
      (current) =>
        all
          ? closeConfirmedTabs(current, ids)
          : closeBoardTabs(current, ids, {
              emptySplitBehavior: readDeckSettings(host.id).emptySplitBehavior,
            }),
      false,
    );
    if (!next) return;
    setFileDrafts((current) => {
      const remaining = { ...current };
      for (const id of ids) {
        const card = items.get(id)?.card;
        if (card) delete remaining[mobileCardKey(card)];
      }
      return remaining;
    });
    if (all) {
      setView(defaultHome);
      setRemoved(null);
      return closeDrawer();
    }
    if (parent) {
      closeSheet();
      return backToParent(parent);
    }
    if (activeAgentId && agentIndex >= 0) {
      const neighbor = items.get(
        agentTabs[agentIndex + 1] ?? agentTabs[agentIndex - 1],
      );
      if (neighbor?.card && next.panes.some((p) => p.id === neighbor.pane.id))
        return openCard(neighbor.pane, neighbor.card);
    }
    closeDrawer();
  }
  function openMenuTerminal(terminalId: string) {
    const workspace = directory.data?.workspaces.find(
      (w) => w.id === menuItem?.pane.workspaceId,
    );
    if (!workspace || !menuGroup) return;
    const card = cardForWorkspace(
      workspace,
      { kind: "terminal", terminalId },
      directory.data?.terminals.find((t) => t.id === terminalId)?.name ??
        "终端",
    );
    const pane = paneFromMobileCard(
      card,
      host.id,
      `terminal-${Date.now().toString(36)}`,
    );
    const next = commit(
      (current) => addPane(current, pane, { groupId: menuGroup.id }),
      false,
    );
    if (!next) return;
    const added = next.panes.find((p) => resourceKey(p) === resourceKey(pane));
    if (added)
      openCard(added, card, activeAgentId ? (activeCard ?? undefined) : parent);
  }
  const openWorkspace =
    menuItem && navigation?.openWorkspace
      ? () => {
          closeDrawer();
          navigation.openWorkspace({
            workspaceId: menuItem.pane.workspaceId,
            serverId: host.id,
          });
        }
      : undefined;
  const originalAgent =
    menuItem?.pane.target.kind === "agent"
      ? menuItem.pane.target.agentId
      : undefined;
  function removeFromHome() {
    if (!menuItem || !menuGroup) return;
    const { pane } = menuItem;
    if (commit((current) => removeTab(current, pane.id)))
      setRemoved({
        pane,
        groupId: menuGroup.id,
        index: menuGroup.tabIds.indexOf(pane.id),
        active: menuGroup.activeTabId === pane.id,
      });
  }
  function undoRemove() {
    if (!removed) return;
    const updated = commit(
      (current) => restoreRemovedTab(current, removed),
      false,
    );
    if (updated) {
      setRemoved(null);
      if (
        !updated.panes.some((p) => resourceKey(p) === resourceKey(removed.pane))
      )
        toast.error("原分屏已关闭，无法撤销。");
    }
  }

  return (
    <View
      ref={header.anchor}
      onLayout={header.measure}
      testID="mobile-deck"
      style={[s.fill, { backgroundColor: colors.surface0 }]}
    >
      <MobileHome
        board={board}
        theme={theme}
        hostId={host.id}
        overlap={header.overlap}
        hidden={resourceOpen}
        loading={sync.status === "loading"}
        canEdit={canEdit}
        view={view}
        result={result}
        onView={setView}
        onAdd={(groupId) => setSheet({ type: "add", groupId })}
        onOpen={({ pane, card }) => openCard(pane, card)}
        onMore={() =>
          openGroupMenu(
            board.groups.find((g) => g.id === (result.groupId ?? lastGroup)) ??
              board.groups[0],
          )
        }
        onActions={(id) => setSheet({ type: "card", id })}
        onReview={reviewCards}
        isDirty={({ card }) => !!card && !!fileDrafts[mobileCardKey(card)]}
        error={
          unavailable && (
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
          )
        }
      />
      {!drawer && !sheet && error && (
        <MobileMessage theme={theme} error text={error} />
      )}
      {undoAvailable && !drawer && !sheet && (
        <View
          style={[
            s.row,
            {
              position: "absolute",
              bottom: 16,
              left: 12,
              right: 12,
              backgroundColor: colors.surface0,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: 14,
              paddingHorizontal: 12,
              paddingVertical: 4,
            },
          ]}
        >
          <Text
            accessibilityLiveRegion="polite"
            numberOfLines={2}
            style={[s.caption, { flex: 1, color: colors.foreground }]}
          >
            已从 Deck 移除，原资源保留
          </Text>
          <MobileAction
            theme={theme}
            label="撤销"
            icon="Undo2"
            disabled={!canEdit}
            testID="mobile-undo-remove"
            onPress={undoRemove}
          />
        </View>
      )}
      {menuGroup && !loadingWebBridge && (
        <MobileMore
          key={menuItem?.pane.id ?? menuGroup.id}
          host={host}
          layout={layout}
          theme={theme}
          board={board}
          group={menuGroup}
          item={menuItem}
          workspace={directory.data?.workspaces.find(
            (w) => w.id === menuItem?.pane.workspaceId,
          )}
          bridge={webBridge}
          canEdit={canEdit}
          error={error ?? unavailable}
          titleOf={(pane) => items.get(pane.id)?.title || pane.title}
          isDirty={(pane) => {
            const card = items.get(pane.id)?.card;
            return !!card && !!fileDrafts[mobileCardKey(card)];
          }}
          isRunning={(pane) => !!items.get(pane.id)?.card?.activity?.running}
          onClose={closeSheet}
          onGroups={
            sheet?.type === "more" && board.groups.length > 1
              ? openGroupMenu
              : undefined
          }
          onOpen={
            !resourceOpen && menuItem
              ? () => openCard(menuItem.pane, menuItem.card)
              : undefined
          }
          onOriginal={
            originalAgent && openAgent
              ? () => {
                  closeDrawer();
                  openAgent({ agentId: originalAgent, serverId: host.id });
                }
              : openWorkspace
          }
          onWorkspace={openWorkspace}
          onSwitch={
            agentTabs.length ? () => setSheet({ type: "agents" }) : undefined
          }
          onResources={
            cards.some((c) => c.target.kind !== "agent")
              ? () => setSheet({ type: "resources" })
              : undefined
          }
          onAdd={() => setSheet({ type: "add", groupId: menuGroup.id })}
          onRemove={
            resourceOpen && savedTab
              ? () => removeCard(savedTab.pane.id)
              : removeFromHome
          }
          liveTerminalIds={directory.data?.terminals.map((t) => t.id) ?? []}
          onTerminal={openMenuTerminal}
          onMove={moveCurrent}
          onLayout={setLayout}
          onCloseTabs={closeTabs}
          onCloseEmpty={() =>
            applyMenuEdit(
              (current) => removeEmptyGroup(current, menuGroup.id),
              "已关闭空分屏",
            )
          }
        />
      )}
      {!loadingWebBridge &&
        (sheet?.type === "agents" || sheet?.type === "resources") && (
          <MobileSheet
            title={sheet.type === "agents" ? "切换 Agent" : "Deck 资源"}
            onClose={closeSheet}
            expanded={false}
          >
            <ScrollView
              style={s.fill}
              contentContainerStyle={[s.pageInset, { paddingBottom: 16 }]}
              keyboardShouldPersistTaps="handled"
            >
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
                      card={card}
                      dirty={!!fileDrafts[mobileCardKey(card)]}
                      active={id === savedTab?.pane.id}
                      onPress={() =>
                        card.target.kind === "agent"
                          ? selectAgent(id)
                          : openCard(
                              pane,
                              card,
                              activeAgentId
                                ? (activeCard ?? undefined)
                                : parent,
                            )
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
                      {sheet.type === "resources" ? "Deck 资源 · " : ""}分屏{" "}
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
                    groupId:
                      activeGroup?.id ?? result.groupId ?? board.groups[0].id,
                  })
                }
              />
              {error && <MobileMessage theme={theme} error text={error} />}
            </ScrollView>
          </MobileSheet>
        )}
      {(drawer || sheet) && loadingWebBridge && (
        <MobileMessage theme={theme} text="正在打开抽屉…" />
      )}
      {addGroup && !loadingWebBridge && (
        <MobilePicker
          theme={theme}
          hostId={host.id}
          directory={directory.data}
          directoryError={directory.error?.message ?? null}
          initialKind={activeAgentId ? "agent" : (view.kind ?? "agent")}
          cards={cards}
          saving={!canEdit}
          error={error ?? unavailable}
          onAdd={addCards}
          onCreated={(card) => addCards([card], true)}
          onClose={closeSheet}
          expanded={expandedWebPicker}
          defaultWorkspaceId={addContext?.workspaceId}
          defaultAgentId={
            addContext?.target.kind === "agent"
              ? addContext.target.agentId
              : undefined
          }
          destination={
            splitOptions.length > 1 && (
              <SplitPicker
                label="添加到分屏"
                theme={theme}
                value={addGroup.id}
                options={splitOptions}
                onSelect={(groupId) => setSheet({ type: "add", groupId })}
              />
            )
          }
        />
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
              review={
                step && {
                  last: !step.remaining.length,
                  next: () => reviewCards(step.remaining),
                }
              }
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
              onActions={() => setSheet({ type: "actions" })}
            />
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

function ResourceDrawerHeader({
  hostId,
  card,
  theme,
  onActions,
  onBack,
  onClose,
}: {
  hostId: string;
  card: CardDetails;
  theme: MobileTheme;
  onActions(): void;
  onBack?(): void;
  onClose(): void;
}) {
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
        <MobileIconAction
          theme={theme}
          label="更多操作"
          icon="Ellipsis"
          testID="mobile-card-actions"
          onPress={onActions}
        />
        <MobileIconAction
          theme={theme}
          label="关闭抽屉"
          icon="X"
          testID="mobile-resource-close"
          onPress={onClose}
        />
      </View>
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
