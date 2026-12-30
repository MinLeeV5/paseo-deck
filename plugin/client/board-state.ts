import { workspaceController } from "./workspace-follow";
import { observeWorkspaceArchives } from "./workspace-archives";
import { openSource } from "./workspace-layout-source";
import { workspaceLocks, loadNativeBridge, listenForLocalBoard } from "./web";
import { bridgeInfoRpc } from "../shared/bridge";
import { takeWriter } from "./workspace-writer";
import { adaptBoardLayout } from "../shared/layout";
import type { WriteResult } from "./board-sync";
import { boardCache, paneStateEdit } from "./board-cache";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import {
  readDeckBoardRpc,
  watchDeckBoard,
  watchLocalAgentTitles,
  writeDeckBoardRpc,
} from "../shared/board-sync";
import {
  emptyBoard,
  restoreBoard,
  type Board,
  type Pane,
} from "../shared/model";
import {
  createDeckBoardSync,
  loadingBoard,
  type BoardEdit,
  type BoardSyncStatus,
} from "./board-sync";
import {
  addDeckAgent,
  createBoardStore,
  type DeckAgentEntry,
} from "./deck-entry";
import {
  readDeckSettings,
  readLocalBoardSyncEnabled,
  subscribeDeckSettings,
  subscribeLocalBoardSyncEnabled,
} from "./settings-state";

declare const window: {
  localStorage: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
  };
};
const storage = (key: string, value?: string) => {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  try {
    if (value !== undefined) window.localStorage.setItem(key, value);
    else return window.localStorage.getItem(key);
  } catch {
    // Client storage is a cache. The host still saves the shared layout.
  }
  return null;
};
const newId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const deviceKey = "paseo-deck:device-id";
let deviceId: string;
export function boardDeviceId() {
  if (!deviceId) {
    deviceId = storage(deviceKey) ?? `device-${newId()}`;
    storage(deviceKey, deviceId);
  }
  return deviceId;
}

export function tabIsOnAnotherDevice(pane: Pane) {
  return Boolean(pane.deviceId && pane.deviceId !== boardDeviceId());
}

const legacyKey = (hostId: string) => `paseo-deck:board:${hostId}`;
const cache = boardCache(storage);
const errors = new Map<string, string>();
const reload = new Map<string, () => void>();
const load = (hostId: string) => {
  try {
    const board = cache.read(
      hostId,
      readLocalBoardSyncEnabled() ? "shared" : "local",
    );
    errors.delete(hostId);
    return board ?? emptyBoard;
  } catch (error) {
    errors.set(hostId, String(error));
    return emptyBoard;
  }
};
const boards = createBoardStore(
  load,
  (hostId) => readDeckSettings(hostId).autoEqualizeSplits,
);
const states = new Map<string, BoardSyncStatus>();
const listeners = new Set<() => void>();
const controllers = new Map<string, ReturnType<typeof workspaceController>>();
const localWrites = new Map<
  string,
  (update: BoardEdit, optimistic: boolean) => Promise<WriteResult>
>();
const sourceChanges = new Set<() => void>();
export function workspaceFor(hostId: string) {
  const current = controllers.get(hostId);
  if (!current) throw new Error("Deck 正在连接，请稍后重试。");
  return current;
}
export function useWorkspaceFailures(hostId: string) {
  const get = () => controllers.get(hostId)?.failures;
  return useSyncExternalStore(
    (cb) => {
      sourceChanges.add(cb);
      return () => {
        sourceChanges.delete(cb);
      };
    },
    get,
    get,
  );
}
const sessions = new Map<string, ReturnType<typeof createDeckBoardSync>>();
const sessionCleanups = new Map<string, () => void>();

export const beforeBoardReplace = boards.beforeReplace;
export const readBoardSnapshot = boards.read;
export const subscribeBoardSnapshot = boards.subscribe;
export const readBoardFocus = boards.readFocus;
export const rememberBoardFocus = boards.rememberFocus;

