import {
  initialDeckBoard,
  hasDesktopLayout,
  seedDesktopLayout,
  shareBoard,
  type DeckBoardSnapshot,
  type DeckBoardState,
  type writeDeckBoardRpc,
} from "../shared/board-sync.ts";
import { adaptBoardLayout } from "../shared/layout.ts";
import {
  reconcileBoardLayout,
  type Board,
  type Pane,
} from "../shared/model.ts";
import type { z } from "zod";

export type WriteResult = "saved" | "stale" | "rejected" | "disposed";
export type BoardEdit = (board: Board) => Board;
export type BoardSyncStatus =
  | { status: "loading" | "ready" | "local" }
  | { status: "error"; error: string };

export const loadingBoard: BoardSyncStatus = { status: "loading" };
const ready: BoardSyncStatus = { status: "ready" };
const local: BoardSyncStatus = { status: "local" };

function ownDeviceTabs(board: Board, deviceId: string): Board {
  let changed = false;
  const panes = board.panes.map((pane) => {
    const owner =
      pane.target.kind === "browser" || pane.target.kind === "draft"
        ? (pane.deviceId ?? deviceId)
        : undefined;
    if (owner === pane.deviceId) return pane;
    changed = true;
    return { ...pane, deviceId: owner };
  });
  return changed ? { ...board, panes } : board;
}

function localizeBoard(
  board: Board,
  current: Board,
  hostId: string,
  deviceId: string,
): Board {
  const byId = new Map(current.panes.map((pane) => [pane.id, pane]));
  const panes = board.panes.map((pane): Pane => {
    const previous = byId.get(pane.id);
    if (!previous || previous.workspaceId !== pane.workspaceId)
      return { ...pane, serverId: hostId };
    const privateView =
      !!(pane.followedBy || pane.privateTarget) &&
      pane.deviceId === deviceId &&
      previous.deviceId === deviceId &&
      ((pane.target.kind === "draft" && pane.target.draftId === pane.id) ||
        (pane.target.kind === "browser" &&
          pane.target.browserId === pane.id)) &&
      previous.target.kind === pane.target.kind;
    const sameTarget =
      privateView ||
      JSON.stringify(previous.target) === JSON.stringify(pane.target) ||
      (pane.target.kind === "draft" &&
        previous.target.kind === "draft" &&
        pane.target.draftId === previous.target.draftId &&
        pane.deviceId === deviceId &&
        (!previous.deviceId || pane.deviceId === previous.deviceId));
    const next = {
      ...pane,
      serverId: hostId,
      title:
        privateView || (sameTarget && pane.deviceId === deviceId)
          ? previous.title
          : pane.title,
      target: sameTarget ? previous.target : pane.target,
      state: sameTarget ? (previous.state ?? pane.state) : pane.state,
    };
    return sameTarget &&
      next.serverId === previous.serverId &&
      next.state === previous.state &&
      next.title === previous.title &&
      next.workspaceName === previous.workspaceName &&
      next.deviceId === previous.deviceId &&
      next.sharedUrl === previous.sharedUrl &&
      next.presentation === previous.presentation &&
      next.followedBy === previous.followedBy &&
      next.privateTarget === previous.privateTarget &&
      next.openerTabId === previous.openerTabId
      ? previous
      : next;
  });
  const groups = board.groups.map((group) => {
    const binding = group.binding;
    if (!binding || binding.deviceId !== deviceId) return group;
    const old = current.groups.find(
      (g) => g.binding?.id === binding.id,
    )?.binding;
    if (!old) return group;
    const entries = binding.entries.map((e) => {
      if (e.reason !== "device" || e.target) return e;
      const local = old.entries.find(
        (item) =>
          item.id === e.id &&
          item.sourceIds.some((id) => e.sourceIds.includes(id)),
      );
      if (local?.target?.kind !== "draft" && local?.target?.kind !== "browser")
        return e;
      return { ...e, target: local.target, reason: undefined };
    });
    return { ...group, binding: { ...binding, entries } };
  });
  return { ...board, panes, groups };
}

