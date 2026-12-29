import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  deckPreferencesSettings,
  readDeckPreferencesRpc,
  watchDeckPreferences,
  type DeckPreferencesState,
} from "../shared/settings.ts";

export function registerDeckSettings(server: PluginServerContext) {
  const settings = server.registerSettings?.(deckPreferencesSettings);
  const readPreferences = async (): Promise<DeckPreferencesState> => {
    if (!settings) return { status: "unsupported" } as const;
    return settings.read();
  };
  server.handle(readDeckPreferencesRpc, readPreferences);
  if (settings && watchDeckPreferences) {
    server.handle(watchDeckPreferences, (_input, { push, signal }) => {
      const send = (state: DeckPreferencesState) => push(state).catch(() => {});
      const stop = settings.subscribe((state) => send(state));
      signal.addEventListener("abort", stop, { once: true });
      if (signal.aborted) stop();
      void readPreferences()
        .then(send)
        .catch((error: unknown) =>
          send({
            status: "invalid",
            error: error instanceof Error ? error.message : String(error),
          }),
        );
    });
  }
  return readPreferences;
}
