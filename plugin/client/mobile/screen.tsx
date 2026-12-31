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
import { mobileCardKind, type MobileCard } from "../../shared/mobile-deck";
import { paneFromMobileCard } from "../../shared/board-sync";
import {
  activateTab,
  MAX_SPLITS,
  removeEmptyGroup,
  type TabGroup,
  type WorkspaceBinding,
  moveTab,
  type SourceEntry,
  resourceKey,
  type Pane,
  type Target,
} from "../../shared/model";
import type { PaseoWorkspace } from "../paseo-types";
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
import { workspaceEntry } from "../workspace-join";
import {
  type CardDetails,
  localCardKey,
  cardDetails,
  cardForWorkspace,
  mobileFilePath,
} from "./data";
import {
  MobileBrowser,
  MobileFile,
  MobileTerminal,
  MobileAgentPanel,
  useMobileWebBridge,
} from "./panels";
import { AgentHeader, AgentPager, useAgentHeader } from "./agent-focus";
import { agentTabIds } from "./agent-navigation";
import {
  scheduleOriginalNavigation,
  type OriginalTarget,
} from "./original-navigation";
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
  sourceRef,
  currentEntry,
  removedTab,
  type VirtualItem,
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
  type MoveCommand,
  type LayoutCommand,
} from "../split-menu";
import { hideEntry, restoreEntry } from "../../shared/workspace-actions";
import {
  addMobilePanes,
  applyMobileClose,
  destinationGroup,
  mobileDestination,
  sameMobileTab,
  type MobileDestination,
  type MobileClose,
} from "./deck-actions";
import {
  updateDraft,
  pendingDrafts,
  type FileDraft,
  type FileDrafts,
} from "./file-drafts";
import { MobileMore } from "./more";
import { readDeckSettings } from "../settings-state";

