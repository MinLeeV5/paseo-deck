import {
  bindWorkspace,
  boundGroup,
  previewWorkspace,
  noSpace,
  type SourceItem,
  type WorkspaceJoin,
} from "../shared/workspace-binding.ts";
import {
  reconcileWorkspace,
  currentSource,
  type Stamp,
} from "../shared/workspace-reconcile.ts";
import type { Board, WorkspaceBinding } from "../shared/model.ts";
import type { WorkspaceLayoutSource } from "./workspace-layout-source.ts";
import { describeWorkspaceTab } from "./workspace-target.ts";
import {
  takeWriter,
  advanceEpoch,
  type Writer,
  type LockProvider,
} from "./workspace-writer.ts";
import type { BoardEdit, WriteResult } from "./board-sync.ts";

export type WorkspacePreview = {
  owner: symbol;
  input: WorkspaceJoin;
  preview: ReturnType<typeof previewWorkspace>;
};
type Port = {
  hostId: string;
  deviceId: string;
  scope: string;
  locks: LockProvider | null;
  read(): Board;
  watch(cb: () => void): () => void;
  edit(edit: BoardEdit): Board;
  confirm(edit: BoardEdit): Promise<WriteResult>;
  source(workspaceId: string): Promise<WorkspaceLayoutSource>;
  changed?(): void;
};
const makeId = () =>
  "ws-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