export function createDeckBoardSync({
  hostId,
  deviceId,
  legacyBoard,
  independent,
  read,
  write,
  current,
  publish,
  status,
  reportEditError,
  shouldAutoEqualize = () => true,
}: {
  hostId: string;
  deviceId: string;
  legacyBoard: Board | null;
  independent?(): Board;
  read(): Promise<DeckBoardState>;
  write(input: {
    revision: string;
    values: { sequence: number; board: Board; desktopLayout: boolean };
  }): Promise<z.output<typeof writeDeckBoardRpc.output>>;
  current(): Board;
  publish(board: Board, mode: "local" | "shared"): void;
  status(state: BoardSyncStatus): void;
  reportEditError(error: unknown): void;
  shouldAutoEqualize?(): boolean;
}) {
  const queued: BoardEdit[] = [];
  const receipts = new Map<BoardEdit, (result: WriteResult) => void>();
  function settle(edit: BoardEdit, result: WriteResult) {
    receipts.get(edit)?.(result);
    receipts.delete(edit);
  }
  let latest: DeckBoardSnapshot | undefined;
  let visibleRevision: string | undefined;
  function publishSnapshot(snapshot: DeckBoardSnapshot) {
    if (snapshot.revision === visibleRevision) return;
    publish(
      localizeBoard(base(snapshot), current(), hostId, deviceId),
      "shared",
    );
    visibleRevision = snapshot.revision;
  }
  let working = false;
  let closed = false;
  let unsupported = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const apply = (board: Board, edit: BoardEdit) =>
    ownDeviceTabs(
      adaptBoardLayout(board, edit(board), {
        autoEqualize: shouldAutoEqualize(),
      }),
      deviceId,
    );
  const desktop =
    legacyBoard && (legacyBoard.panes.length || hasDesktopLayout(legacyBoard))
      ? reconcileBoardLayout(legacyBoard)
      : null;
  const shouldSeedDesktop = (snapshot: DeckBoardSnapshot) =>
    desktop !== null &&
    !snapshot.values.desktopLayout &&
    !snapshot.values.board?.groups.some((g) => g.binding);
  const base = (snapshot: DeckBoardSnapshot) => {
    const shared = snapshot.values.board;
    const seed = shouldSeedDesktop(snapshot) ? desktop : null;
    if (shared)
      return seed
        ? seedDesktopLayout(
            seed,
            localizeBoard(shared, current(), hostId, deviceId),
          )
        : shared;
    return initialDeckBoard(seed, snapshot.legacyCards ?? [], hostId);
  };
  const needsMigration = (snapshot: DeckBoardSnapshot) =>
    shouldSeedDesktop(snapshot) ||
    (!snapshot.values.board && Boolean(snapshot.legacyCards?.length));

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

  function receive(state: DeckBoardState) {
    if (closed || unsupported) return;
    if (state.status !== "ready") {
      const fallback = independent?.() ?? current();
      let board = fallback;
      for (const edit of queued.splice(0)) {
        if (receipts.has(edit)) {
          settle(edit, "rejected");
          continue;
        }
        try {
          board = apply(board, edit);
        } catch (error) {
          reportEditError(error);
        }
      }
      publish(board, "local");
      unsupported = true;
      status(local);
      if (state.status === "invalid")
        reportEditError(
          new Error(
            "共享布局不兼容，已切换至独立布局。请升级 Paseo Deck。" +
              state.error,
          ),
        );
      return;
    }
    if (latest && state.values.sequence < latest.values.sequence) return;
    latest = state;
    if (working) return;
    if (queued.length || needsMigration(state)) {
      schedule(0);
      return;
    }
    publishSnapshot(state);
    status(ready);
  }

  async function flush() {
    if (closed || unsupported || working) return;
    working = true;
    const count = queued.length;
    let saved = false;
    try {
      // Keep pending operations while offline, then reapply them if the host
      // revision changed before this client could save.
      if (!latest) receive(await read());
      for (
        let attempt = 0;
        !closed && !unsupported && latest && attempt < 3;
        attempt++
      ) {
        const snapshot = latest;
        const original = base(snapshot);
        let next = localizeBoard(original, current(), hostId, deviceId);
        const before = next;
        const rejected: unknown[] = [];
        const outcomes = new Map<BoardEdit, WriteResult>();
        for (const edit of queued.slice(0, count)) {
          try {
            const prior = next;
            next = apply(next, edit);
            outcomes.set(edit, prior === next ? "stale" : "saved");
          } catch (error) {
            outcomes.set(edit, "rejected");
            rejected.push(error);
          }
        }
        if (next !== before || needsMigration(snapshot)) {
          const board = JSON.parse(
            JSON.stringify(shareBoard(ownDeviceTabs(next, deviceId))),
          ) as Board;
          const result = await write({
            revision: snapshot.revision,
            values: {
              sequence: snapshot.values.sequence + 1,
              board,
              desktopLayout:
                snapshot.values.desktopLayout ||
                shouldSeedDesktop(snapshot) ||
                hasDesktopLayout(board),
            },
          });
          if (closed) return;
          if (result.status === "conflict") {
            receive(await read());
            continue;
          }
          if (result.status === "invalid") {
            receive(result);
            return;
          }
          receive({ ...result, status: "ready" });
        }
        saved = true;
        for (const edit of queued.splice(0, count))
          settle(edit, outcomes.get(edit) ?? "rejected");
        const localNow = current();
        const merged = {
          ...localNow,
          groups: [
            ...localNow.groups,
            ...next.groups.filter(
              (g) =>
                g.binding &&
                !localNow.groups.some(
                  (old) => old.binding?.id === g.binding?.id,
                ),
            ),
          ],
          panes: [
            ...localNow.panes,
            ...next.panes.filter(
              (p) => !localNow.panes.some((now) => now.id === p.id),
            ),
          ],
        };
        let visible = localizeBoard(base(latest), merged, hostId, deviceId);
        for (const edit of queued.slice()) {
          if (receipts.has(edit)) continue;
          try {
            visible = apply(visible, edit);
          } catch (error) {
            queued.splice(queued.indexOf(edit), 1);
            rejected.push(error);
          }
        }
        publish(visible, "shared");
        visibleRevision = latest.revision;
        status(ready);
        for (const error of rejected) reportEditError(error);
        break;
      }
      if (!saved && latest) fail("其他设备正在修改 Deck，正在重试同步。");
    } catch (error) {
      fail(error);
    } finally {
      // Never resubmit a rejected confirmation after reconnect. Only ordinary
      // edits survive a transport failure, in their original order.
      if (!saved)
        for (const update of queued.slice(0, count)) {
          if (receipts.has(update)) {
            queued.splice(queued.indexOf(update), 1);
            settle(update, "rejected");
          }
        }
      working = false;
      if (queued.length || (latest && needsMigration(latest)))
        schedule(saved ? 0 : 1_500);
      else if (!saved && latest && !closed && !unsupported) {
        // A subscription may have advanced while an unacknowledged write was in flight.
        try {
          publishSnapshot(latest);
        } catch (error) {
          fail(error);
        }
      }
    }
  }

  return {
    receive,
    get local() {
      return unsupported;
    },
    async refresh() {
      try {
        receive(await read());
      } catch (error) {
        if (!working) fail(error);
      }
    },
    confirm(update: BoardEdit): Promise<WriteResult> {
      if (closed || unsupported) return Promise.resolve("disposed");
      return new Promise((resolve) => {
        const edit: BoardEdit = (board) => update(board);
        receipts.set(edit, resolve);
        queued.push(edit);
        schedule(0);
      });
    },
    edit(update: BoardEdit) {
      const previous = current();
      const next = apply(previous, update);
      if (next === previous) return previous;
      if (!unsupported) queued.push(update);
      publish(next, unsupported ? "local" : "shared");
      schedule();
      return next;
    },
    dispose() {
      closed = true;
      for (const edit of queued.splice(0)) settle(edit, "disposed");
      clearTimeout(timer);
    },
  };
}