type Sheet =
  | { type: "card"; id: string }
  | { type: "add"; destination: MobileDestination; workspaceId?: string }
  | { type: "more"; groupId: string; id: string | null }
  | { type: "agents" | "actions" | "resources" | "drafts" };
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
  const [fileDrafts, setFileDrafts] = useState<FileDrafts>({});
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
  const pending = pendingDrafts(fileDrafts, cards);
  const splitOptions = board.groups.map((group, index) => ({
    value: group.id,
    label: `分屏 ${index + 1}${group.binding ? " · 已绑定 " + group.binding.name : ""}`,
  }));
  if (!board.groups.some((g) => !g.binding) && board.groups.length < MAX_SPLITS)
    splitOptions.push({ value: "", label: "新建自由分屏" });
  function openPicker(id?: string) {
    const group = id
      ? board.groups.find((g) => g.id === id)
      : board.groups.find((g) => !g.binding);
    if (id && !group) return toast.error("目标分屏已关闭，请重新选择。");
    if (!group && board.groups.length >= MAX_SPLITS)
      return toast.error("请先腾出一个自由分屏");
    setError(null);
    setSheet({
      type: "add",
      destination: group ? mobileDestination(group) : {},
      workspaceId: group?.binding?.workspaceId,
    });
  }
  const addGroup =
    sheet?.type === "add"
      ? destinationGroup(board, sheet.destination)
      : undefined;
  const staleDestination =
    sheet?.type === "add" && !!sheet.destination.focusedGroupId && !addGroup;
  const addContext = addGroup?.activeTabId
    ? items.get(addGroup.activeTabId)?.pane
    : undefined;
  const result = useMemo(
    () => homeSections(board, items, view),
    [board, items, view],
  );
  const agentTabs = useMemo(() => agentTabIds(board), [board]);
  const matchingTab =
    drawer?.type === "resource" && drawer.tabId
      ? items.get(drawer.tabId)
      : undefined;
  // A remote edit can reuse an ID for a different file. Keep editing the
  // original target locally and never attach its actions to the replacement.
  const savedTab =
    matchingTab?.card &&
    drawer?.type === "resource" &&
    localCardKey(matchingTab.card) === localCardKey(drawer.card)
      ? matchingTab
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
                "temporary:" + localCardKey(activeCard),
              ),
              directory.data,
            )
          : undefined))
      : (sheet?.type === "card" || sheet?.type === "more") && sheet.id
        ? items.get(sheet.id)
        : undefined;
  const menuGroup = menuItem
    ? (board.groups.find((g) => g.tabIds.includes(menuItem.pane.id)) ??
      (sheet?.type === "actions" && !savedTab
        ? (board.groups.find(
            (g) => g.binding?.workspaceId === menuItem.pane.workspaceId,
          ) ??
          board.groups.find((g) => !g.binding) ??
          board.groups[0])
        : undefined))
    : sheet?.type === "more" && !sheet.id
      ? board.groups.find((g) => g.id === sheet.groupId)
      : undefined;
  const unavailableGroup =
    drawer?.type === "unavailable"
      ? board.groups.find((g) => g.tabIds.includes(drawer.pane.id))
      : undefined;
  const menuWorkspaceId =
    menuItem?.pane.workspaceId ?? menuGroup?.binding?.workspaceId;
  const openGroupMenu = (group: TabGroup) => {
    setError(null);
    setSheet({ type: "more", groupId: group.id, id: group.activeTabId });
  };
  const activeKey = activeCard ? localCardKey(activeCard) : "";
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
  const [pendingOpen, setPendingOpen] = useState<OriginalTarget | null>(null);
  function openInPaseo(target: OriginalTarget) {
    closeDrawer();
    setPendingOpen((pending) => pending ?? target);
  }
  // A press only queues the state updates. Let React unmount the sheet and
  // embedded chat before Paseo removes this screen and mounts its own chat.
  useEffect(() => {
    if (!pendingOpen) return;
    if (drawer || sheet) {
      setPendingOpen(null);
      return;
    }
    return scheduleOriginalNavigation(
      navigation,
      host.id,
      pendingOpen,
      (error) => {
        setPendingOpen(null);
        if (error) setError(error);
      },
    );
  }, [pendingOpen, drawer, sheet, navigation, host.id]);
  const commit = useCallback(
    (update: BoardEdit, close = true) => {
      setError(null);
      try {
        const next = editBoard(host.id, update);
        if (close) closeDrawer();
        return next;
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
        return false;
      }
    },
    [host.id, closeDrawer],
  );
  const parent = drawer?.type === "resource" ? drawer.parent : undefined;
  const backToParent = useCallback(
    (parent: MobileCard) => {
      const tab = Array.from(items.values()).find(
        ({ card }) => card && localCardKey(card) === localCardKey(parent),
      );
      setError(null);
      if (canEdit && tab)
        commit((current) => activateTab(current, tab.pane.id), false);
      setDrawer({ type: "resource", card: parent, tabId: tab?.pane.id });
    },
    [items, canEdit, commit],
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

  function addCards(selected: MobileCard[], openCreated = false) {
    if (!selected.length || sheet?.type !== "add" || !canEdit) return false;
    const destination = sheet.destination;
    const prefix = `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const panes = selected.map((card, index) =>
      paneFromMobileCard(card, host.id, `${prefix}-${index}`),
    );
    const nextBoard = commit(
      (current) => addMobilePanes(current, panes, destination),
      !resourceOpen && !openCreated,
    );
    if (!nextBoard) return false;
    const firstKey = resourceKey(panes[0]);
    const added = nextBoard.panes.find(
      (pane) => resourceKey(pane) === firstKey,
    );
    const targetIndex = nextBoard.groups.findIndex(
      (g) => added && g.tabIds.includes(added.id),
    );
    const targetGroup = nextBoard.groups[targetIndex]?.id;
    const locate = selected.length === 1 && added && added.id !== panes[0].id;
    if (resourceOpen || openCreated || locate) {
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
    if (openCreated || locate) return true;
    toast.show(
      targetIndex >= 0
        ? `已添加 ${selected.length} 项到分屏 ${targetIndex + 1}`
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
    if (canEdit) commit((current) => activateTab(current, pane.id), false);
    setDrawer(
      card
        ? { type: "resource", card, tabId: pane.id, parent, review }
        : { type: "unavailable", pane },
    );
  }

  // Consume each join once, after the shared board contains its split or Tab.
  const handledEntry = useRef("");
  useEffect(() => {
    if (params.bindingId) {
      const entry = `workspace:${params.bindingId}:${params.request ?? ""}`;
      if (handledEntry.current === entry) return;
      const target = workspaceEntry(board.groups, params.bindingId);
      if (!target) return;
      handledEntry.current = entry;
      closeDrawer();
      setLastGroup(target.groupId);
      setView({ ...defaultHome, groupId: target.groupId });
      return;
    }
    if (!params.tabId) return;
    const entry = `tab:${params.tabId}:${params.request ?? ""}`;
    if (handledEntry.current === entry) return;
    const item = items.get(params.tabId);
    if (!item?.card) return;
    handledEntry.current = entry;
    openCard(item.pane, item.card);
  }, [
    params.bindingId,
    params.tabId,
    params.request,
    board.groups,
    closeDrawer,
    items,
  ]);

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
  const originalAgentAction = (agentId?: string) =>
    agentId && navigation?.openAgent
      ? () => openInPaseo({ agentId })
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
    else if (navigation?.openWorkspace) openInPaseo({ workspaceId });
  }
  function updateFileDraft(
    update: (previous: FileDraft | undefined) => FileDraft | undefined,
  ) {
    if (activeCard)
      setFileDrafts((previous) => updateDraft(previous, activeCard, update));
  }
  function openDraft(card: MobileCard) {
    closeSheet();
    setDrawer({ type: "resource", card });
  }
  function virtualAction(
    binding: WorkspaceBinding,
    item: VirtualItem,
    action: "open" | "hide",
  ) {
    const source = sourceRef(binding, item.entry);
    if (action === "hide") {
      commit((current) => {
        const entry = currentEntry(current, source);
        const owner = current.groups.find((g) => g.binding?.id === binding.id);
        if (
          !entry ||
          entry.paneId !== item.entry.paneId ||
          (entry.paneId && owner?.tabIds.includes(entry.paneId))
        )
          return current;
        return hideEntry(current, binding.id, item.entry.id);
      }, false);
      return;
    }
    const existing = item.entry.paneId && items.get(item.entry.paneId);
    if (existing) openCard(existing.pane, existing.card);
    else if (navigation?.openWorkspace)
      openInPaseo({ workspaceId: binding.workspaceId });
    else toast.error("请在来源设备上打开原工作区。");
  }
  function restoreHidden(entry: SourceEntry) {
    const binding = menuGroup?.binding;
    if (!binding) return;
    const source = sourceRef(binding, entry);
    const newId = `mobile-restored-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    applyMenuEdit((current) => {
      if (!currentEntry(current, source)?.hidden)
        throw new Error("来源标签已变化，请重新选择。");
      return restoreEntry(current, binding.id, entry.id, host.id, newId);
    }, "已恢复隐藏标签");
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
    const moved = removedTab(board, menuItem.pane);
    const destination =
      command.kind === "move"
        ? board.groups.find((g) => g.id === command.destination)
        : undefined;
    const options = readDeckSettings(host.id);
    const keepEmptySource = options.emptySplitBehavior === "keep";
    const newId = `group-mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    applyMenuEdit(
      (current) => {
        if (
          !sameMobileTab(current, moved) ||
          (command.kind === "move" &&
            (!destination ||
              !destinationGroup(current, mobileDestination(destination))))
        )
          throw new Error("来源标签或目标分屏已变化，请重新选择。");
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
  function closeTabs(request: MobileClose) {
    const keep = readDeckSettings(host.id).emptySplitBehavior === "keep";
    const next = commit(
      (current) => applyMobileClose(current, request, keep),
      false,
    );
    if (!next) return;
    // Keep local drafts available in pendingDrafts after a Deck-only close.
    if (request.scope === "all" || request.detach) {
      setView(defaultHome);
      setRemoved(null);
      return closeDrawer();
    }
    setRemoved(request.tabs[0]);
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
  function openMenuTerminal(terminalId: string, workspace: PaseoWorkspace) {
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
    const destination =
      menuGroup.binding && menuGroup.binding.workspaceId !== workspace.id
        ? {}
        : mobileDestination(menuGroup);
    const next = commit(
      (current) => addMobilePanes(current, [pane], destination),
      false,
    );
    if (!next) return;
    const added = next.panes.find((p) => resourceKey(p) === resourceKey(pane));
    if (added)
      openCard(added, card, activeAgentId ? (activeCard ?? undefined) : parent);
  }
  const openWorkspace =
    menuWorkspaceId && navigation?.openWorkspace
      ? () => openInPaseo({ workspaceId: menuWorkspaceId })
      : undefined;
  const originalAgent =
    menuItem?.pane.target.kind === "agent"
      ? menuItem.pane.target.agentId
      : undefined;
  function undoRemove() {
    if (!removed) return;
    const updated = commit(
      (current) => restoreRemovedTab(current, removed),
      false,
    );
    if (updated) {
      setRemoved(null);
      if (
        !updated.panes.some(
          (p) => resourceKey(p) === resourceKey(removed.pane),
        ) &&
        !(
          removed.source &&
          currentEntry(updated, removed.source)?.hidden === false
        )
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
        onAdd={openPicker}
        onVirtual={virtualAction}
        onRecovery={
          pending.length
            ? () =>
                pending.length === 1
                  ? openDraft(pending[0])
                  : setSheet({ type: "drafts" })
            : undefined
        }
        onOpen={({ pane, card }) => openCard(pane, card)}
        onMore={(groupId) =>
          openGroupMenu(
            board.groups.find(
              (g) => g.id === (groupId ?? result.groupId ?? lastGroup),
            ) ?? board.groups[0],
          )
        }
        onActions={(id) => {
          setError(null);
          setSheet({ type: "card", id });
        }}
        onReview={reviewCards}
        isDirty={({ card }) => !!card && !!fileDrafts[localCardKey(card)]}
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
          key={JSON.stringify([
            menuGroup.id,
            menuGroup.binding?.id,
            menuItem?.pane.id,
            menuItem?.pane.followedBy,
            menuItem && resourceKey(menuItem.pane),
          ])}
          host={host}
          layout={layout}
          theme={theme}
          board={board}
          group={menuGroup}
          item={menuItem}
          workspace={directory.data?.workspaces.find(
            (w) => w.id === menuWorkspaceId,
          )}
          bridge={webBridge}
          canEdit={canEdit}
          error={error ?? unavailable}
          titleOf={(pane) => items.get(pane.id)?.title || pane.title}
          entryTitle={(entry) => {
            const target = entry.target;
            if (target?.kind === "agent")
              return directory.data?.agents.find((a) => a.id === target.agentId)
                ?.title;
            if (target?.kind === "terminal") {
              const t = directory.data?.terminals.find(
                (t) => t.id === target.terminalId,
              );
              return t?.title || t?.name;
            }
          }}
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
            originalAgentAction(originalAgent) ??
            (menuGroup.binding ? undefined : openWorkspace)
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
          onAdd={() =>
            openPicker(
              menuGroup.binding &&
                menuGroup.binding.workspaceId !== menuWorkspaceId
                ? undefined
                : menuGroup.id,
            )
          }
          onAddFree={() => openPicker()}
          onRestore={restoreHidden}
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
                      dirty={!!fileDrafts[localCardKey(card)]}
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
                      {group.binding && " · 已绑定 " + group.binding.name}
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
                  openPicker(
                    activeGroup?.id ?? result.groupId ?? board.groups[0].id,
                  )
                }
              />
              {error && <MobileMessage theme={theme} error text={error} />}
            </ScrollView>
          </MobileSheet>
        )}
      {(drawer || sheet) && loadingWebBridge && (
        <MobileMessage theme={theme} text="正在打开抽屉…" />
      )}
      {sheet?.type === "drafts" && !loadingWebBridge && (
        <MobileSheet title="继续编辑" onClose={closeSheet} expanded={false}>
          <ScrollView contentContainerStyle={s.pageInset}>
            {pending.map((card) => (
              <ResourceCard
                key={localCardKey(card)}
                theme={theme}
                active={false}
                dirty
                hostId={host.id}
                card={cardDetails(card, directory.data)}
                onPress={() => openDraft(card)}
              />
            ))}
          </ScrollView>
        </MobileSheet>
      )}
      {sheet?.type === "add" && !loadingWebBridge && (
        <MobilePicker
          key={sheet.destination.bindingId ?? "free"}
          lockedWorkspaceId={sheet.workspaceId}
          theme={theme}
          hostId={host.id}
          directory={directory.data}
          directoryError={directory.error?.message ?? null}
          initialKind={activeAgentId ? "agent" : (view.kind ?? "agent")}
          cards={cards}
          saving={!canEdit || staleDestination}
          error={
            staleDestination
              ? "目标分屏已变化，请重新选择。"
              : (error ?? unavailable)
          }
          onAdd={addCards}
          onCreated={(card) => addCards([card], true)}
          onClose={closeSheet}
          expanded={expandedWebPicker}
          defaultWorkspaceId={sheet.workspaceId ?? addContext?.workspaceId}
          defaultAgentId={
            addContext?.target.kind === "agent"
              ? addContext.target.agentId
              : undefined
          }
          destination={
            (splitOptions.length > 1 || staleDestination) && (
              <SplitPicker
                label="添加到分屏"
                theme={theme}
                value={sheet.destination.focusedGroupId ?? ""}
                options={splitOptions}
                onSelect={openPicker}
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
          {unavailableGroup?.binding && (
            <MobileMessage
              theme={theme}
              text={`分屏 ${board.groups.indexOf(unavailableGroup) + 1} · 已绑定 ${unavailableGroup.binding.name}`}
            />
          )}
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
                label="在原工作区打开"
                icon="ArrowUpRight"
                onPress={() =>
                  openInPaseo({ workspaceId: drawer.pane.workspaceId })
                }
              />
            )}
            {canEdit && items.has(drawer.pane.id) && (
              <MobileAction
                theme={theme}
                label="更多操作"
                icon="Ellipsis"
                onPress={() => {
                  closeDrawer();
                  setSheet({ type: "card", id: drawer.pane.id });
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
          {activeGroup?.binding && (
            <Text
              numberOfLines={1}
              style={[
                s.pageInset,
                s.caption,
                { color: colors.foregroundMuted },
              ]}
            >
              分屏 {board.groups.indexOf(activeGroup) + 1} · 已绑定{" "}
              {activeGroup.binding.name}
            </Text>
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
                        onOpenOriginal={originalAgentAction(activeAgentId)}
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
                  draft={fileDrafts[activeKey]?.draft}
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
            accessibilityLabel={option.label}
            accessibilityRole="radio"
            accessibilityState={{ checked: option.value === value }}
            onPress={() => onSelect(option.value)}
            style={({ pressed }) => ({
              minHeight: mobileTouchSize,
              maxWidth: "48%",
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
              numberOfLines={1}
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