async function opaque(id: string) {
  const bytes = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(id),
  );
  return Array.from(new Uint8Array(bytes).slice(0, 16), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
class UnsupportedSource extends Error {}
export const unsupportedMessage =
  "当前设备无法实时读取工作区，可继续单独加入资源。";
export function workspaceController(port: Port) {
  const owner = Symbol();
  const { hostId, deviceId, scope, locks } = port;
  let closed = false;
  const errors = new Set<string>();
  const writers = new Map<string, Writer>();
  const active = new Map<string, { stop(): void; retry(): void }>();
  const pending = new Map<string, Promise<string>>();
  const key = (id: string) => JSON.stringify(["paseo-deck", hostId, scope, id]);
  function status(id: string, failed: boolean) {
    if (closed || errors.has(id) === failed) return;
    if (failed) errors.add(id);
    else errors.delete(id);
    port.changed?.();
  }
  async function snapshot(
    source: WorkspaceLayoutSource,
    workspaceId: string,
    name: string,
  ) {
    const raw = await source.get();
    if (raw.status === "unsupported")
      throw new UnsupportedSource(unsupportedMessage);
    if (raw.status !== "ready")
      throw new Error("工作区布局尚未就绪或设备离线，请重试。");
    if (
      raw.synthesizedEmpty &&
      boundGroup(port.read(), workspaceId)?.binding?.entries.length
    )
      throw new Error("本机工作区布局尚未就绪");
    let focusedEntry: string | null = null;
    const entries: SourceItem[] = [];
    for (const tab of raw.tabs) {
      const d = describeWorkspaceTab(tab);
      if (d.kind === "skip") continue;
      const sourceId = await opaque(
        JSON.stringify([deviceId, workspaceId, tab.id]),
      );
      const id = await opaque(JSON.stringify([sourceId, d]));
      if (tab.id === raw.focusedTabId) focusedEntry = id;
      const item = { id, sourceIds: [sourceId] };
      if (d.kind === "placeholder") {
        entries.push({ ...item, reason: d.reason });
        continue;
      }
      const target = d.target;
      const title =
        tab.title || (target.kind === "file" ? target.path : target.kind);
      entries.push({
        ...item,
        pane: {
          id: makeId(),
          serverId: hostId,
          workspaceId,
          workspaceName: name,
          title,
          target,
          ...(target.kind === "draft" || target.kind === "browser"
            ? { deviceId }
            : {}),
        },
      });
    }
    return { entries, name, focusedEntry };
  }
  async function prepare(
    workspaceId: string,
    name: string,
    focus?: string,
  ): Promise<WorkspacePreview> {
    if (closed) throw new Error("已切换主机或布局。");
    const input: WorkspaceJoin = {
      workspaceId,
      name,
      focus,
      entries: [],
      deviceId,
      groupId: makeId(),
      bindingId: makeId(),
    };
    const preview = previewWorkspace(port.read(), input);
    if (preview.kind === "locate") return { input, preview, owner };
    if (preview.kind === "blocked") throw new Error(noSpace);
    if (!locks || !globalThis.crypto?.subtle)
      throw new Error(unsupportedMessage);
    Object.assign(
      input,
      await snapshot(await port.source(workspaceId), workspaceId, name),
    );
    if (closed) throw new Error("已切换主机或布局。");
    return { input, preview: previewWorkspace(port.read(), input), owner };
  }
  async function submit(
    { input, preview }: WorkspacePreview,
    moveExisting: boolean,
    automatic: boolean,
  ) {
    const { workspaceId, name, bindingId } = input;
    const existing = () => boundGroup(port.read(), workspaceId);
    const known = existing();
    if (known) return known.id;
    if (closed || preview.kind !== "preview")
      throw new Error("工作区已变化，请重新确认。");
    // Do not queue a join behind a long-lived follower. Observe its commit instead.
    let writer = await takeWriter(locks, key(workspaceId));
    if (!writer) {
      for (let i = 0; i < 80 && !closed; i++) {
        const group = existing();
        if (group) return group.id;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error("另一个窗口正在加入该工作区，请重试。");
    }
    try {
      const group = existing();
      if (group) return group.id;
      const fresh = await snapshot(
        await port.source(workspaceId),
        workspaceId,
        name,
      );
      if (closed) throw new Error("已切换主机或布局。");
      const intent = {
        ...input,
        ...fresh,
        moveExisting,
        signature: automatic ? undefined : preview.signature,
      };
      const edit = (board: Board) =>
        !closed && writer.held() ? bindWorkspace(board, intent) : board;
      edit(port.read());
      writers.set(bindingId, writer);
      const result = await port.confirm(edit);
      const committed = existing();
      if (!closed && committed && (result === "saved" || result === "stale"))
        return committed.id;
      throw new Error("布局写入失败或已变化，请重新确认。");
    } finally {
      if (closed || existing()?.binding?.id !== bindingId) {
        writers.delete(bindingId);
        writer.release();
      }
    }
  }
  function confirm(request: WorkspacePreview, move = false, automatic = false) {
    if (closed || request.owner !== owner)
      return Promise.reject(new Error("已切换主机或布局，请重新确认。"));
    const id = request.input.workspaceId;
    const job = pending.get(id);
    if (job) return job;
    const started = submit(request, move, automatic && !move).finally(() =>
      pending.delete(id),
    );
    pending.set(id, started);
    return started;
  }
  function follow(binding: WorkspaceBinding) {
    const { id, workspaceId } = binding;
    let stopped = false,
      seq = 0,
      starting = false;
    let writer = writers.get(id);
    let stamp: Stamp = { bindingId: id, deviceId, epoch: binding.epoch };
    let claimed = !!writer;
    let source: WorkspaceLayoutSource | undefined;
    let unsubscribe: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const valid = () => !closed && !stopped && !!writer?.held();
    const retry = (delay = 2500) => {
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(refresh, delay);
    };
    async function refresh() {
      clearTimeout(timer);
      if (stopped || starting) return;
      const token = ++seq;
      try {
        if (!writer) {
          starting = true;
          const lease = await takeWriter(locks, key(workspaceId));
          starting = false;
          if (stopped) {
            lease?.release();
            return;
          }
          if (!lease) {
            if (!locks) status(id, true);
            else retry(1000);
            return;
          }
          writer = lease;
          writers.set(id, lease);
        }
        if (!source) {
          starting = true;
          const available = await port.source(workspaceId);
          if (stopped) return;
          unsubscribe = available.subscribe(() => {
            if (!stopped) retry(20);
          });
          source = available;
          starting = false;
        }
        const current = boundGroup(port.read(), workspaceId)?.binding;
        if (!current || current.id !== id) return;
        const data = await snapshot(source, workspaceId, current.name);
        if (!valid() || token !== seq) return;
        if (!claimed) {
          starting = true;
          const prior = { ...stamp, epoch: current.epoch };
          const result = await port.confirm((board) =>
            valid() ? advanceEpoch(board, prior) : board,
          );
          starting = false;
          if (!valid()) return;
          if (
            result !== "saved" ||
            !currentSource(port.read(), { ...prior, epoch: prior.epoch + 1 })
          )
            throw new Error("无法接替来源");
          stamp = { ...prior, epoch: prior.epoch + 1 };
          claimed = true;
          retry(0);
          return;
        }
        const event = stamp;
        if (!currentSource(port.read(), event)) {
          claimed = false;
          retry();
          return;
        }
        port.edit((board) =>
          valid() ? reconcileWorkspace(board, event, data) : board,
        );
        status(id, false);
      } catch (error) {
        if (!stopped && token === seq) {
          starting = false;
          if (error instanceof UnsupportedSource) {
            unsubscribe?.();
            unsubscribe = undefined;
            source = undefined;
          }
          status(id, true);
          retry();
        }
      }
    }
    active.set(id, {
      retry: () => retry(0),
      stop() {
        stopped = true;
        seq++;
        clearTimeout(timer);
        unsubscribe?.();
        writer?.release();
        writers.delete(id);
        status(id, false);
      },
    });
    void refresh();
  }
  function update() {
    if (closed) return;
    const bindings = port
      .read()
      .groups.flatMap((g) =>
        g.binding?.deviceId === deviceId ? [g.binding] : [],
      );
    for (const [id, session] of active)
      if (!bindings.some((b) => b.id === id)) {
        session.stop();
        active.delete(id);
      }
    for (const binding of bindings)
      if (!active.has(binding.id)) follow(binding);
  }
  const unwatch = port.watch(update);
  update();
  return {
    prepare,
    confirm,
    failed: (id: string) => errors.has(id),
    retry: (id: string) => active.get(id)?.retry(),
    dispose() {
      closed = true;
      unwatch();
      for (const session of active.values()) session.stop();
      for (const writer of writers.values()) writer.release();
      writers.clear();
      active.clear();
    },
  };
}
