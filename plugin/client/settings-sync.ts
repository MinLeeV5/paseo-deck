import type { z } from "zod";
import {
  defaultDeckPreferences,
  restoreDeckPreferences,
  type DeckPreferences,
  type DeckPreferencesSnapshot,
  type DeckPreferencesState,
  type resetDeckPreferencesRpc,
  type writeDeckPreferencesRpc,
} from "../shared/settings.ts";

export type SettingsSyncStatus =
  | { status: "loading" | "ready" | "local" }
  | { status: "error"; error: string };

export const loadingSettings: SettingsSyncStatus = { status: "loading" };
const ready: SettingsSyncStatus = { status: "ready" };
const local: SettingsSyncStatus = { status: "local" };

function samePreferences(a: DeckPreferences, b: DeckPreferences): boolean {
  const keys = Object.keys(defaultDeckPreferences) as (keyof DeckPreferences)[];
  return keys.every((key) => a[key] === b[key]);
}

export function createDeckSettingsSync({
  read,
  write,
  reset,
  current,
  publish,
  status,
}: {
  read(): Promise<DeckPreferencesState>;
  write(input: {
    revision: string;
    values: DeckPreferences;
  }): Promise<z.output<typeof writeDeckPreferencesRpc.output>>;
  reset?(input: {
    revision: string;
  }): Promise<z.output<typeof resetDeckPreferencesRpc.output>>;
  current(): DeckPreferences;
  publish(values: DeckPreferences, mode: "local" | "shared"): void;
  status(state: SettingsSyncStatus): void;
}) {
  let pendingPatch: Partial<DeckPreferences> = {};
  let pendingReset = false;
  let latest: DeckPreferencesSnapshot | undefined;
  let working = false;
  let closed = false;
  let unsupported = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const hasPending = () => pendingReset || Object.keys(pendingPatch).length > 0;
  const applyPending = (base: DeckPreferences): DeckPreferences =>
    restoreDeckPreferences({
      ...(pendingReset ? defaultDeckPreferences : base),
      ...pendingPatch,
    });
  const fail = (error: unknown) => {
    if (closed || unsupported) return;
    status({
      status: "error",
      error: error instanceof Error ? error.message : String(error),
    });
  };
  const schedule = (delay = 70) => {
    if (closed || unsupported || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, delay);
  };

  function receive(state: DeckPreferencesState) {
    if (closed) return;
    if (state.status === "unsupported") {
      unsupported = true;
      if (hasPending()) publish(current(), "local");
      pendingPatch = {};
      pendingReset = false;
      status(local);
      return;
    }
    if (state.status === "invalid") {
      fail(state.error);
      return;
    }
    const changed =
      !latest ||
      state.revision !== latest.revision ||
      !samePreferences(state.values, current());
    latest = state;
    if (working) return;
    if (hasPending()) {
      schedule(0);
      return;
    }
    if (changed) publish(restoreDeckPreferences(state.values), "shared");
    status(ready);
  }

  async function flush() {
    if (closed || unsupported || working) return;
    working = true;
    let saved = false;
    try {
      if (!latest) receive(await read());
      for (
        let attempt = 0;
        !closed && !unsupported && latest && attempt < 3;
        attempt++
      ) {
        if (!hasPending()) {
          saved = true;
          status(ready);
          break;
        }
        const snapshot = latest;
        const sentPatch = { ...pendingPatch };
        const sentReset = pendingReset;
        const nextValues = restoreDeckPreferences({
          ...(sentReset ? defaultDeckPreferences : snapshot.values),
          ...sentPatch,
        });
        const useResetRpc =
          sentReset && Object.keys(sentPatch).length === 0 && Boolean(reset);
        if (!useResetRpc && samePreferences(nextValues, snapshot.values)) {
          // Concurrent update already converged to the requested values.
          clearSent(sentPatch, sentReset);
          saved = true;
          publish(applyPending(snapshot.values), "shared");
          status(ready);
          break;
        }
        const result = useResetRpc
          ? await reset!({ revision: snapshot.revision })
          : await write({ revision: snapshot.revision, values: nextValues });
        if (closed) return;
        if (result.status === "conflict") {
          receive(await read());
          continue;
        }
        if (result.status === "invalid") throw new Error(result.error);
        clearSent(sentPatch, sentReset);
        saved = true;
        latest = { ...result, status: "ready" };
        publish(applyPending(latest.values), "shared");
        status(ready);
        break;
      }
      if (!saved && latest && !unsupported)
        fail("其他设备正在修改 Deck 设置，正在重试同步。");
    } catch (error) {
      fail(error);
    } finally {
      working = false;
      if (hasPending()) schedule(saved ? 0 : 1_500);
    }
  }

  function clearSent(
    sentPatch: Partial<DeckPreferences>,
    sentReset: boolean,
  ): void {
    if (sentReset) pendingReset = false;
    for (const [key, value] of Object.entries(sentPatch) as [
      keyof DeckPreferences,
      DeckPreferences[keyof DeckPreferences],
    ][]) {
      if (pendingPatch[key] === value) delete pendingPatch[key];
    }
  }

  return {
    receive,
    async refresh() {
      try {
        receive(await read());
      } catch (error) {
        if (!working) fail(error);
      }
    },
    update(patch: Partial<DeckPreferences>): DeckPreferences {
      const previous = current();
      const next = restoreDeckPreferences({ ...previous, ...patch });
      if (samePreferences(previous, next)) return previous;
      if (!unsupported) pendingPatch = { ...pendingPatch, ...patch };
      publish(next, unsupported ? "local" : "shared");
      if (!unsupported) schedule();
      return next;
    },
    reset(): DeckPreferences {
      const previous = current();
      if (!unsupported) {
        pendingReset = true;
        pendingPatch = {};
      }
      publish(defaultDeckPreferences, unsupported ? "local" : "shared");
      if (!unsupported) schedule();
      return samePreferences(previous, defaultDeckPreferences)
        ? previous
        : defaultDeckPreferences;
    },
    dispose() {
      closed = true;
      clearTimeout(timer);
    },
  };
}
