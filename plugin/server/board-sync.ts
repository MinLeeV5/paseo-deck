import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  deckBoardSettings,
  readDeckBoardRpc,
  watchDeckBoard,
  type DeckBoardState,
} from "../shared/board-sync.ts";
import { mobileDeckSettings } from "../shared/mobile-deck.ts";

export function registerDeckBoard(server: PluginServerContext) {
  const settings = server.registerSettings?.(deckBoardSettings);
  const mobile = server.registerSettings?.(mobileDeckSettings);
  async function readBoard(): Promise<DeckBoardState> {
    if (!settings) return { status: "unsupported" } as const;
    const state = await settings.read();
    if (state.status !== "ready" || state.values.board) return state;
    const legacy = await mobile?.read();
    return {
      ...state,
      legacyCards: legacy?.status === "ready" ? legacy.values.cards : [],
    };
  }
  server.handle(readDeckBoardRpc, readBoard);
  if (settings && watchDeckBoard) {
    server.handle(watchDeckBoard, (_input, { push, signal }) => {
      const send = (state: DeckBoardState) => push(state).catch(() => {});
      const stop = settings.subscribe((state) => {
        if (state.status === "ready" && !state.values.board)
          return readBoard().then(send);
        return send(state);
      });
      signal.addEventListener("abort", stop, { once: true });
      if (signal.aborted) stop();
      void readBoard()
        .then(send)
        .catch((error: unknown) =>
          send({
            status: "invalid",
            error: error instanceof Error ? error.message : String(error),
          }),
        );
    });
  }
  return readBoard;
}
