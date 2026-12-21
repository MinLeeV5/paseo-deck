import type { PluginClientContext } from "@getpaseo/plugin/client";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import {
  defaultDeckPreferences,
  readDeckPreferencesRpc,
  resetDeckPreferencesRpc,
  restoreDeckPreferences,
  watchDeckPreferences,
  writeDeckPreferencesRpc,
  type DeckPreferences,
} from "../shared/settings";
import {
  createDeckSettingsSync,
  loadingSettings,
  type SettingsSyncStatus,
} from "./settings-sync";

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
    // Client storage is a cache. Host settings still persist when available.
  }
  return null;
};

const preferencesKey = (hostId: string) => `paseo-deck:preferences:${hostId}`;
const localBoardSyncKey = "paseo-deck:board-sync-enabled";

const preferencesMap = new Map<string, DeckPreferences>();
const states = new Map<string, SettingsSyncStatus>();
const sessions = new Map<string, ReturnType<typeof createDeckSettingsSync>>();
const preferencesListeners = new Set<() => void>();
const statusListeners = new Set<() => void>();
const boardSyncListeners = new Set<() => void>();

let boardSyncEnabled: boolean | undefined;

function emit(listeners: Set<() => void>) {
  for (const listener of listeners) listener();
}

function readCachedPreferences(hostId: string): DeckPreferences {
  let cached = preferencesMap.get(hostId);
  if (!cached) {
    try {
      const raw = storage(preferencesKey(hostId));
      cached = raw
        ? restoreDeckPreferences(JSON.parse(raw))
        : defaultDeckPreferences;
    } catch {
      cached = defaultDeckPreferences;
    }
    preferencesMap.set(hostId, cached);
  }
  return cached;
}

function publishPreferences(hostId: string, values: DeckPreferences) {
  preferencesMap.set(hostId, values);
  storage(preferencesKey(hostId), JSON.stringify(values));
  emit(preferencesListeners);
}

export function readDeckSettings(hostId: string): DeckPreferences {
  return readCachedPreferences(hostId);
}

export function subscribeDeckSettings(listener: () => void): () => void {
  preferencesListeners.add(listener);
  return () => preferencesListeners.delete(listener);
}

export function useDeckSettings(hostId: string): DeckPreferences {
  return useSyncExternalStore(
    subscribeDeckSettings,
    () => readDeckSettings(hostId),
    () => readDeckSettings(hostId),
  );
}

function subscribeStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

export function useDeckSettingsStatus(hostId: string): SettingsSyncStatus {
  return useSyncExternalStore(
    subscribeStatus,
    () => states.get(hostId) ?? loadingSettings,
    () => loadingSettings,
  );
}

export function refreshDeckSettingsSync(hostId: string) {
  return sessions.get(hostId)?.refresh();
}

export function updateDeckSettings(
  hostId: string,
  patch: Partial<DeckPreferences>,
): DeckPreferences {
  const session = sessions.get(hostId);
  if (session) return session.update(patch);
  const next = restoreDeckPreferences({
    ...readCachedPreferences(hostId),
    ...patch,
  });
  publishPreferences(hostId, next);
  return next;
}

export function resetDeckSettings(hostId: string): DeckPreferences {
  const session = sessions.get(hostId);
  if (session) return session.reset();
  publishPreferences(hostId, defaultDeckPreferences);
  return defaultDeckPreferences;
}

export function readLocalBoardSyncEnabled(): boolean {
  if (boardSyncEnabled === undefined) {
    const raw = storage(localBoardSyncKey);
    boardSyncEnabled = raw !== "false";
  }
  return boardSyncEnabled;
}

export function subscribeLocalBoardSyncEnabled(
  listener: () => void,
): () => void {
  boardSyncListeners.add(listener);
  return () => boardSyncListeners.delete(listener);
}

export function useLocalBoardSyncEnabled(): boolean {
  return useSyncExternalStore(
    subscribeLocalBoardSyncEnabled,
    readLocalBoardSyncEnabled,
    () => true,
  );
}

export function writeLocalBoardSyncEnabled(enabled: boolean): void {
  const next = Boolean(enabled);
  if (readLocalBoardSyncEnabled() === next) return;
  boardSyncEnabled = next;
  storage(localBoardSyncKey, next ? "true" : "false");
  emit(boardSyncListeners);
}

export function installDeckSettingsSync(client: PluginClientContext) {
  const cleanups: (() => void)[] = [];
  return {
    connect(hostId: string) {
      if (sessions.has(hostId)) return;
      const setStatus = (state: SettingsSyncStatus) => {
        const previous = states.get(hostId);
        if (
          state === previous ||
          (state.status === "error" &&
            previous?.status === "error" &&
            state.error === previous.error)
        )
          return;
        states.set(hostId, state);
        emit(statusListeners);
      };
      if (typeof client.rpc !== "function") {
        setStatus({ status: "local" });
        return;
      }
      const session = createDeckSettingsSync({
        read: () => client.rpc(readDeckPreferencesRpc, {}),
        write: (input) => client.rpc(writeDeckPreferencesRpc, input),
        reset: (input) => client.rpc(resetDeckPreferencesRpc, input),
        current: () => readCachedPreferences(hostId),
        publish: (values) => publishPreferences(hostId, values),
        status: setStatus,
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
        }, 3_000);
      };
      let handle: ReturnType<PluginClientContext["subscribe"]> | undefined;
      if (watchDeckPreferences && typeof client.subscribe === "function") {
        try {
          handle = client.subscribe(watchDeckPreferences, {}, session.receive, {
            onClosed: startPolling,
          });
        } catch {
          // A client without plugin subscriptions can still read settings via RPC.
        }
      }
      if (handle) {
        void handle.ready.catch(startPolling);
        void session.refresh();
      } else startPolling();
      cleanups.push(() => {
        stopped = true;
        clearInterval(poll);
        handle?.();
        session.dispose();
        sessions.delete(hostId);
        states.delete(hostId);
      });
    },
    dispose() {
      for (const cleanup of cleanups) cleanup();
    },
  };
}
