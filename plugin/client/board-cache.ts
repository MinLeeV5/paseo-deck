import {
  boardSchema,
  restoreBoard,
  workspaceResourceKey,
  type Pane,
  type Board,
} from "../shared/model.ts";
// Apply a native panel event to the latest local revision under the layout lock.
export function paneStateEdit(pane: Pane, state: Pane["state"]) {
  const identity = workspaceResourceKey(pane, "");
  return (board: Board): Board => {
    const current = board.panes.find((p) => p.id === pane.id);
    if (
      !current ||
      current.state === state ||
      workspaceResourceKey(current, "") !== identity
    )
      return board;
    return {
      ...board,
      panes: board.panes.map((p) => (p === current ? { ...p, state } : p)),
    };
  };
}

type Scope = "local" | "shared";
export function boardCache(
  storage: (key: string, value?: string) => string | null,
) {
  const invalid = new Set<string>();
  const key = (host: string, mode: Scope) =>
    "paseo-deck:v3:" + mode + ":" + host;
  const save = (host: string, mode: Scope, board: Board) => {
    const id = key(host, mode);
    if (invalid.has(id)) throw new Error("布局损坏，已暂停写入");
    storage(id, JSON.stringify(boardSchema.parse(board)));
  };
  const read = (host: string, mode: Scope) => {
    const id = key(host, mode);
    try {
      const stored = storage(id);
      const raw =
        stored ??
        storage(
          (mode === "local"
            ? "paseo-deck:board:"
            : "paseo-deck:shared-board:") + host,
        );
      const board = raw === null ? null : restoreBoard(JSON.parse(raw));
      if (raw !== null && !board) throw new Error();
      invalid.delete(id);
      if (board && stored === null) save(host, mode, board);
      return board;
    } catch {
      invalid.add(id);
      throw new Error("无法恢复 Deck 布局，原数据已保留。请修复后重试。");
    }
  };
  return { read, save };
}