function subscribeStatus(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function useBoardSyncStatus(hostId: string) {
  return useSyncExternalStore(
    subscribeStatus,
    () => states.get(hostId) ?? loadingBoard,
    () => loadingBoard,
  );
}
export function refreshBoardSync(hostId: string) {
  if (errors.has(hostId)) return reload.get(hostId)?.();
  return sessions.get(hostId)?.refresh();
}

function publish(hostId: string, board: Board, mode: "local" | "shared") {
  cache.save(hostId, mode, board);
  boards.replace(hostId, board);
}

export function editBoard(hostId: string, update: BoardEdit): Board {
  if (errors.has(hostId)) throw new Error(errors.get(hostId));
  const session = sessions.get(hostId);
  const local = localWrites.get(hostId);
  if (local) {
    const previous = boards.read(hostId);
    const next = boards.publish(hostId, update(previous));
    if (next !== previous) void local(update, true);
    return next;
  }
  if (session) return session.edit(update);
  const next = boards.publish(hostId, update(boards.read(hostId)));
  publish(hostId, next, "local");
  return next;
}

export function setLocalPaneState(
  hostId: string,
  tabId: string,
  state: Pane["state"],
) {
  const board = boards.read(hostId);
  const pane = board.panes.find(({ id }) => id === tabId);
  if (!pane || pane.state === state) return;
  const edit = paneStateEdit(pane, state);
  const session = sessions.get(hostId);
  if (session && !session.local) publish(hostId, edit(board), "shared");
  else editBoard(hostId, edit);
}

export function joinAgentToDeck(entry: DeckAgentEntry) {
  const focus =
    boards.lastFree(entry.serverId) ?? readBoardFocus(entry.serverId);
  const paneId = `deck-${newId()}`;
  const groupId = `deck-${newId()}`;
  const board = editBoard(entry.serverId, (current) => {
    let first = true;
    return addDeckAgent(current, entry, focus, () => {
      if (!first) return groupId;
      first = false;
      return paneId;
    }).board;
  });
  const pane = board.panes.find(
    ({ target, workspaceId }) =>
      workspaceId === entry.workspaceId &&
      target.kind === "agent" &&
      target.agentId === entry.agentId,
  )!;
  rememberBoardFocus(
    entry.serverId,
    board.groups.find((group) => group.tabIds.includes(pane.id))!.id,
  );
  return pane.id;
}

export function installDeckBoardSync(client: PluginClientContext) {
  const connectedHosts = new Set<string>();
  const cleanFollowers = new Map<string, () => void>();
  function startFollowers(hostId: string, mode: "local" | "shared") {
    cleanFollowers.get(hostId)?.();
    const locks = workspaceLocks();
    let live = true;
    let count = 0;
    const read = () => boards.read(hostId);
    const localRead = () => cache.read(hostId, "local") ?? emptyBoard;
    const refresh = () => {
      if (live && !count) {
        const saved = localRead();
        if (JSON.stringify(saved) !== JSON.stringify(read()))
          boards.replace(hostId, saved);
      }
    };
    const stop =
      mode === "local" && locks ? listenForLocalBoard(refresh) : undefined;
    const commit = async (
      update: BoardEdit,
      optimistic: boolean,
    ): Promise<WriteResult> => {
      count++;
      const lease = await takeWriter(locks, "deck-local-write:" + hostId, true);
      try {
        if (!live) return "disposed";
        if (!lease) throw new Error("当前窗口无法写入独立布局。");
        const original = localRead();
        const next = adaptBoardLayout(original, update(original), {
          autoEqualize: readDeckSettings(hostId).autoEqualizeSplits,
        });
        if (next !== original) cache.save(hostId, "local", next);
        return next !== original ? "saved" : "stale";
      } catch (error) {
        if (optimistic)
          setStatus(hostId, { status: "error", error: String(error) });
        return "rejected";
      } finally {
        lease?.release();
        count--;
        refresh();
      }
    };
    if (mode === "local" && locks) localWrites.set(hostId, commit);
    const controller = workspaceController({
      hostId,
      scope: mode,
      deviceId: boardDeviceId(),
      locks,
      read,
      watch: boards.subscribe,
      edit: (update) => editBoard(hostId, update),
      confirm: (update) =>
        mode === "local"
          ? commit(update, false)
          : (sessions.get(hostId)?.confirm(update) ??
            Promise.resolve("disposed")),
      async source(id) {
        const bridge = await loadNativeBridge(() =>
          client.rpc(bridgeInfoRpc, {}),
        ).catch(() => undefined);
        return openSource(client, hostId, id, bridge);
      },
      changed() {
        for (const cb of sourceChanges) cb();
      },
    });
    controllers.set(hostId, controller);
    const stopArchives = observeWorkspaceArchives(
      client,
      hostId,
      read,
      boards.subscribe,
      (update) => editBoard(hostId, update),
      () => readDeckSettings(hostId).emptySplitBehavior === "keep",
    );
    cleanFollowers.set(hostId, () => {
      live = false;
      stopArchives();
      stop?.();
      controller.dispose();
      controllers.delete(hostId);
      localWrites.delete(hostId);
      cleanFollowers.delete(hostId);
    });
  }
  const setStatus = (hostId: string, state: BoardSyncStatus) => {
    const previous = states.get(hostId);
    if (
      state === previous ||
      (state.status === "error" &&
        previous?.status === "error" &&
        state.error === previous.error)
    )
      return;
    states.set(hostId, state);
    if (state.status === "ready" && !controllers.has(hostId))
      startFollowers(hostId, "shared");
    if (
      state.status === "local" &&
      (previous?.status !== "local" || !controllers.has(hostId))
    )
      startFollowers(hostId, "local");
    for (const listener of listeners) listener();
  };
  const disconnectHost = (hostId: string) => {
    cleanFollowers.get(hostId)?.();
    sessionCleanups.get(hostId)?.();
    sessionCleanups.delete(hostId);
    sessions.delete(hostId);
  };
  const observeLocalTitles = (hostId: string) => {
    const contract = watchLocalAgentTitles;
    if (!contract || typeof client.subscribe !== "function") return;
    let release: ReturnType<PluginClientContext["subscribe"]> | undefined;
    let key = "[]";
    const update = () => {
      const agentIds = readDeckSettings(hostId).autoCorrectAgentTitles
        ? boards
            .read(hostId)
            .panes.flatMap(({ target }) =>
              target.kind === "agent" ? [target.agentId] : [],
            )
            .sort()
        : [];
      const next = JSON.stringify(agentIds);
      if (key === next) return;
      release?.();
      release = undefined;
      key = next;
      if (!agentIds.length) return;
      const reset = () => {
        if (key === next) key = "[]";
      };
      try {
        release = client.subscribe(contract, { agentIds }, () => {}, {
          onClosed: reset,
        });
        void release.ready.catch(reset);
      } catch {
        // Older hosts may not support subscription RPCs.
        reset();
      }
    };
    const stopBoard = boards.subscribe(update);
    const stopSettings = subscribeDeckSettings(update);
    update();
    sessionCleanups.set(hostId, () => {
      stopBoard();
      stopSettings();
      release?.();
    });
  };
  const connectHost = (hostId: string) => {
    if (sessionCleanups.has(hostId)) return;
    reload.set(hostId, () => connectHost(hostId));
    const cached = load(hostId);
    if (errors.has(hostId)) {
      setStatus(hostId, { status: "error", error: errors.get(hostId)! });
      return;
    }
    boards.replace(hostId, cached);
    if (!readLocalBoardSyncEnabled()) {
      setStatus(hostId, { status: "local" });
      observeLocalTitles(hostId);
      return;
    }
    if (typeof client.rpc !== "function") {
      sessionCleanups.set(hostId, () => {});
      boards.replace(hostId, cache.read(hostId, "local") ?? emptyBoard);
      setStatus(hostId, { status: "local" });
      return;
    }
    let legacy: Board | null = null;
    try {
      const raw =
        storage("paseo-deck:v3:local:" + hostId) === null
          ? storage(legacyKey(hostId))
          : null;
      if (raw) legacy = restoreBoard(JSON.parse(raw));
    } catch {
      /* Never import a damaged legacy value. */
    }
    const session = createDeckBoardSync({
      hostId,
      deviceId: boardDeviceId(),
      legacyBoard: legacy,
      independent: () => cache.read(hostId, "local") ?? emptyBoard,
      read: () => client.rpc(readDeckBoardRpc, {}),
      write: (input) => client.rpc(writeDeckBoardRpc, input),
      current: () => boards.read(hostId),
      publish: (board, mode) => publish(hostId, board, mode),
      status: (state) => setStatus(hostId, state),
      shouldAutoEqualize: () => readDeckSettings(hostId).autoEqualizeSplits,
      reportEditError: (error) =>
        setStatus(hostId, {
          status: "error",
          error: error instanceof Error ? error.message : String(error),
        }),
    });
    sessions.set(hostId, session);
    let poll: ReturnType<typeof setInterval> | undefined;
    let stopped = false;
    const startPolling = () => {
      if (
        stopped ||
        poll !== undefined ||
        states.get(hostId)?.status === "local"
      )
        return;
      void session.refresh();
      poll = setInterval(() => {
        if (states.get(hostId)?.status !== "local") void session.refresh();
      }, 1_500);
    };
    let handle: ReturnType<PluginClientContext["subscribe"]> | undefined;
    if (watchDeckBoard && typeof client.subscribe === "function") {
      try {
        handle = client.subscribe(watchDeckBoard, {}, session.receive, {
          onClosed: startPolling,
        });
      } catch {
        // A client without plugin subscriptions can still fetch the layout.
      }
    }
    if (handle) {
      void handle.ready.catch(startPolling);
      void session.refresh();
    } else startPolling();
    sessionCleanups.set(hostId, () => {
      stopped = true;
      clearInterval(poll);
      handle?.();
      session.dispose();
    });
  };
  const stopSyncToggle = subscribeLocalBoardSyncEnabled(() => {
    for (const hostId of connectedHosts) {
      disconnectHost(hostId);
      if (readLocalBoardSyncEnabled()) setStatus(hostId, loadingBoard);
      connectHost(hostId);
    }
  });
  return {
    connect(hostId: string) {
      connectedHosts.add(hostId);
      connectHost(hostId);
    },
    dispose() {
      stopSyncToggle();
      for (const hostId of Array.from(connectedHosts)) {
        disconnectHost(hostId);
        reload.delete(hostId);
        errors.delete(hostId);
        states.delete(hostId);
      }
      connectedHosts.clear();
    },
  };
}
