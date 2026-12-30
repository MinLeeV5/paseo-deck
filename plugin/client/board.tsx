import { WorkspaceJoinDialog } from "./workspace-join-ui";
import { takeJoin, type JoinRequest } from "./workspace-join";
import {
  hideEntry,
  restoreEntry,
  selectionFor,
  closeSelection,
  detachWorkspace,
} from "../shared/workspace-actions";
import { retargetWorkspacePane } from "../shared/workspace-reconcile";
import { boardDeviceId } from "./board-state";
import { closeIntent } from "./workspace-close";
import { pendingEdits } from "./pending-edits";
import { PendingEditsView } from "./pending-edits-view";
import { beforeBoardReplace } from "./board-state";
import {
  usePaseo,
  useRpc,
  type PluginScreenProps,
} from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import {
  activateTab,
  addPane,
  closeBoardTabs,
  moveTab,
  removeEmptyGroup,
  removeTab,
  removeWorkspaceTabs,
  relatedTabIds,
  resourceKey,
  targetSchema,
  groupInspector,
  MAX_SPLITS,
  SPLIT_LIMIT_MESSAGE,
  type Board,
  type DeckDestination,
  type Pane,
  type RelatedTabs,
  type Target,
} from "../shared/model";
import { shouldConfirmCloseAction } from "../shared/settings";
import { bridgeInfoRpc } from "../shared/bridge";
import { DeckIcon } from "./deck-icon";
import { DeckSettingsModal } from "./settings-screen";
import { useDeckSettings } from "./settings-state";
import { createNativeWorkspaceRef } from "./native-types";
import type { ForkTabRequest } from "./fork-navigation";
import { openSubagentTab, type SubagentTarget } from "./subagent-navigation";
import {
  editBoard,
  readBoardSnapshot,
  readBoardFocus,
  refreshBoardSync,
  rememberBoardFocus,
  subscribeBoardSnapshot,
  setLocalPaneState,
  tabIsOnAnotherDevice,
  useBoardSyncStatus,
} from "./board-state";
import type { BoardEdit } from "./board-sync";
import {
  focusControl,
  readPickerDestination,
  writePickerDestination,
  loadNativeBridge,
  scheduleFrame,
  focusConversation,
  installPluginPanelRouter,
  installForkTabRouter,
  installSplitMenuPlacement,
  type TabDropTarget,
} from "./web";
import { PaneFrame, TabStrip, type Rect } from "./pane-frame";
import {
  changeLayout,
  closeConfirmedTabs,
  layoutChoices,
  moveChoices,
} from "./split-menu";
import { LayoutDivider } from "./split-divider";
import {
  addPaneToDestination,
  addPanesToDestination,
  boardGeometry,
  layoutTracks,
  splitTab,
  type SplitEdge,
  type Axis,
} from "../shared/layout";
import { resizeSplitTree, type SplitNode } from "../shared/split-tree";
import { TabDragLayer } from "./tab-drag-layer";
import { NativeKeyboard } from "./native-pane";
import { DeckTabShortcuts } from "./tab-shortcuts";
import {
  ResourcePicker,
  type PaneMenuAction,
  type PickerMode,
} from "./resource-picker";
import { WorkspaceIcons } from "./workspace-icon";
import {
  directoryKey,
  isRunning,
  useDirectory,
  workspaceLabel,
  type Directory,
} from "./directory";
import type { NativeBridge } from "./native-types";
import type { PluginPanelRequest } from "./workspace-types";
import {
  workspaceCreationOptions,
  type WorkspaceCreation,
} from "./workspace-creation";
import { workspaceFilePath } from "./workspace-file";
import {
  browserDestination,
  browserTabBridge,
  createDeckBrowserTab,
  observeBrowserTabs,
} from "./browser-tabs";

