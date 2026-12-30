import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  installationBoardSettings,
  readDeckBoardRpc,
  watchDeckBoard,
  type DeckBoardState,
} from "../shared/board-sync.ts";
import { mobileDeckSettings } from "../shared/mobile-deck.ts";

export function registerDeckBoard(server: PluginServerContext) {
  const mobile = server.registerSettings?.(mobileDeckSettings);
  const legacyRead = mobile?.read().catch(() => null);
  const store = installationBoardSettings(async () => {
    const state = await legacyRead;
    if (state?.status !== "ready") throw new Error("无法读取旧移动端布局");
    return state.values.cards;
  });
  const settings = server.registerSettings?.(store.definition);
  void settings?.read().then(
    (state) => {
      if (state.status !== "ready") store.block();
    },
    () => store.block(),
  );
  async function readBoard(): Promise<DeckBoardState> {
    if (!settings) return { status: "unsupported" } as const;
    const state = await settings.read();
    if (state.status !== "ready" || state.values.board) return state;
    const legacy = await mobile?.read();
    if (legacy?.status === "invalid") return legacy;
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