const id = () =>
  `split-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
type LayoutResize = Partial<
  Pick<Board, "ratio" | "columnWeights" | "rowWeights" | "splitTree">
>;
const resizeKey = (board: Board) =>
  JSON.stringify([
    board.groups.map(({ id }) => id),
    board.direction,
    board.layout,
    board.ratio,
    board.columnWeights,
    board.rowWeights,
    board.splitTree,
  ]);
type Picker = {
  key: string;
  groupId: string;
  mode: PickerMode;
  bindingId?: string;
  free?: boolean;
  destination: DeckDestination;
  splitDirection?: Board["direction"];
  trigger: string;
  rect: Rect;
  bounds?: { top: number; bottom: number; height: number };
};
const RouteActivity = memo(function RouteActivity({
  bridge,
  onChange,
}: {
  bridge: NativeBridge;
  onChange(active: boolean): void;
}) {
  const active = bridge.useIsFocused();
  useLayoutEffect(() => onChange(active), [active, onChange]);
  return null;
});
export function SplitBoard(
  props: PluginScreenProps & { onOpenSettings?: () => void },
) {
  return <HostBoard key={props.host.id} {...props} />;
}
function HostBoard({
  theme,
  host,
  layout,
  navigation,
  params = {},
  onOpenSettings,
}: PluginScreenProps & { onOpenSettings?: () => void }) {
  const instanceId = useId(),
    paseo = usePaseo(),
    cache = useQueryClient(),
    toast = useToast(),
    bridgeInfo = useRpc(bridgeInfoRpc);
  const deckSettings = useDeckSettings(host.id);
  const settingsRef = useRef(deckSettings);
  settingsRef.current = deckSettings;
  const board = useSyncExternalStore(
    subscribeBoardSnapshot,
    () => readBoardSnapshot(host.id),
    () => readBoardSnapshot(host.id),
  );
  const sync = useBoardSyncStatus(host.id);
  const boardRef = useRef(board);
  boardRef.current = board;
  const actionOwner = useRef<string | null>(null);
  const routeActiveRef = useRef(true);
  const [focusedGroup, setFocusedGroup] = useState(
    () => readBoardFocus(host.id) ?? board.groups[0].id,
  );
  const [maximized, setMaximized] = useState<string | null>(null);
  const [routeActive, setRouteActive] = useState(true);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const archiving = useRef(false);
  const closingTerminals = useRef(new Set<string>());
  const workspaceCreation = useRef(false);
  const fileCreation = useRef(false);
  const [viewport, setViewport] = useState({ width: 1000, height: 700 });
  const root = useRef<View>(null),
    workarea = useRef<View>(null),
    anchors = useRef(new Map<string, View>());
  const pendingCloses = useRef(new Set<string>()),
    runningTabs = useRef(new Set<string>()),
    closingAll = useRef(false),
    terminalCreation = useRef(false),
    cancelFrame = useRef<(() => void) | null>(null),
    pendingResize = useRef<LayoutResize | null>(null),
    resizeStart = useRef<{
      layoutKey: string;
      axis: Axis;
      boundary: number;
      weights: number[];
      dimension: number;
      treePath?: string;
      tree?: SplitNode;
    } | null>(null);
  const [resizePreview, setResizePreview] = useState<LayoutResize | null>(null);
  const layoutKey = resizeKey(board);
  const setBoard = useCallback(
    (update: BoardEdit) => {
      boardRef.current = editBoard(host.id, update);
      return boardRef.current;
    },
    [host.id],
  );
  useLayoutEffect(() => {
    cancelFrame.current?.();
    cancelFrame.current = null;
    pendingResize.current = null;
    resizeStart.current = null;
    setResizePreview(null);
  }, [layoutKey]);
  const bridge = useQuery({
    queryKey: ["split-native-bridge"],
    queryFn: () => loadNativeBridge(() => bridgeInfo({})),
    retry: false,
    staleTime: Infinity,
  });
  const edits = useMemo(() => pendingEdits(), [host.id]);
  const [editing, setEditing] = useState<string | null>(null);
  const attributesFor = useCallback(
    (pane: Pane, key: string) => {
      try {
        return bridge.data?.getPanelInstanceAttributes({
          serverId: pane.serverId,
          workspaceId: pane.workspaceId,
          workspace: createNativeWorkspaceRef(pane.serverId, pane.workspaceId),
          tabId: instanceId + ":" + key,
        });
      } catch {
        return undefined;
      }
    },
    [bridge.data, instanceId],
  );
  useLayoutEffect(
    () =>
      beforeBoardReplace((id, prev, next) => {
        if (id === host.id)
          edits.transition(
            prev.panes,
            next.panes,
            (p, key) => attributesFor(p, key)?.modified,
          );
      }),
    [host.id, edits, attributesFor],
  );
  const releasePending = async (key: string) => {
    const item = edits.pending().find((it) => it.key === key);
    if (!item || !bridge.data) return;
    const dirty = attributesFor(item.pane, key)?.modified;
    if (
      (dirty !== false || item.pane.target.kind === "draft") &&
      !(await bridge.data.confirmDialog({
        title: "结束本机编辑",
        message:
          "未确认保存的内容将丢失。请先在编辑器内保存或复制需要保留的内容。",
        confirmLabel: "放弃更改",
        cancelLabel: "继续编辑",
        destructive: true,
      }))
    )
      return;
    edits.release(key);
    setEditing(null);
  };
  const browserTabs = useMemo(
    () => browserTabBridge(bridge.data),
    [bridge.data],
  );
  const directory = useDirectory(
      host.id,
      routeActive,
      picker !== null,
      bridge.data,
    ),
    directoryRef = useRef(directory.data);
  directoryRef.current = directory.data;
  const pickerRef = useRef(picker);
  const restorePickerFocus = useRef<string | null>(null);
  pickerRef.current = picker;
  const afterPickerDismiss = useCallback(() => {
    const trigger = restorePickerFocus.current;
    restorePickerFocus.current = null;
    if (trigger) scheduleFrame(() => focusControl(trigger));
  }, []);
  const groupFocus = board.groups.some((group) => group.id === focusedGroup)
    ? focusedGroup
    : board.groups[0].id;
  useLayoutEffect(() => {
    rememberBoardFocus(host.id, groupFocus);
  }, [host.id, groupFocus]);
  useLayoutEffect(() => {
    const requested = readBoardFocus(host.id);
    if (requested && board.groups.some((group) => group.id === requested)) {
      setFocusedGroup(requested);
      setMaximized((current) =>
        board.groups.some((group) => group.id === current) ? requested : null,
      );
    }
  }, [host.id, board]);
  useLayoutEffect(() => {
    const selected = pickerRef.current;
    if (
      !selected ||
      board.groups.some((group) => group.id === selected.groupId)
    )
      return;
    const tabId = board.groups.find(
      (group) => group.id === groupFocus,
    )?.activeTabId;
    restorePickerFocus.current = tabId
      ? `split-tab-${tabId}`
      : `split-add-${groupFocus}`;
    setPicker(null);
    if (selected.mode === "menu") afterPickerDismiss();
  }, [board.groups, groupFocus, afterPickerDismiss]);
  routeActiveRef.current = routeActive;
  const visibleGroup = board.groups.some((group) => group.id === maximized)
    ? maximized
    : layout.compact
      ? groupFocus
      : null;
  const barHeight = layout.compact ? 36 : 32;
  useEffect(() => () => cancelFrame.current?.(), []);
  useEffect(() => {
    if (!routeActive) setPicker(null);
  }, [routeActive]);
  const groupOf = useCallback(
    (tabId: string) =>
      boardRef.current.groups.find((group) => group.tabIds.includes(tabId)),
    [],
  );
  const focusTab = useCallback(
    (tabId: string) => {
      actionOwner.current = tabId;
      const group = groupOf(tabId);
      if (group) setFocusedGroup(group.id);
    },
    [groupOf],
  );
  const selectTab = useCallback(
    (tabId: string) => {
      actionOwner.current = tabId;
      const group = groupOf(tabId);
      if (!group) return;
      setBoard((current) => activateTab(current, tabId));
      setFocusedGroup(group.id);
      setMaximized((current) => (current ? group.id : null));
    },
    [groupOf, setBoard],
  );
  const beforeWorkspaceAction = useCallback(
    async (tabId: string) => {
      focusTab(tabId);
      const pane = boardRef.current.panes.find((pane) => pane.id === tabId);
      const conversation =
        pane?.presentation === "inspector" ? pane.openerTabId : pane?.id;
      if (conversation) await focusConversation(conversation);
    },
    [focusTab],
  );
  const getGroups = useCallback(() => boardRef.current.groups, []);
  const handleOpenSettings = useCallback(() => {
    if (onOpenSettings) onOpenSettings();
    else setSettingsOpen(true);
  }, [onOpenSettings]);
  const handledSettingsEntry = useRef("");
  useEffect(() => {
    if (!params.settings || handledSettingsEntry.current === params.settings)
      return;
    handledSettingsEntry.current = params.settings;
    handleOpenSettings();
  }, [params.settings, handleOpenSettings]);
  const dropTab = useCallback(
    (tabId: string, groupId: string, index: number) => {
      const target = boardRef.current.groups.find((g) => g.id === groupId);
      if (
        target?.binding &&
        target.binding.workspaceId !==
          boardRef.current.panes.find((p) => p.id === tabId)?.workspaceId
      )
        return;
      setBoard((current) =>
        activateTab(
          moveTab(current, tabId, groupId, false, index, {
            keepEmptySource: settingsRef.current.emptySplitBehavior === "keep",
          }),
          tabId,
        ),
      );
      selectTab(tabId);
      scheduleFrame(() => focusControl(`split-tab-${tabId}`));
    },
    [setBoard, selectTab],
  );
  const splitDraggedTab = useCallback(
    (tabId: string, groupId: string, edge: SplitEdge) => {
      const current = boardRef.current;
      const newGroupId = `group-${id()}`;
      const next = setBoard((value) =>
        splitTab(value, tabId, groupId, edge, newGroupId, {
          autoEqualize: settingsRef.current.autoEqualizeSplits,
          keepEmptySource: settingsRef.current.emptySplitBehavior === "keep",
        }),
      );
      if (next === current) return;
      selectTab(tabId);
      setMaximized(null);
      scheduleFrame(() => focusControl(`split-tab-${tabId}`));
    },
    [setBoard, selectTab],
  );
  const dropOnTarget = useCallback(
    (tabId: string, target: TabDropTarget) => {
      if (target.kind === "split")
        splitDraggedTab(tabId, target.groupId, target.edge);
      else
        dropTab(
          tabId,
          target.groupId,
          target.kind === "tabs"
            ? target.index
            : (boardRef.current.groups.find(
                (group) => group.id === target.groupId,
              )?.tabIds.length ?? 0),
        );
    },
    [dropTab, splitDraggedTab],
  );
  const registerAnchor = useCallback((groupId: string, anchor: View | null) => {
    if (anchor) anchors.current.set(groupId, anchor);
    else anchors.current.delete(groupId);
  }, []);
  const dismiss = useCallback(() => {
    if (
      workspaceCreation.current ||
      fileCreation.current ||
      terminalCreation.current ||
      archiving.current
    )
      return;
    restorePickerFocus.current = pickerRef.current?.trigger ?? null;
    const menu = pickerRef.current?.mode === "menu";
    setPicker(null);
    if (menu) afterPickerDismiss();
  }, [afterPickerDismiss]);
  const positionPicker = useCallback(
    (key: string, groupId: string, anchor: View | null = null) => {
      root.current?.measureInWindow((rx, ry, rw, rh) => {
        const position = (ax: number, ay: number, aw: number, ah: number) => {
          const width = Math.min(
              layout.compact ? 420 : 360,
              Math.max(0, rw - 16),
            ),
            below = rh - (ay - ry + ah) - 8,
            above = ay - ry - 8;
          setPicker((current) => {
            if (current?.key !== key) return current;
            if (current.mode !== "menu") return current;
            const height = Math.min(
              current.rect.height,
              Math.max(180, rh - 16),
            );
            const top =
              below >= height || below >= above
                ? Math.min(ay - ry + ah + 4, rh - height - 8)
                : Math.max(8, ay - ry - height - 4);
            return {
              ...current,
              bounds: { top: ay - ry, bottom: ay - ry + ah, height: rh },
              rect: {
                left: Math.max(8, Math.min(ax - rx, rw - width - 8)),
                top: Math.max(8, top),
                width,
                height,
              },
            };
          });
        };
        const target = anchor ?? anchors.current.get(groupId);
        if (target) target.measureInWindow(position);
        else position(rx + 8, ry + 4, 24, barHeight);
      });
    },
    [barHeight, layout.compact],
  );
  useEffect(() => {
    const current = pickerRef.current;
    if (current) positionPicker(current.key, current.groupId);
  }, [positionPicker, viewport.width, viewport.height]);
  const showPicker = useCallback(
    (
      groupId: string,
      anchor: View | null = null,
      mode: PickerMode = "agent",
      destination: DeckDestination = readPickerDestination(),
      splitDirection?: Board["direction"],
    ) => {
      const key = id();
      const bound = boardRef.current.groups.find(
        (g) => g.id === groupId,
      )?.binding;
      setFocusedGroup(groupId);
      focusControl(`split-${mode === "menu" ? "menu" : "add"}-${groupId}`);
      const estimated = mode === "menu" ? 360 : 500;
      setPicker({
        key,
        groupId,
        mode,
        bindingId: bound?.id,
        destination: bound ? "current" : destination,
        splitDirection,
        trigger: `split-${mode === "menu" ? "menu" : "add"}-${groupId}`,
        rect: { left: 8, top: 8, width: 360, height: estimated },
      });
      void directory.refetch();
      positionPicker(key, groupId, anchor);
    },
    [directory.refetch, positionPicker],
  );
  const openNewTab = useCallback(
    () => showPicker(visibleGroup ?? groupFocus),
    [showPicker, visibleGroup, groupFocus],
  );
  const [workspaceJoin, setWorkspaceJoin] = useState<JoinRequest | null>(null);
  const completeJoin = useCallback(
    (groupId?: string) => {
      setWorkspaceJoin(null);
      if (!groupId) return;
      setPicker(null);
      setFocusedGroup(groupId);
      setMaximized((value) => (value ? groupId : null));
      const group = readBoardSnapshot(host.id).groups.find(
        (g) => g.id === groupId,
      );
      scheduleFrame(() =>
        focusControl(
          group?.activeTabId
            ? "split-tab-" + group.activeTabId
            : "split-add-" + groupId,
        ),
      );
    },
    [host.id],
  );
  useEffect(() => {
    if (!params.workspaceJoin || sync.status === "loading") return;
    const request = takeJoin(host.id, params.workspaceJoin);
    if (request) setWorkspaceJoin(request);
  }, [params.workspaceJoin, host.id, sync.status]);
  const handledEntry = useRef("");
  useEffect(() => {
    const entry = params.tabId
      ? `tab:${params.tabId}:${params.request ?? ""}`
      : "";
    if (
      !entry ||
      !bridge.data ||
      !routeActive ||
      handledEntry.current === entry
    )
      return;
    if (params.tabId && groupOf(params.tabId)) {
      handledEntry.current = entry;
      selectTab(params.tabId);
      scheduleFrame(() => focusControl(`split-tab-${params.tabId}`));
    }
  }, [
    params.tabId,
    params.request,
    bridge.data,
    routeActive,
    showPicker,
    groupFocus,
    visibleGroup,
    groupOf,
    selectTab,
  ]);
  const openSplit = useCallback(
    (direction: Board["direction"]) =>
      showPicker(visibleGroup ?? groupFocus, null, "agent", "new", direction),
    [showPicker, visibleGroup, groupFocus],
  );
  const jumpToTab = useCallback(
    (index: number) => {
      const group = boardRef.current.groups.find(
        (item) => item.id === (visibleGroup ?? groupFocus),
      );
      const tabId = group?.tabIds[index];
      if (!tabId) return;
      selectTab(tabId);
      scheduleFrame(() => focusControl(`split-tab-${tabId}`));
    },
    [groupFocus, visibleGroup, selectTab],
  );
  const cycleCurrentTab = useCallback(
    (direction: -1 | 1) => {
      const group = boardRef.current.groups.find(
        (item) => item.id === (visibleGroup ?? groupFocus),
      );
      if (!group?.tabIds.length) return;
      const index = group.tabIds.indexOf(group.activeTabId!);
      const next =
        group.tabIds[
          (index + direction + group.tabIds.length) % group.tabIds.length
        ];
      selectTab(next);
      scheduleFrame(() => focusControl(`split-tab-${next}`));
    },
    [groupFocus, visibleGroup, selectTab],
  );
  const showMenu = useCallback(
    (groupId: string, anchor: View | null) =>
      showPicker(groupId, anchor, "menu"),
    [showPicker],
  );
  const titleFor = useCallback((target: Target): string => {
    if (target.kind === "agent")
      return (
        directoryRef.current?.agents.find(
          (agent) => agent.id === target.agentId,
        )?.title ?? "Agent"
      );
    if (target.kind === "draft") return "新建 Agent";
    if (target.kind === "terminal")
      return (
        directoryRef.current?.terminals.find(
          (terminal) => terminal.id === target.terminalId,
        )?.name ?? "终端"
      );
    if (target.kind === "file")
      return target.path.split("/").filter(Boolean).pop() ?? target.path;
    if (target.kind === "browser") return "浏览器";
    if (target.kind === "web_link") return target.url;
    return target.kind === "files"
      ? "文件"
      : target.kind === "working_diff"
        ? "更改"
        : "子 Agent";
  }, []);
  const buildPane = useCallback(
    (target: Target, workspaceId: string, sourceName?: string): Pane => {
      const workspace = directoryRef.current?.workspaces.find(
        (item) => item.id === workspaceId,
      );
      return {
        id: id(),
        serverId: host.id,
        workspaceId,
        workspaceName:
          sourceName ?? (workspace ? workspaceLabel(workspace) : workspaceId),
        title: titleFor(target),
        ...(target.kind === "draft" || target.kind === "browser"
          ? { deviceId: boardDeviceId() }
          : {}),
        target,
      };
    },
    [host.id, titleFor],
  );
  const openTarget = useCallback(
    (
      target: Target,
      workspaceId: string,
      groupId: string,
      destination: DeckDestination = "current",
      sourceName?: string,
      splitDirection?: Board["direction"],
      bindingId?: string | null,
    ) => {
      try {
        const parsed = targetSchema.parse(target);
        if (bridge.data && !bridge.data.hasPanel(parsed.kind))
          throw new Error(`当前 Paseo 尚未注册 ${parsed.kind} 面板。`);
        const pane = buildPane(parsed, workspaceId, sourceName);
        const binding = boardRef.current.groups.find(
          (g) => g.id === groupId,
        )?.binding;
        const requested =
          bindingId === null
            ? undefined
            : (bindingId ??
              (destination === "current" && binding?.workspaceId === workspaceId
                ? binding.id
                : undefined));
        const newGroupId = "group-" + id();
        const beforeCount = boardRef.current.groups.length;
        const next = setBoard(
          (current) =>
            addPaneToDestination(current, pane, destination, {
              focusedGroupId: groupId,
              bindingId: requested,
              makeGroupId: () => newGroupId,
              splitDirection,
            }).board,
        );
        const openedId =
          next.panes.find((item) => item.id === pane.id)?.id ??
          next.panes.find((item) => resourceKey(item) === resourceKey(pane))
            ?.id ??
          pane.id;
        const createdGroup = next.groups.length > beforeCount;
        const targetGroup = groupOf(openedId)!;
        setFocusedGroup(targetGroup.id);
        setMaximized((current) =>
          createdGroup ? null : current ? targetGroup.id : null,
        );
        setPicker(null);
        return true;
      } catch (error) {
        toast.error(errorMessage(error));
        return false;
      }
    },
    [bridge.data, buildPane, setBoard, groupOf, toast],
  );
  const chooseTarget = useCallback(
    (target: Target, workspaceId: string, destination?: DeckDestination) => {
      const current = pickerRef.current;
      if (!current) return false;
      if (
        target.kind === "browser" &&
        browserTabs &&
        !browserTabs.useBrowserStore.getState().browsersById[target.browserId]
      ) {
        toast.error("此浏览器标签页已关闭。");
        return false;
      }
      return openTarget(
        target,
        workspaceId,
        current.groupId,
        destination ?? current.destination,
        undefined,
        current.splitDirection,
        current.free ? null : current.bindingId,
      );
    },
    [openTarget, browserTabs, toast],
  );
  const chooseTargets = useCallback(
    (
      entries: readonly { target: Target; workspaceId: string }[],
      destination?: DeckDestination,
    ) => {
      const current = pickerRef.current;
      if (!current || entries.length === 0) return false;
      try {
        const panes = entries.map((entry) => {
          const parsed = targetSchema.parse(entry.target);
          if (bridge.data && !bridge.data.hasPanel(parsed.kind))
            throw new Error(`当前 Paseo 尚未注册 ${parsed.kind} 面板。`);
          return buildPane(parsed, entry.workspaceId);
        });
        const targetDestination = destination ?? current.destination;
        const groupIds = panes.map(() => `group-${id()}`);
        const beforeCount = boardRef.current.groups.length;
        const next = setBoard((value) => {
          let index = 0;
          return addPanesToDestination(value, panes, targetDestination, {
            focusedGroupId: current.groupId,
            bindingId: current.free ? undefined : current.bindingId,
            makeGroupId: () => groupIds[index++] ?? `group-${id()}`,
            splitDirection: current.splitDirection,
          }).board;
        });
        const firstKey = resourceKey(panes[0]);
        const openedId =
          next.panes.find((item) => resourceKey(item) === firstKey)?.id ??
          panes[0].id;
        const createdGroup = next.groups.length > beforeCount;
        const targetGroup = next.groups.find((group) =>
          group.tabIds.includes(openedId),
        );
        if (targetGroup) {
          setFocusedGroup(targetGroup.id);
          setMaximized((prev) =>
            createdGroup ? null : prev ? targetGroup.id : null,
          );
        }
        setPicker(null);
        toast.show(`已加入 ${panes.length} 个运行中的 Agent`, {
          variant: "success",
        });
        return true;
      } catch (error) {
        toast.error(errorMessage(error));
        return false;
      }
    },
    [bridge.data, buildPane, setBoard, toast],
  );
  const createBrowser = useCallback(
    (workspaceId: string) => {
      const selected = pickerRef.current;
      if (!selected || !browserTabs) return;
      if (
        selected.destination === "new" &&
        boardRef.current.groups.length >= MAX_SPLITS
      ) {
        toast.error(SPLIT_LIMIT_MESSAGE);
        return;
      }
      const workspaceKey = browserTabs.buildWorkspaceTabPersistenceKey({
        serverId: host.id,
        workspaceId,
      });
      if (!workspaceKey) return;
      try {
        createDeckBrowserTab(browserTabs, workspaceKey, (target) =>
          chooseTarget(target, workspaceId),
        );
      } catch (error) {
        toast.error(errorMessage(error));
      }
    },
    [browserTabs, chooseTarget, host.id, toast],
  );
  useEffect(() => {
    if (!browserTabs || !routeActive || !deckSettings.autoOpenBrowserTabs)
      return;
    return observeBrowserTabs(
      browserTabs,
      host.id,
      () =>
        new Set(
          boardRef.current.panes
            .filter(
              (pane) =>
                pane.serverId === host.id &&
                !boardRef.current.groups.some(
                  (g) => g.binding?.workspaceId === pane.workspaceId,
                ),
            )
            .map((pane) => pane.workspaceId),
        ),
      (target, workspaceId, background) => {
        if (!routeActiveRef.current) return;
        const groupId = browserDestination(
          boardRef.current,
          host.id,
          workspaceId,
          visibleGroup ?? groupFocus,
        );
        if (!groupId) return;
        if (background) {
          const pane = buildPane(target, workspaceId);
          setBoard((current) =>
            addPane(current, pane, { groupId, background }),
          );
        } else {
          openTarget(target, workspaceId, groupId);
        }
      },
    );
  }, [
    browserTabs,
    routeActive,
    deckSettings.autoOpenBrowserTabs,
    host.id,
    visibleGroup,
    groupFocus,
    buildPane,
    setBoard,
    openTarget,
  ]);
  useEffect(() => {
    if (!browserTabs) return;
    const store = browserTabs.useBrowserStore;
    const pruneClosedBrowsers = ({
      browsersById,
    }: ReturnType<typeof store.getState>) => {
      setBoard((current) => {
        const closed = current.panes.filter(
          (pane) =>
            pane.target.kind === "browser" &&
            !pane.followedBy &&
            !tabIsOnAnotherDevice(pane) &&
            !browsersById[pane.target.browserId],
        );
        return closed.reduce((next, pane) => removeTab(next, pane.id), current);
      });
    };
    if (store.persist?.hasHydrated() !== false)
      pruneClosedBrowsers(store.getState());
    const stopHydration = store.persist?.onFinishHydration(pruneClosedBrowsers);
    const unsubscribe = store.subscribe((state, previous) => {
      if (
        state.browsersById !== previous.browsersById &&
        store.persist?.hasHydrated() !== false
      )
        pruneClosedBrowsers(state);
    });
    return () => {
      stopHydration?.();
      unsubscribe();
    };
  }, [browserTabs, setBoard]);
  const createAgent = useCallback(() => {
    const groupId = visibleGroup ?? groupFocus;
    const group = boardRef.current.groups.find((item) => item.id === groupId);
    const pane = boardRef.current.panes.find(
      (item) => item.id === group?.activeTabId,
    );
    if (pane)
      openTarget(
        { kind: "draft", draftId: `draft-${id()}` },
        pane.workspaceId,
        groupId,
        "current",
        pane.workspaceName,
      );
    else showPicker(groupId, null, "new");
  }, [visibleGroup, groupFocus, openTarget, showPicker]);

  const createWorkspace = useCallback(
    async (input: WorkspaceCreation) => {
      const selected = pickerRef.current;
      if (!selected || workspaceCreation.current)
        throw new Error("请等待当前操作完成。");
      if (
        selected.destination === "new" &&
        boardRef.current.groups.length >= MAX_SPLITS
      )
        throw new Error(SPLIT_LIMIT_MESSAGE);
      if (!bridge.data?.hasPanel("draft"))
        throw new Error("当前 Paseo 尚未注册 draft 面板。");
      workspaceCreation.current = true;
      setBusy(true);
      try {
        const workspace = await paseo.workspaces.create(
          workspaceCreationOptions(input),
        );
        const refreshed = await directory.refetch();
        const observed = refreshed.data?.workspaces.find(
          (entry) => entry.id === workspace.id,
        );
        const snapshot =
          observed ?? workspace.current() ?? (await workspace.refresh());
        if (snapshot && !observed) {
          cache.setQueryData<Directory>(
            directoryKey(host.id),
            (current) =>
              current && {
                ...current,
                workspaces: [
                  snapshot,
                  ...current.workspaces.filter(
                    (entry) => entry.id !== snapshot.id,
                  ),
                ].slice(0, 200),
              },
          );
        }
        const { groups } = readBoardSnapshot(host.id);
        const destination =
          groups.find((group) => group.id === selected.groupId) ?? groups[0];
        openTarget(
          { kind: "draft", draftId: `draft-${input.idempotencyKey}` },
          workspace.id,
          destination.id,
          selected.destination === "new" && groups.length >= MAX_SPLITS
            ? "current"
            : selected.destination,
          snapshot ? workspaceLabel(snapshot) : undefined,
          selected.splitDirection,
          selected.free ? null : selected.bindingId,
        );
        toast.show("workspace 已创建", { variant: "success" });
      } finally {
        workspaceCreation.current = false;
        setBusy(false);
      }
    },
    [bridge.data, paseo, cache, host.id, directory.refetch, openTarget, toast],
  );

  const createFile = useCallback(
    async (workspaceId: string, input: string) => {
      const selected = pickerRef.current;
      if (!selected || fileCreation.current)
        throw new Error("请等待当前操作完成。");
      if (
        selected.destination === "new" &&
        boardRef.current.groups.length >= MAX_SPLITS
      )
        throw new Error(SPLIT_LIMIT_MESSAGE);
      const native = bridge.data;
      const client = native?.getHostRuntimeStore().getClient(host.id);
      if (!client?.createFileEntry || !native?.hasPanel("file"))
        throw new Error("当前 Paseo 不支持新建文件。");
      const workspace = directoryRef.current?.workspaces.find(
        (entry) => entry.id === workspaceId,
      );
      if (!workspace?.workspaceDirectory)
        throw new Error("找不到此 workspace 的目录。");
      const { path, parentPath, name } = workspaceFilePath(input);
      fileCreation.current = true;
      setBusy(true);
      try {
        const result = await client.createFileEntry({
          cwd: workspace.workspaceDirectory,
          parentPath,
          name,
          kind: "file",
        });
        if (!result.success)
          throw new Error(result.error ?? "Paseo 未确认文件创建。");
        openTarget(
          { kind: "file", path: result.path ?? path },
          workspaceId,
          selected.groupId,
          selected.destination,
          undefined,
          selected.splitDirection,
          selected.free ? null : selected.bindingId,
        );
        void cache.invalidateQueries({
          queryKey: ["deck-picker-files", host.id, workspaceId],
        });
      } finally {
        fileCreation.current = false;
        setBusy(false);
      }
    },
    [bridge.data, host.id, openTarget, cache],
  );

  const archiveAgent = useCallback(
    async (agentId: string, confirm?: NativeBridge["confirmDialog"]) => {
      if (!bridge.data || archiving.current) return;
      archiving.current = true;
      setBusy(true);
      try {
        const agent =
          directoryRef.current?.agents.find((item) => item.id === agentId) ??
          (await paseo.agents.ref(agentId).refresh())?.agent;
        if (!agent) {
          toast.error("找不到此 Agent。");
          return;
        }
        const running = isRunning(agent);
        if (
          shouldConfirmCloseAction(
            "archive_agent",
            running,
            settingsRef.current,
          )
        ) {
          const confirmed = await (confirm ?? bridge.data.confirmDialog)({
            title: "归档 Agent",
            message: `确定归档「${agent.title ?? "未命名 Agent"}」吗？${running ? "\n\n该 Agent 正在运行，归档会停止当前任务。" : ""}\n\n归档后将从资源列表移除，并关闭它在工作台中的标签页。`,
            confirmLabel: "归档",
            cancelLabel: "取消",
            destructive: true,
          });
          if (!confirmed) return;
        }
        await paseo.agents.ref(agentId).archive();
        setBoard((current) =>
          closeBoardTabs(
            current,
            current.panes
              .filter(
                (pane) =>
                  pane.serverId === host.id &&
                  pane.target.kind === "agent" &&
                  pane.target.agentId === agentId,
              )
              .map((pane) => pane.id),
            { emptySplitBehavior: settingsRef.current.emptySplitBehavior },
          ),
        );
        void directory.refetch();
      } catch (error) {
        toast.error(`归档失败：${errorMessage(error)}`);
      } finally {
        archiving.current = false;
        setBusy(false);
      }
    },
    [bridge.data, paseo, host.id, setBoard, directory.refetch, toast],
  );
  const closeTerminalSession = useCallback(
    async (terminalId: string, confirm?: NativeBridge["confirmDialog"]) => {
      if (!bridge.data || closingTerminals.current.has(terminalId)) return;
      closingTerminals.current.add(terminalId);
      setBusy(true);
      try {
        const terminal = directoryRef.current?.terminals.find(
          (item) => item.id === terminalId,
        );
        const title = terminal?.title || terminal?.name || "终端";
        if (
          shouldConfirmCloseAction("kill_terminal", true, settingsRef.current)
        ) {
          const confirmed = await (confirm ?? bridge.data.confirmDialog)({
            title: "关闭终端",
            message: `确定关闭「${title}」吗？\n\n关闭将终止后台终端进程，并移除工作台中对应的标签页。`,
            confirmLabel: "关闭终端",
            cancelLabel: "取消",
            destructive: true,
          });
          if (!confirmed) return;
        }
        await paseo.terminals.ref(terminalId).kill();
        setBoard((current) =>
          closeBoardTabs(
            current,
            current.panes
              .filter(
                (pane) =>
                  pane.serverId === host.id &&
                  pane.target.kind === "terminal" &&
                  pane.target.terminalId === terminalId,
              )
              .map((pane) => pane.id),
            { emptySplitBehavior: settingsRef.current.emptySplitBehavior },
          ),
        );
        cache.setQueryData<Directory>(
          directoryKey(host.id),
          (current) =>
            current && {
              ...current,
              terminals: current.terminals.filter(
                (item) => item.id !== terminalId,
              ),
            },
        );
        void bridge.data.queryClient.invalidateQueries({
          queryKey: ["terminals", host.id],
        });
        void directory.refetch();
      } catch (error) {
        toast.error(`关闭终端失败：${errorMessage(error)}`);
      } finally {
        closingTerminals.current.delete(terminalId);
        setBusy(false);
      }
    },
    [bridge.data, paseo, host.id, setBoard, cache, directory.refetch, toast],
  );
  const archiveWorkspaceAt = useCallback(
    async (
      workspaceId: string,
      options?: { groupId?: string; confirm?: NativeBridge["confirmDialog"] },
    ): Promise<boolean> => {
      const native = bridge.data;
      if (!native || archiving.current || closingAll.current) return false;
      const serverId = host.id;
      const belongsToWorkspace = (pane: Pane) =>
        pane.serverId === serverId && pane.workspaceId === workspaceId;
      const affected = boardRef.current.panes.filter(belongsToWorkspace);
      if (affected.some((pane) => pendingCloses.current.has(pane.id)))
        return false;
      archiving.current = true;
      setBusy(true);
      affected.forEach((pane) => pendingCloses.current.add(pane.id));
      const resumes: (() => void)[] = [];
      let committed = false;
      try {
        const workspace =
          directoryRef.current?.workspaces.find(
            (item) => item.id === workspaceId,
          ) ?? (await paseo.workspaces.ref(workspaceId).refresh());
        if (!workspace) throw new Error("找不到此 workspace");
        if (workspace.archivingAt) return false;

        let modified = false;
        for (const pane of affected) {
          const attributes = native.getPanelInstanceAttributes({
            serverId,
            workspaceId,
            workspace: createNativeWorkspaceRef(serverId, workspaceId),
            tabId: `${instanceId}:${edits.key(pane.id)}`,
          });
          if (!attributes.modified) continue;
          modified = true;
          const resume = attributes?.suspendPendingSave?.();
          if (resume) resumes.push(resume);
        }
        const message = [
          `确定归档「${workspaceLabel(workspace)}」吗？`,
          "归档会停止该 workspace 中运行的 Agent 和终端，关闭相关 Tab，并收起因此变空的 Deck 分屏。",
        ];
        if (workspace.workspaceKind === "worktree")
          message.push("Paseo 会移除该 worktree 的工作目录。");
        if (modified) message.push("Tab 中未保存的更改将被放弃。");
        const confirmed = await (options?.confirm ?? native.confirmDialog)({
          title: "归档 workspace",
          message: message.join("\n\n"),
          confirmLabel: modified ? "放弃更改并归档" : "归档",
          cancelLabel: "取消",
          destructive: true,
        });
        if (!confirmed) return false;

        const result = await paseo.workspaces.archive(workspaceId);
        if (result.error || !result.archivedAt)
          throw new Error(result.error ?? "Paseo 未确认归档");
        setBoard((current) =>
          removeWorkspaceTabs(current, serverId, workspaceId, {
            keepEmptyGroups: settingsRef.current.emptySplitBehavior === "keep",
          }),
        );
        committed = true;
        if (options?.groupId && routeActiveRef.current) {
          const { groups } = readBoardSnapshot(serverId);
          const group =
            groups.find((item) => item.id === options.groupId) ?? groups[0];
          setFocusedGroup(group.id);
          actionOwner.current = group.activeTabId;
          scheduleFrame(() =>
            focusControl(
              group.activeTabId
                ? `split-tab-${group.activeTabId}`
                : `split-add-${group.id}`,
            ),
          );
        }
        cache.setQueryData<Directory>(
          directoryKey(serverId),
          (current) =>
            current && {
              ...current,
              workspaces: current.workspaces.filter(
                (entry) => entry.id !== workspaceId,
              ),
            },
        );
        await directory.refetch();
        toast.show("workspace 已归档", { variant: "success" });
        return true;
      } catch (error) {
        toast.error(`归档 workspace 失败：${errorMessage(error)}`);
        return false;
      } finally {
        if (!committed) resumes.forEach((resume) => resume());
        affected.forEach((pane) => pendingCloses.current.delete(pane.id));
        archiving.current = false;
        setBusy(false);
      }
    },
    [
      bridge.data,
      host.id,
      instanceId,
      paseo,
      cache,
      setBoard,
      directory.refetch,
      toast,
    ],
  );
  const archiveWorkspace = useCallback(
    async (tabId: string) => {
      const source = boardRef.current.panes.find((pane) => pane.id === tabId);
      if (source?.serverId === host.id)
        await archiveWorkspaceAt(source.workspaceId, {
          groupId: groupOf(tabId)?.id,
        });
    },
    [archiveWorkspaceAt, groupOf, host.id],
  );
  const openPluginPanel = useCallback(
    (request: PluginPanelRequest): boolean => {
      if (!routeActiveRef.current || request.serverId !== host.id) return false;
      const current = boardRef.current;
      const source = current.panes.find(
        (pane) => pane.id === actionOwner.current,
      );
      const group = source ? groupOf(source.id) : undefined;
      if (!source || !group || source.workspaceId !== request.workspaceId)
        return false;
      try {
        const target: Target = {
          kind: "plugin",
          pluginId: request.pluginId,
          panelId: request.panelId,
          context: request.context,
          ...(request.agentId ? { agentId: request.agentId } : {}),
        };
        const installation = bridge.data?.pluginButtonStore
          .getSnapshot()
          .find(
            (entry) =>
              entry.installation.id === request.pluginId &&
              entry.installation.serverId === request.serverId,
          )?.installation;
        const panel = installation?.workspacePanels.find(
          (panel) =>
            panel.id === request.panelId && panel.context === request.context,
        );
        const openerTabId =
          source.presentation === "inspector" ? source.openerTabId : source.id;
        let title = request.panelId;
        if (panel) {
          try {
            title =
              typeof panel.title === "string"
                ? panel.title
                : (installation?.i18n?.resolve(panel.title) ?? title);
          } catch {
            // A failing translation must not prevent opening the panel.
          }
        }
        const pane: Pane = {
          id: id(),
          serverId: source.serverId,
          workspaceId: source.workspaceId,
          workspaceName: source.workspaceName,
          title,
          target,
          presentation: request.location === "explorer" ? "inspector" : "tab",
          openerTabId,
        };
        const nextBoard = setBoard((value) => {
          const duplicate = value.panes.find(
            (item) => resourceKey(item) === resourceKey(pane),
          );
          let next = addPane(value, pane, { groupId: group.id });
          if (duplicate && pane.presentation === "inspector")
            next = moveTab(next, duplicate.id, group.id);
          if (duplicate)
            next = {
              ...next,
              panes: next.panes.map((item) =>
                item.id === duplicate.id
                  ? {
                      ...item,
                      title,
                      presentation: pane.presentation,
                      openerTabId,
                    }
                  : item,
              ),
            };
          return next;
        });
        const openedId =
          nextBoard.panes.find(
            (item) => resourceKey(item) === resourceKey(pane),
          )?.id ?? pane.id;
        const destination = groupOf(openedId);
        if (destination) setFocusedGroup(destination.id);
        actionOwner.current = openedId;
        setPicker(null);
      } catch (error) {
        toast.error(errorMessage(error));
      }
      return true;
    },
    [host.id, bridge.data, groupOf, setBoard, toast],
  );
  useEffect(
    () =>
      bridge.data
        ? installPluginPanelRouter(bridge.data, openPluginPanel)
        : undefined,
    [bridge.data, openPluginPanel],
  );
  useEffect(
    () => (bridge.data ? installSplitMenuPlacement(bridge.data) : undefined),
    [bridge.data],
  );
  const openFromPane = useCallback(
    (tabId: string, target: Target, side = false) => {
      const pane = boardRef.current.panes.find((pane) => pane.id === tabId),
        group = groupOf(tabId);
      if (pane && group)
        openTarget(
          target,
          pane.workspaceId,
          group.id,
          side ? "new" : "current",
          pane.workspaceName,
        );
      if (target.kind === "terminal") void directory.refetch();
    },
    [groupOf, openTarget, directory.refetch],
  );
  const openInPlace = useCallback(
    (tabId: string, target: Target, workspaceId?: string) => {
      const source = boardRef.current.panes.find((pane) => pane.id === tabId);
      const group = groupOf(tabId);
      if (source && group && workspaceId && workspaceId !== source.workspaceId)
        openTarget(target, workspaceId, group.id);
      else openFromPane(tabId, target);
    },
    [openFromPane, openTarget, groupOf],
  );
  const openForkTab = useCallback(
    (request: ForkTabRequest): boolean => {
      if (!routeActiveRef.current || request.serverId !== host.id) return false;
      const source = boardRef.current.panes.find(
        (pane) =>
          pane.serverId === request.serverId &&
          pane.workspaceId === request.workspaceId &&
          pane.target.kind === "agent" &&
          pane.target.agentId === request.sourceAgentId,
      );
      if (!source) return false;
      openInPlace(source.id, request.target, request.workspaceId);
      return true;
    },
    [host.id, openInPlace],
  );
  const openSubagent = useCallback(
    (tabId: string, target: SubagentTarget, workspaceId?: string) => {
      if (!routeActiveRef.current) return;
      const source = boardRef.current.panes.find((pane) => pane.id === tabId);
      if (!source) return;
      try {
        if (!bridge.data?.hasPanel(target.kind))
          throw new Error(`当前 Paseo 尚未注册 ${target.kind} 面板。`);
        const destination = workspaceId ?? source.workspaceId;
        const workspace = directoryRef.current?.workspaces.find(
          (item) => item.id === destination,
        );
        const pane: Pane = {
          id: id(),
          serverId: source.serverId,
          workspaceId: destination,
          workspaceName:
            destination === source.workspaceId
              ? source.workspaceName
              : workspace
                ? workspaceLabel(workspace)
                : destination,
          title: titleFor(target),
          target,
        };
        const subagentOptions = {
          target: settingsRef.current.subagentOpenTarget,
          makeGroupId: () => `group-${id()}`,
        };
        const opened = openSubagentTab(
          boardRef.current,
          tabId,
          pane,
          subagentOptions,
        );
        if (!opened) return;
        setBoard(
          (current) =>
            openSubagentTab(current, tabId, pane, subagentOptions)?.board ??
            current,
        );
        setFocusedGroup(opened.groupId);
        setMaximized((current) => (current ? opened.groupId : null));
        actionOwner.current = opened.tabId;
        setPicker(null);
      } catch (error) {
        toast.error(errorMessage(error));
      }
    },
    [bridge.data, setBoard, titleFor, toast],
  );
  useEffect(
    () =>
      bridge.data ? installForkTabRouter(bridge.data, openForkTab) : undefined,
    [bridge.data, openForkTab],
  );
  const openToSide = useCallback(
    (tabId: string, target: Target) => openFromPane(tabId, target, true),
    [openFromPane],
  );
  const importFromPane = useCallback(
    (tabId: string) => {
      const group = groupOf(tabId);
      if (group) showPicker(group.id);
    },
    [groupOf, showPicker],
  );
  const onRunningChange = useCallback((tabId: string, running: boolean) => {
    if (running) runningTabs.current.add(tabId);
    else runningTabs.current.delete(tabId);
  }, []);
  const confirmRunningTabs = useCallback(
    async (panes: Pane[]) => {
      if (!settingsRef.current.confirmRemoveRunningAgentTab) return true;
      const running = panes.filter((pane) => {
        if (runningTabs.current.has(pane.id)) return true;
        if (pane.target.kind !== "agent") return false;
        const agentId = pane.target.agentId;
        const agent = directoryRef.current?.agents.find(
          (item) => item.id === agentId,
        );
        return agent && isRunning(agent);
      });
      if (!running.length) return true;
      if (!bridge.data) return false;
      const titles = running.map((pane) => {
        const agentId =
          pane.target.kind === "agent" ? pane.target.agentId : null;
        const title = directoryRef.current?.agents.find(
          (item) => item.id === agentId,
        )?.title;
        return `「${title ?? pane.title}」`;
      });
      return bridge.data.confirmDialog({
        title: "关闭运行中的 Tab",
        message: `${titles.join("、")}仍在运行，确定${panes.length === 1 ? "关闭这个 Tab" : "关闭所选 Tab"}吗？\n\n关闭只会移除工作台中的标签页，Agent 会继续运行，可从添加面板重新打开。`,
        confirmLabel: "关闭 Tab",
        cancelLabel: "取消",
        destructive: false,
      });
    },
    [bridge.data],
  );
  const closeTab = useCallback(
    async (tabId: string, options?: { removeOnly?: boolean }) => {
      const pane = boardRef.current.panes.find((item) => item.id === tabId);
      if (!pane || pendingCloses.current.has(tabId)) return;
      const action = closeIntent(
        pane,
        options?.removeOnly ? "removeOnly" : "single",
        pane.target.kind === "agent" &&
          settingsRef.current.agentTabCloseAction === "archive"
          ? "archive"
          : pane.target.kind === "terminal" &&
              settingsRef.current.terminalTabCloseAction === "kill"
            ? "kill"
            : "remove",
      );
      if (action === "kill" || action === "archive") {
        if (
          pane.target.kind === "agent" &&
          settingsRef.current.agentTabCloseAction === "archive"
        ) {
          await archiveAgent(pane.target.agentId);
          return;
        }
        if (
          pane.target.kind === "terminal" &&
          settingsRef.current.terminalTabCloseAction === "kill"
        ) {
          await closeTerminalSession(pane.target.terminalId);
          return;
        }
      }
      pendingCloses.current.add(tabId);
      try {
        if (!(await confirmRunningTabs([pane]))) return;
        const attributes = bridge.data?.getPanelInstanceAttributes({
          serverId: pane.serverId,
          workspaceId: pane.workspaceId,
          workspace: createNativeWorkspaceRef(pane.serverId, pane.workspaceId),
          tabId: `${instanceId}:${edits.key(pane.id)}`,
        });
        if (attributes?.modified && bridge.data) {
          const resume = attributes?.suspendPendingSave?.();
          let discard = false;
          try {
            discard = await bridge.data.confirmDialog({
              title: "文件尚未保存",
              message: "关闭这个 Tab 并放弃未保存的更改？",
              confirmLabel: "放弃更改并关闭",
              cancelLabel: "继续编辑",
              destructive: true,
            });
          } finally {
            if (!discard) resume?.();
          }
          if (!discard) return;
        }
        if (
          pane.target.kind === "draft" &&
          !attributes?.modified &&
          bridge.data &&
          !(await bridge.data.confirmDialog({
            destructive: true,
            title: "关闭草稿",
            message: "确认已保留需要的内容？",
            confirmLabel: "继续关闭",
            cancelLabel: "继续编辑",
          }))
        )
          return;
        edits.allow([pane], () =>
          setBoard((current) => {
            const next = closeSelection(
              current,
              { panes: [pane], virtual: [] },
              settingsRef.current.emptySplitBehavior === "keep",
            );
            return pane.presentation === "inspector" &&
              pane.openerTabId &&
              next.panes.some((value) => value.id === pane.openerTabId)
              ? activateTab(next, pane.openerTabId)
              : next;
          }),
        );
      } catch (error) {
        toast.error(errorMessage(error));
      } finally {
        pendingCloses.current.delete(tabId);
      }
    },
    [
      archiveAgent,
      bridge.data,
      closeTerminalSession,
      confirmRunningTabs,
      instanceId,
      setBoard,
      toast,
    ],
  );
  const closeEmptyGroup = useCallback(
    (groupId: string) => {
      const current = boardRef.current;
      const next = setBoard((value) => removeEmptyGroup(value, groupId));
      if (next === current) return;
      cancelFrame.current?.();
      cancelFrame.current = null;
      pendingResize.current = null;
      resizeStart.current = null;
      const index = current.groups.findIndex((group) => group.id === groupId);
      const remaining = next.groups[Math.min(index, next.groups.length - 1)];
      setFocusedGroup(remaining.id);
      setMaximized((value) => (value === groupId ? null : value));
      setPicker((value) => (value?.groupId === groupId ? null : value));
      actionOwner.current = remaining.activeTabId;
      scheduleFrame(() =>
        focusControl(
          remaining.activeTabId
            ? `split-tab-${remaining.activeTabId}`
            : `split-add-${remaining.id}`,
        ),
      );
    },
    [setBoard],
  );
  const closeCurrentTab = useCallback(() => {
    const group = boardRef.current.groups.find(
      (item) => item.id === (visibleGroup ?? groupFocus),
    );
    const tabId = group?.activeTabId;
    if (!tabId) {
      if (group?.binding) focusControl(`split-add-${group.id}`);
      else if (group) closeEmptyGroup(group.id);
      return;
    }
    const previousIndex = boardRef.current.groups.findIndex(
      (item) => item.id === group.id,
    );
    void closeTab(tabId).then(() => {
      if (boardRef.current.panes.some((pane) => pane.id === tabId)) return;
      const groups = boardRef.current.groups;
      const remaining =
        groups.find((item) => item.id === group.id) ??
        groups[Math.min(previousIndex, groups.length - 1)];
      if (!remaining) return;
      setFocusedGroup(remaining.id);
      scheduleFrame(() =>
        focusControl(
          remaining.activeTabId
            ? `split-tab-${remaining.activeTabId}`
            : `split-add-${remaining.id}`,
        ),
      );
    });
  }, [closeTab, closeEmptyGroup, groupFocus, visibleGroup]);
  const closeTabAndFocus = useCallback(
    async (tabId: string, options?: { removeOnly?: boolean }) => {
      const group = groupOf(tabId);
      if (!group) return;
      const previousIndex = boardRef.current.groups.findIndex(
        (item) => item.id === group.id,
      );
      await closeTab(tabId, options);
      const groups = boardRef.current.groups;
      const remaining =
        groups.find((item) => item.id === group.id) ??
        groups[Math.min(previousIndex, groups.length - 1)];
      if (!remaining) return;
      setFocusedGroup(remaining.id);
      scheduleFrame(() =>
        focusControl(
          remaining.activeTabId
            ? `split-tab-${remaining.activeTabId}`
            : `split-add-${remaining.id}`,
        ),
      );
    },
    [closeTab, groupOf],
  );
  const closeTabs = useCallback(
    async (
      groupId: string,
      ids: string[],
      removeGroup = false,
      selection?: ReturnType<typeof selectionFor>,
      unbind?: string,
    ) => {
      const group = boardRef.current.groups.find((item) => item.id === groupId);
      if (
        !group ||
        (!ids.length && !selection?.virtual.length && !unbind) ||
        (removeGroup && boardRef.current.groups.length <= 1) ||
        closingAll.current ||
        ids.some((id) => pendingCloses.current.has(id))
      )
        return;
      const closing = boardRef.current.panes.filter((pane) =>
        ids.includes(pane.id),
      );
      const resumes: (() => void)[] = [];
      let committed = false;
      closingAll.current = true;
      ids.forEach((id) => pendingCloses.current.add(id));
      try {
        if (!(await confirmRunningTabs(closing))) return;
        for (const pane of closing) {
          const attributes = bridge.data?.getPanelInstanceAttributes({
            serverId: pane.serverId,
            workspaceId: pane.workspaceId,
            workspace: createNativeWorkspaceRef(
              pane.serverId,
              pane.workspaceId,
            ),
            tabId: `${instanceId}:${edits.key(pane.id)}`,
          });
          if (
            (!attributes?.modified && pane.target.kind !== "draft") ||
            !bridge.data
          )
            continue;
          const resume = attributes?.suspendPendingSave?.();
          if (resume) resumes.push(resume);
          const discard = await bridge.data.confirmDialog({
            title: "文件尚未保存",
            message: `「${pane.title}」有未保存的更改。放弃这些更改并继续关闭所选 Tab？`,
            confirmLabel: "放弃更改并继续",
            cancelLabel: "取消关闭",
            destructive: true,
          });
          if (!discard) return;
        }
        if (removeGroup && boardRef.current.groups.length <= 1) return;
        const confirmed = { panes: closing, virtual: selection?.virtual ?? [] };
        edits.allow(closing, () =>
          setBoard((current) => {
            if (unbind) {
              const latest = current.groups.find(
                (g) => g.binding?.id === unbind,
              );
              if (!latest) return current;
              if (
                JSON.stringify(latest.tabIds) !==
                  JSON.stringify(group.tabIds) ||
                closing.some(
                  (p) =>
                    !current.panes.some(
                      (now) =>
                        now.id === p.id &&
                        now.followedBy === unbind &&
                        resourceKey(now) === resourceKey(p),
                    ),
                )
              )
                throw new Error("工作区内容已变化，请重新确认。");
              return detachWorkspace(
                current,
                unbind,
                settingsRef.current.emptySplitBehavior === "keep",
              );
            }
            return closeSelection(current, confirmed, true);
          }),
        );
        if (unbind) {
          setMaximized(null);
          setFocusedGroup(
            boardRef.current.groups.find((g) => g.id === groupId)?.id ??
              boardRef.current.groups[0].id,
          );
          committed = true;
          return;
        }
        committed = true;
        if (removeGroup) {
          closeEmptyGroup(group.id);
          return;
        }
        setFocusedGroup(group.id);
        const activeId = boardRef.current.groups.find(
          (item) => item.id === group.id,
        )?.activeTabId;
        scheduleFrame(() =>
          focusControl(
            activeId ? `split-tab-${activeId}` : `split-add-${group.id}`,
          ),
        );
      } catch (error) {
        toast.error(errorMessage(error));
      } finally {
        if (!committed) resumes.forEach((resume) => resume());
        ids.forEach((id) => pendingCloses.current.delete(id));
        closingAll.current = false;
      }
    },
    [
      bridge.data,
      confirmRunningTabs,
      closeEmptyGroup,
      instanceId,
      setBoard,
      toast,
    ],
  );
  const closeRelatedTabs = useCallback(
    async (tabId: string, scope: RelatedTabs) => {
      const group = groupOf(tabId);
      if (group)
        await closeTabs(
          group.id,
          relatedTabIds(boardRef.current, tabId, scope),
          false,
          selectionFor(boardRef.current, tabId, scope),
        );
    },
    [closeTabs, groupOf],
  );
  const closeGroup = useCallback(
    (groupId: string) => {
      const group = boardRef.current.groups.find((item) => item.id === groupId);
      if (group?.binding) {
        const binding = group.binding;
        const ids = boardRef.current.panes
          .filter((p) => p.followedBy === binding.id)
          .map((p) => p.id);
        void bridge.data
          ?.confirmDialog({
            destructive: false,
            title: "从 Deck 移除工作区",
            message:
              "解除「" +
              binding.name +
              "」绑定，将移除 " +
              ids.length +
              " 个跟随标签，保留 " +
              (group.tabIds.length - ids.length) +
              " 个手动标签。原会话与终端会继续运行。",
            confirmLabel: "移除工作区",
            cancelLabel: "取消",
          })
          .then((ok) => {
            if (!ok) return;
            const latest = boardRef.current.groups.find(
              (g) => g.id === groupId,
            );
            if (
              latest?.binding?.id !== binding.id ||
              JSON.stringify(latest.tabIds) !== JSON.stringify(group.tabIds)
            ) {
              toast.error("工作区已变化，请重新确认。");
              return;
            }
            void closeTabs(groupId, ids, false, undefined, binding.id);
          });
        return;
      }
      if (!group || boardRef.current.groups.length <= 1) return;
      if (!group.tabIds.length) closeEmptyGroup(groupId);
      else void closeTabs(groupId, group.tabIds, true);
    },
    [closeEmptyGroup, closeTabs, bridge.data, toast],
  );
  const closeAllTabs = useCallback(async () => {
    if (closingAll.current || pendingCloses.current.size) return;
    closingAll.current = true;
    const selection = selectionFor(boardRef.current, "", "all");
    const closing = selection.panes;
    closing.forEach((pane) => pendingCloses.current.add(pane.id));
    const resumes: (() => void)[] = [];
    let committed = false;
    try {
      if (!(await confirmRunningTabs(closing))) return;
      for (const pane of closing) {
        const attributes = bridge.data?.getPanelInstanceAttributes({
          serverId: pane.serverId,
          workspaceId: pane.workspaceId,
          workspace: createNativeWorkspaceRef(pane.serverId, pane.workspaceId),
          tabId: `${instanceId}:${edits.key(pane.id)}`,
        });
        if (
          (!attributes?.modified && pane.target.kind !== "draft") ||
          !bridge.data
        )
          continue;
        const resume = attributes?.suspendPendingSave?.();
        if (resume) resumes.push(resume);
        const discard = await bridge.data.confirmDialog({
          title: "文件尚未保存",
          message: `「${pane.title}」有未保存的更改。放弃这些更改并继续关闭所有 Tab？`,
          confirmLabel: "放弃更改并继续",
          cancelLabel: "取消关闭所有 Tab",
          destructive: true,
        });
        if (!discard) return;
      }
      edits.allow(closing, () =>
        setBoard((current) =>
          closeConfirmedTabs(closeSelection(current, selection), []),
        ),
      );
      committed = true;
      setMaximized(null);
      setFocusedGroup(boardRef.current.groups[0].id);
      actionOwner.current = null;
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      if (!committed) resumes.forEach((resume) => resume());
      closing.forEach((pane) => pendingCloses.current.delete(pane.id));
      closingAll.current = false;
    }
  }, [bridge.data, confirmRunningTabs, instanceId, setBoard, toast]);
  const retarget = useCallback(
    (tabId: string, target: Target) => {
      const parsed = targetSchema.safeParse(target);
      if (!parsed.success) return;
      const previous = boardRef.current.panes.find((p) => p.id === tabId);
      edits.allow(
        previous?.target.kind === "draft" && parsed.data.kind === "agent"
          ? [previous]
          : [],
        () =>
          setBoard((current) =>
            retargetWorkspacePane(
              current,
              tabId,
              parsed.data,
              titleFor(parsed.data),
            ),
          ),
      );
      void directory.refetch();
    },
    [setBoard, titleFor, directory.refetch],
  );
  const setPaneState = useCallback(
    (tabId: string, state: Pane["state"]) =>
      setLocalPaneState(host.id, tabId, state),
    [host.id],
  );
  const createTerminalAt = useCallback(
    async (
      workspaceId: string,
      selected: Pick<
        Picker,
        "groupId" | "destination" | "splitDirection" | "bindingId" | "free"
      >,
    ) => {
      if (terminalCreation.current) return;
      if (
        selected.destination === "new" &&
        boardRef.current.groups.length >= MAX_SPLITS
      ) {
        toast.error(SPLIT_LIMIT_MESSAGE);
        return;
      }
      terminalCreation.current = true;
      setBusy(true);
      try {
        const terminal = await paseo.workspaces
          .ref(workspaceId)
          .terminals.create({ name: "Deck terminal" });
        openTarget(
          { kind: "terminal", terminalId: terminal.id },
          workspaceId,
          selected.groupId,
          selected.destination,
          undefined,
          selected.splitDirection,
          selected.free ? null : selected.bindingId,
        );
        void directory.refetch();
      } catch (error) {
        toast.error(errorMessage(error));
      } finally {
        terminalCreation.current = false;
        setBusy(false);
      }
    },
    [paseo, openTarget, directory.refetch, toast],
  );
  const createTerminal = useCallback(
    (workspaceId: string) => {
      const selected = pickerRef.current;
      if (selected) void createTerminalAt(workspaceId, selected);
    },
    [createTerminalAt],
  );
  const newTerminal = useCallback(() => {
    const groupId = visibleGroup ?? groupFocus;
    const group = boardRef.current.groups.find((item) => item.id === groupId);
    const pane = boardRef.current.panes.find(
      (item) => item.id === group?.activeTabId,
    );
    if (pane)
      void createTerminalAt(pane.workspaceId, {
        groupId,
        destination: "current",
      });
    else showPicker(groupId, null, "new-terminal");
  }, [visibleGroup, groupFocus, createTerminalAt, showPicker]);
  const maximize = useCallback((groupId: string) => {
    setFocusedGroup(groupId);
    setMaximized((current) => (current === groupId ? null : groupId));
  }, []);
  const flushResize = useCallback(() => {
    cancelFrame.current?.();
    cancelFrame.current = null;
    const next = pendingResize.current;
    const start = resizeStart.current;
    pendingResize.current = null;
    setResizePreview(null);
    if (next && start)
      setBoard((current) =>
        resizeKey(current) === start.layoutKey
          ? { ...current, ...next }
          : current,
      );
  }, [setBoard]);
  const startResize = useCallback(
    (axis: Axis, boundary: number, dividerId: string) => {
      flushResize();
      const current = boardRef.current;
      if (current.splitTree) {
        const divider = boardGeometry(
          current,
          viewport.width,
          viewport.height,
        ).dividers.find((value) => value.id === dividerId);
        if (!divider || divider.treePath === undefined) return;
        resizeStart.current = {
          layoutKey: resizeKey(current),
          axis,
          boundary,
          weights: [divider.ratio!, 1 - divider.ratio!],
          dimension: divider.dimension!,
          treePath: divider.treePath,
          tree: current.splitTree,
        };
        return;
      }
      const tracks = layoutTracks(boardRef.current);
      resizeStart.current = {
        layoutKey: resizeKey(current),
        axis,
        boundary,
        weights: axis === "x" ? tracks.columnWeights : tracks.rowWeights,
        dimension: axis === "x" ? viewport.width : viewport.height,
      };
    },
    [flushResize, viewport.width, viewport.height],
  );
  const moveResize = useCallback((delta: number) => {
    const start = resizeStart.current;
    if (!start || start.dimension <= 0) return;
    const index = start.boundary - 1;
    const weights = [...start.weights];
    const pair = weights[index] + weights[index + 1];
    const minimum = Math.min(100 / start.dimension, pair / 3);
    const next = Math.max(
      minimum,
      Math.min(pair - minimum, weights[index] + delta / start.dimension),
    );
    weights[index] = next;
    weights[index + 1] = pair - next;
    pendingResize.current =
      start.tree && start.treePath !== undefined
        ? { splitTree: resizeSplitTree(start.tree, start.treePath, next) }
        : start.axis === "x"
          ? {
              columnWeights: weights,
              ...(weights.length === 2
                ? { ratio: Math.max(0.2, Math.min(0.8, weights[0])) }
                : {}),
            }
          : { rowWeights: weights };
    if (!cancelFrame.current)
      cancelFrame.current = scheduleFrame(() => {
        cancelFrame.current = null;
        setResizePreview(pendingResize.current);
      });
  }, []);
  const finishResize = useCallback(() => {
    flushResize();
    resizeStart.current = null;
  }, [flushResize]);
  const calculatedLayout = useMemo(
    () =>
      boardGeometry(
        resizePreview ? { ...board, ...resizePreview } : board,
        viewport.width,
        viewport.height,
      ),
    [
      board.groups,
      board.direction,
      board.ratio,
      board.layout,
      board.columnWeights,
      board.rowWeights,
      board.splitTree,
      resizePreview,
      viewport,
    ],
  );
  const geometry = useMemo(
    () =>
      visibleGroup
        ? new Map(
            board.groups.map((group) => [
              group.id,
              {
                left: 0,
                top: 0,
                width: viewport.width,
                height: viewport.height,
                insetX: 0,
                insetY: 0,
              },
            ]),
          )
        : calculatedLayout.rects,
    [visibleGroup, board.groups, viewport, calculatedLayout],
  );
  const groupPanes = useMemo(
    () =>
      new Map(
        board.groups.map((group) => [
          group.id,
          group.tabIds.map(
            (tabId) => board.panes.find((pane) => pane.id === tabId)!,
          ),
        ]),
      ),
    [board.groups, board.panes],
  );
  const tabRects = useMemo(
    () =>
      new Map(
        board.panes.map((pane) => {
          const group = board.groups.find((group) =>
              group.tabIds.includes(pane.id),
            )!,
            rect = geometry.get(group.id)!;
          const inspector = groupInspector(board, group);
          const sideWidth = Math.min(
            320,
            Math.max(0, rect.width - 16),
            Math.max(240, rect.width * 0.45),
          );
          const isSide = inspector?.panel.id === pane.id;
          const isOpener = inspector?.opener.id === pane.id;
          const insetX = rect.insetX,
            insetY = rect.insetY;
          return [
            pane.id,
            {
              left: rect.left + insetX + (isSide ? rect.width - sideWidth : 0),
              top: rect.top + barHeight + insetY,
              width: Math.max(
                0,
                (isSide
                  ? sideWidth
                  : isOpener && rect.width >= 560
                    ? rect.width - sideWidth
                    : rect.width) - insetX,
              ),
              height: Math.max(0, rect.height - barHeight - insetY),
            },
          ];
        }),
      ),
    [board.panes, board.groups, board.direction, geometry, barHeight],
  );
  const { openedAgentDecks, openedResources } = useMemo(() => {
    const openedAgentDecks = new Map<string, number>();
    const openedResources = new Map<string, number>();
    for (const pane of board.panes) {
      if (pane.serverId !== host.id) continue;
      const groupIndex = board.groups.findIndex((group) =>
        group.tabIds.includes(pane.id),
      );
      if (groupIndex < 0) continue;
      openedResources.set(resourceKey(pane), groupIndex + 1);
      if (pane.target.kind === "agent")
        openedAgentDecks.set(pane.target.agentId, groupIndex + 1);
    }
    return { openedAgentDecks, openedResources };
  }, [board.panes, board.groups, host.id]);
  const menuActionsFor = useCallback(
    (groupId: string): PaneMenuAction[] => {
      const group = board.groups.find((group) => group.id === groupId);
      if (!group) return [];
      const pane = board.panes.find((pane) => pane.id === group.activeTabId);
      const run = (callback: () => void) => () => {
        setPicker(null);
        try {
          callback();
        } catch (error) {
          toast.error(errorMessage(error));
        }
      };
      const actions: PaneMenuAction[] = [];
      const binding = group.binding;
      if (binding) {
        actions.push({
          label: "在原工作区打开",
          icon: "ExternalLink",
          category: "其它",
          run: run(() =>
            navigation?.openWorkspace({
              serverId: host.id,
              workspaceId: binding.workspaceId,
            }),
          ),
        });
        const hidden = binding.entries.filter((e) => e.hidden);
        if (hidden.length)
          actions.push({
            label: "显示隐藏标签 (" + hidden.length + ")",
            icon: "Eye",
            category: "其它",
            run: run(() => {
              const ids = hidden.map(() => id());
              setBoard((current) =>
                hidden.reduce(
                  (value, e, i) =>
                    restoreEntry(value, binding.id, e.id, host.id, ids[i]),
                  current,
                ),
              );
            }),
          });
        actions.push(
          {
            label: "添加到自由分屏",
            icon: "Plus",
            category: "其它",
            run: run(() => {
              if (
                board.groups.every((g) => g.binding) &&
                board.groups.length >= MAX_SPLITS
              )
                throw new Error("请先腾出一个自由分屏");
              showPicker(group.id);
              setPicker((current) =>
                current
                  ? {
                      ...current,
                      free: true,
                      bindingId: undefined,
                      destination: "auto",
                    }
                  : null,
              );
            }),
          },
          {
            label: "从 Deck 移除工作区",
            icon: "X",
            category: "关闭",
            run: run(() => closeGroup(group.id)),
          },
        );
      }
      if (pane) {
        for (const { command, ...choice } of moveChoices(
          board,
          group,
          pane.id,
          (p) => titleFor(p.target),
        )) {
          actions.push({
            ...choice,
            category: "移动",
            run: run(() => {
              if (command.kind === "reorder")
                return dropTab(pane.id, group.id, command.index);
              if (command.kind === "split")
                return splitDraggedTab(pane.id, group.id, command.edge);
              const { destination } = command;
              setBoard((current) =>
                moveTab(current, pane.id, destination, false, undefined, {
                  keepEmptySource:
                    settingsRef.current.emptySplitBehavior === "keep",
                }),
              );
              setFocusedGroup(destination);
              setMaximized((current) => (current ? destination : null));
            }),
          });
        }
      }
      for (const { command, ...choice } of layoutChoices(board)) {
        actions.push({
          ...choice,
          category: "排版",
          run: run(() => {
            const preset = command !== "column" && command !== "equal";
            if (preset) {
              cancelFrame.current?.();
              cancelFrame.current = null;
              pendingResize.current = null;
              resizeStart.current = null;
            }
            setBoard((current) => changeLayout(current, command, pane?.id));
            if (preset) {
              const nextGroup = pane
                ? groupOf(pane.id)
                : boardRef.current.groups[0];
              if (nextGroup) setFocusedGroup(nextGroup.id);
              setMaximized(null);
            }
          }),
        });
      }
      if (pane) {
        actions.push({
          label: "在原 workspace 打开",
          icon: "ExternalLink",
          category: "其它",
          run: run(() => {
            if (pane.target.kind === "agent")
              navigation?.openAgent({
                serverId: pane.serverId,
                agentId: pane.target.agentId,
              });
            else
              navigation?.openWorkspace({
                serverId: pane.serverId,
                workspaceId: pane.workspaceId,
              });
          }),
        });
        actions.push({
          label: pane.followedBy ? "在 Deck 隐藏" : "关闭当前 Tab",
          icon: "X",
          category: "关闭",
          run: run(() => void closeTab(pane.id)),
        });
      } else if (!binding && board.groups.length > 1)
        actions.push({
          label: "关闭空分屏",
          icon: "X",
          category: "其它",
          run: run(() => {
            setBoard((current) => ({
              ...current,
              groups: current.groups.filter((item) => item.id !== group.id),
            }));
            setMaximized(null);
          }),
        });
      actions.push({
        label: "关闭所有 Tab",
        icon: "X",
        category: "关闭",
        destructive: true,
        disabled:
          !board.panes.length &&
          !board.groups.some((g) => g.binding?.entries.some((e) => !e.hidden)),
        run: run(() => void closeAllTabs()),
      });
      return actions;
    },
    [
      board.layout,
      groupOf,
      closeAllTabs,
      closeGroup,
      host.id,
      board.groups,
      board.panes,
      board.direction,
      showPicker,
      titleFor,
      setBoard,
      navigation,
      closeTab,
      dropTab,
      splitDraggedTab,
      board.splitTree,
      toast,
    ],
  );
  const menuActionsByGroup = useMemo(
    () =>
      new Map(
        board.groups.map((group) => [group.id, menuActionsFor(group.id)]),
      ),
    [board.groups, menuActionsFor],
  );
  const menuActions = picker
    ? (menuActionsByGroup.get(picker.groupId) ?? [])
    : [];
  const updateDestination = useCallback((destination: DeckDestination) => {
    writePickerDestination(destination);
    setPicker((current) => (current ? { ...current, destination } : current));
  }, []);
  const iconScope = routeActive
    ? (picker && picker.mode !== "menu"
        ? (directory.data?.workspaces.map((workspace) => workspace.id) ?? [])
        : [
            ...board.panes.map((pane) => pane.workspaceId),
            ...board.groups.flatMap((g) =>
              g.binding ? [g.binding.workspaceId] : [],
            ),
          ]
      ).join("\0")
    : "";
  const iconWorkspaceIds = useMemo(
    () => new Set(iconScope ? iconScope.split("\0") : []),
    [iconScope],
  );
  const resizePicker = useCallback(
    (requested: number) =>
      setPicker((current) => {
        if (!current || current.mode !== "menu") return current;
        const bounds = current.bounds;
        const height = Math.min(
          requested,
          bounds ? Math.max(180, bounds.height - 16) : requested,
        );
        if (Math.abs(height - current.rect.height) < 1) return current;
        const below = bounds ? bounds.height - bounds.bottom - 8 : 0;
        const top = bounds
          ? below >= height || below >= bounds.top
            ? Math.min(bounds.bottom + 4, bounds.height - height - 8)
            : Math.max(8, bounds.top - height - 4)
          : current.rect.top;
        return {
          ...current,
          rect: { ...current.rect, top: Math.max(8, top), height },
        };
      }),
    [],
  );
  const groupTitle = (tabId: string | null) => {
    const pane = board.panes.find((pane) => pane.id === tabId);
    return pane
      ? pane.target.kind === "agent"
        ? titleFor(pane.target)
        : pane.title
      : "空分屏";
  };
  const colors = theme.colors;
  if (Platform.OS !== "web")
    return (
      <View style={{ padding: 24 }}>
        <Text style={{ color: colors.foreground }}>
          Paseo Deck 需要 Paseo 0.13.0 以上的桌面版或 Web 版。
        </Text>
      </View>
    );
  const removeOnlyTab = useCallback(
    (tabId: string) => void closeTabAndFocus(tabId, { removeOnly: true }),
    [closeTabAndFocus],
  );
  const content = bridge.data ? (
    <>
      <PendingEditsView
        items={edits.pending()}
        selected={editing}
        choose={setEditing}
        release={releasePending}
        theme={theme}
      />
      <RouteActivity bridge={bridge.data} onChange={setRouteActive} />
      <NativeKeyboard
        bridge={bridge.data}
        enabled={routeActive && picker === null && !editing && !workspaceJoin}
        onNewTab={openNewTab}
        onCloseTab={closeCurrentTab}
        onCycleTab={cycleCurrentTab}
        onJumpTab={jumpToTab}
        onNewAgent={createAgent}
        onNewTerminal={newTerminal}
        onSplit={openSplit}
      />
      <DeckTabShortcuts
        active={routeActive}
        pickerOpen={picker !== null || !!editing || !!workspaceJoin}
        onCycleTab={cycleCurrentTab}
      />
      {layout.compact && board.groups.length > 1 && (
        <View
          style={{
            height: 28,
            borderBottomWidth: 1,
            borderColor: colors.border,
          }}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{
              alignItems: "center",
              gap: 2,
              paddingHorizontal: 4,
            }}
          >
            {board.groups.map((group, index) => (
              <Pressable
                key={group.id}
                accessibilityRole="button"
                accessibilityLabel={`切换分屏 ${index + 1} · ${groupTitle(group.activeTabId)}`}
                accessibilityState={{ selected: groupFocus === group.id }}
                aria-pressed={groupFocus === group.id}
                onPress={() => {
                  setFocusedGroup(group.id);
                  setMaximized(null);
                }}
                style={{
                  paddingHorizontal: 8,
                  height: 25,
                  justifyContent: "center",
                  borderRadius: 4,
                  backgroundColor:
                    groupFocus === group.id ? colors.surface2 : "transparent",
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    maxWidth: 120,
                    fontSize: 11,
                    color: colors.foregroundMuted,
                  }}
                >
                  {groupTitle(group.activeTabId)}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
      <View
        ref={workarea}
        testID="split-workarea"
        style={{
          flex: 1,
          minHeight: 0,
          position: "relative",
          overflow: "hidden",
        }}
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setViewport((current) =>
            current.width === width && current.height === height
              ? current
              : { width, height },
          );
        }}
      >
        {board.groups.map((group) => {
          const rect = geometry.get(group.id)!,
            hidden =
              !!editing || Boolean(visibleGroup && visibleGroup !== group.id),
            insetX = rect.insetX,
            insetY = rect.insetY;
          return (
            <View
              key={group.id}
              testID={`split-group-${group.id}`}
              style={{
                position: "absolute",
                left: rect.left + insetX,
                top: rect.top + insetY,
                width: Math.max(0, rect.width - insetX),
                height: Math.max(0, rect.height - insetY),
                display: hidden ? "none" : "flex",
              }}
            >
              <TabStrip
                board={board}
                openWorkspace={() => {
                  if (group.binding)
                    navigation?.openWorkspace({
                      serverId: host.id,
                      workspaceId: group.binding.workspaceId,
                    });
                }}
                hideVirtual={(entryId) => {
                  if (group.binding)
                    setBoard((b) => hideEntry(b, group.binding!.id, entryId));
                }}
                openBound={(target) => {
                  if (group.binding)
                    openTarget(
                      target,
                      group.binding.workspaceId,
                      group.id,
                      "current",
                      group.binding.name,
                      undefined,
                      group.binding.id,
                    );
                }}
                mountKey={edits.key}
                group={group}
                instanceId={instanceId}
                panes={groupPanes.get(group.id)!}
                agents={directory.data?.agents ?? []}
                directory={directory.data}
                host={host}
                wide={!layout.compact && rect.width >= 560}
                width={rect.width}
                menuActions={menuActionsByGroup.get(group.id) ?? []}
                onFocus={focusTab}
                beforeAction={beforeWorkspaceAction}
                onOpen={openInPlace}
                bridge={bridge.data!}
                theme={theme}
                compact={layout.compact}
                active={routeActive && !hidden}
                maximized={maximized === group.id}
                deckSettings={deckSettings}
                onSelect={selectTab}
                onRunningChange={onRunningChange}
                onClose={closeTabAndFocus}
                onRemoveOnly={removeOnlyTab}
                onCloseTerminal={closeTerminalSession}
                onArchive={archiveAgent}
                onArchiveWorkspace={archiveWorkspace}
                onCloseGroup={
                  group.binding || board.groups.length > 1
                    ? closeGroup
                    : undefined
                }
                onCloseRelated={closeRelatedTabs}
                onResourceChanged={directory.refetch}
                onAdd={showPicker}
                onMenu={showMenu}
                onMaximize={maximize}
                onOpenSettings={handleOpenSettings}
                onAnchor={registerAnchor}
              />
              {!group.tabIds.length && (
                <View
                  style={{
                    flex: 1,
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 12,
                  }}
                >
                  <Icon
                    icon={DeckIcon}
                    size={22}
                    color={colors.foregroundMuted}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="添加资源"
                    onPress={() => showPicker(group.id)}
                    style={{
                      paddingHorizontal: 14,
                      paddingVertical: 9,
                      borderRadius: 5,
                      backgroundColor: colors.surface1,
                    }}
                  >
                    <Text
                      style={{ fontSize: 12, color: colors.foregroundMuted }}
                    >
                      添加资源
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>
          );
        })}
        {[
          ...board.panes.map((pane) => ({
            pane,
            key: edits.key(pane.id),
            saved: true,
          })),
          ...edits.pending().map((item) => ({ ...item, saved: false })),
        ].map(({ pane, key, saved }) => {
          const group = saved
            ? board.groups.find((g) => g.tabIds.includes(pane.id))
            : undefined;
          const visible = group
            ? !editing &&
              (group.activeTabId === pane.id ||
                groupInspector(board, group)?.opener.id === pane.id) &&
              (!visibleGroup || visibleGroup === group.id)
            : editing === key;
          if (visible && saved) edits.visit(pane);
          const live = () => edits.active(key, pane.id);
          return (
            <PaneFrame
              key={key}
              pane={pane}
              nativeTabId={instanceId + ":" + key}
              rect={
                saved
                  ? tabRects.get(pane.id)!
                  : {
                      left: 0,
                      top: 0,
                      width: viewport.width,
                      height: viewport.height,
                    }
              }
              bridge={bridge.data!}
              theme={theme}
              visible={visible}
              focused={visible && (!group || groupFocus === group.id)}
              onFocus={(id) => {
                if (live()) focusTab(id);
              }}
              onClose={(id) => {
                if (live()) void closeTab(id);
                else if (!saved) setEditing(null);
              }}
              onImport={(id) => {
                if (live()) importFromPane(id);
              }}
              onOpen={(...args) => {
                if (live()) openInPlace(...args);
              }}
              onOpenSide={(...args) => {
                if (live()) openToSide(...args);
              }}
              onOpenSubagent={(...args) => {
                if (live()) openSubagent(...args);
              }}
              onRetarget={(...args) => {
                if (live()) retarget(...args);
              }}
              onState={(...args) => {
                if (live()) setPaneState(...args);
              }}
            />
          );
        })}
        {!editing &&
          !visibleGroup &&
          calculatedLayout.dividers.map((divider) => (
            <LayoutDivider
              key={divider.id}
              id={divider.id}
              rect={divider.rect}
              axis={divider.axis}
              boundary={divider.boundary}
              theme={theme}
              onStart={startResize}
              onMove={moveResize}
              onEnd={finishResize}
            />
          ))}
        <TabDragLayer
          area={workarea}
          enabled={routeActive && !picker}
          getGroups={getGroups}
          onDrop={dropOnTarget}
          theme={theme}
        />
      </View>
      {picker?.mode === "menu" && (
        <View style={{ position: "absolute", inset: 0, zIndex: 100 }}>
          <Pressable
            accessibilityLabel="关闭资源选择器"
            onPress={dismiss}
            style={{ position: "absolute", inset: 0 }}
          />
          <View
            role="dialog"
            accessibilityLabel={
              picker.mode === "menu" ? "分屏操作" : "添加资源"
            }
            pointerEvents={picker.bounds ? "auto" : "none"}
            style={{
              // Keep sizing and Escape handling active without painting at the fallback position.
              opacity: picker.bounds ? 1 : 0,
              position: "absolute",
              left: picker.rect.left,
              top: picker.rect.top,
              width: picker.rect.width,
              height: picker.mode === "menu" ? undefined : picker.rect.height,
              maxHeight: picker.rect.height,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface1,
              overflow: "hidden",
            }}
          >
            {pickerContent()}
          </View>
        </View>
      )}
      <Modal
        visible={Boolean(picker && picker.mode !== "menu")}
        transparent
        animationType="none"
        onRequestClose={dismiss}
        onDismiss={afterPickerDismiss}
      >
        <View
          style={{
            flex: 1,
            padding: layout.compact ? 12 : 32,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Pressable
            accessibilityLabel="关闭资源选择器"
            onPress={dismiss}
            style={{
              position: "absolute",
              inset: 0,
              backgroundColor: colors.surface0,
              opacity: 0.82,
            }}
          />
          <View
            testID="split-add-dialog"
            role="dialog"
            accessibilityLabel="添加到 Deck"
            aria-modal
            style={{
              width: "100%",
              maxWidth: 780,
              height: 640,
              maxHeight: "100%",
              flexShrink: 1,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 14,
              backgroundColor: colors.surface0,
              overflow: "hidden",
              boxShadow: "0px 24px 80px rgba(0, 0, 0, 0.22)",
            }}
          >
            {picker && picker.mode !== "menu" && pickerContent()}
          </View>
        </View>
      </Modal>
    </>
  ) : (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: colors.foregroundMuted }}>
        {bridge.error ? errorMessage(bridge.error) : "正在接入原生面板…"}
      </Text>
    </View>
  );
  function pickerContent() {
    const selected = board.groups.find((group) => group.id === picker!.groupId),
      active = board.panes.find((pane) => pane.id === selected?.activeTabId);
    return (
      <ResourcePicker
        key={picker!.key}
        bridge={bridge.data!}
        serverId={host.id}
        theme={theme}
        directory={directory.data}
        initialMode={picker!.mode}
        restricted={!picker!.free && !!selected?.binding}
        defaultWorkspaceId={
          picker!.free
            ? undefined
            : (selected?.binding?.workspaceId ?? active?.workspaceId)
        }
        boundDeck={(workspaceId) => {
          const n = board.groups.findIndex(
            (g) => g.binding?.workspaceId === workspaceId,
          );
          return n < 0 ? undefined : n + 1;
        }}
        onJoinWorkspace={(workspaceId) => {
          const w = directory.data?.workspaces.find(
            (w) => w.id === workspaceId,
          );
          setPicker(null);
          setWorkspaceJoin({
            workspaceId,
            name: w ? workspaceLabel(w) : workspaceId,
            focus: selected?.id,
          });
        }}
        openedAgentDecks={openedAgentDecks}
        openedResources={openedResources}
        browserTabs={browserTabs}
        destination={picker!.destination}
        onDestination={updateDestination}
        onOpen={chooseTarget}
        onOpenMany={chooseTargets}
        onTerminal={createTerminal}
        onBrowser={createBrowser}
        onCreateWorkspace={createWorkspace}
        onCreateFile={createFile}
        onArchive={archiveAgent}
        onCloseTerminal={closeTerminalSession}
        onArchiveWorkspace={(id, confirm) =>
          archiveWorkspaceAt(id, { confirm })
        }
        onClose={dismiss}
        onRefresh={() => void directory.refetch()}
        busy={busy}
        error={directory.error ? errorMessage(directory.error) : null}
        onHeightChange={resizePicker}
        menuActions={menuActions}
      />
    );
  }
  return (
    <View ref={root} testID="split-board" style={{ flex: 1, minHeight: 0 }}>
      {(bridge.error || (directory.error && !picker)) && (
        <View style={{ paddingHorizontal: 12, paddingVertical: 8, gap: 6 }}>
          <Text style={{ color: colors.foreground, fontSize: 12 }}>
            {errorMessage(bridge.error ?? directory.error)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="重试"
            onPress={() => {
              void bridge.refetch();
              void directory.refetch();
            }}
          >
            <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
              重试
            </Text>
          </Pressable>
        </View>
      )}
      {sync.status === "error" && (
        <Pressable
          accessibilityRole="button"
          onPress={() => void refreshBoardSync(host.id)}
          style={{ paddingHorizontal: 12, paddingVertical: 6 }}
        >
          <Text
            accessibilityLiveRegion="polite"
            style={{ color: colors.statusWarning, fontSize: 12 }}
          >
            Deck 同步：{sync.error} · 重试
          </Text>
        </Pressable>
      )}
      {bridge.data ? (
        <WorkspaceIcons
          bridge={bridge.data}
          hostId={host.id}
          directory={directory.data}
          workspaceIds={iconWorkspaceIds}
          allProjects={Boolean(picker && picker.mode !== "menu")}
        >
          {content}
        </WorkspaceIcons>
      ) : (
        content
      )}
      {workspaceJoin && (
        <WorkspaceJoinDialog
          hostId={host.id}
          theme={theme}
          request={workspaceJoin}
          onDone={completeJoin}
        />
      )}
      {!onOpenSettings && (
        <DeckSettingsModal
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          host={host}
          theme={theme}
          layout={layout}
        />
      )}
    </View>
  );
}
