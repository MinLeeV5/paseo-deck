import {
  defineRpc,
  defineSubscription,
  type SettingsDefinition,
} from "@getpaseo/plugin";
import { z } from "zod";
import { deckDestinationSchema } from "./model.ts";

export const deckPreferencesSchema = z.object({
  // Retain these three legacy keys for older clients. Deck closes are view-only.
  agentTabCloseAction: z.enum(["remove", "archive"]).default("remove"),
  terminalTabCloseAction: z.enum(["remove", "kill"]).default("remove"),
  confirmRemoveRunningAgentTab: z.boolean().default(true),
  destructiveCloseConfirmation: z
    .enum(["running_only", "always", "never"])
    .default("running_only"),
  emptySplitBehavior: z.enum(["collapse", "keep"]).default("collapse"),
  autoEqualizeSplits: z.boolean().default(true),
  subagentOpenTarget: z
    .enum(["same_split", "adjacent_split"])
    .default("same_split"),
  nativeJoinBehavior: z.enum(["switch", "stay"]).default("switch"),
  nativeJoinDestination: deckDestinationSchema.default("auto"),
  autoOpenBrowserTabs: z.boolean().default(true),
  autoCorrectAgentTitles: z.boolean().default(true),
  autoTitleUnnamedWorkspaces: z.boolean().default(true),
  sidebarStatusBadges: z.enum(["all", "alerts", "hidden"]).default("all"),
});

export type DeckPreferences = z.output<typeof deckPreferencesSchema>;
export const defaultDeckPreferences: DeckPreferences =
  deckPreferencesSchema.parse({});

export const deckPreferencesSettings = {
  id: "preferences",
  scope: "host",
  version: 1,
  schema: deckPreferencesSchema,
} satisfies SettingsDefinition;

const snapshotSchema = z.object({
  status: z.literal("ready"),
  revision: z.string(),
  values: deckPreferencesSchema,
});
const invalid = z.object({ status: z.literal("invalid"), error: z.string() });
const stateSchema = z.discriminatedUnion("status", [
  snapshotSchema,
  invalid,
  z.object({ status: z.literal("unsupported") }),
]);

export type DeckPreferencesSnapshot = z.output<typeof snapshotSchema>;
export type DeckPreferencesState = z.output<typeof stateSchema>;

export const readDeckPreferencesRpc = defineRpc({
  name: "preferences.read",
  input: z.object({}),
  output: stateSchema,
});

export const writeDeckPreferencesRpc = defineRpc({
  name: "settings.preferences.write",
  input: z.object({ revision: z.string(), values: deckPreferencesSchema }),
  output: z.discriminatedUnion("status", [
    snapshotSchema.extend({ status: z.literal("saved") }),
    z.object({ status: z.literal("conflict"), error: z.string() }),
    invalid,
  ]),
});

export const resetDeckPreferencesRpc = defineRpc({
  name: "settings.preferences.reset",
  input: z.object({ revision: z.string() }),
  output: z.discriminatedUnion("status", [
    snapshotSchema.extend({ status: z.literal("saved") }),
    z.object({ status: z.literal("conflict"), error: z.string() }),
    invalid,
  ]),
});

export const watchDeckPreferences =
  typeof defineSubscription === "function"
    ? defineSubscription({
        name: "preferences.watch",
        input: z.object({}),
        event: stateSchema,
      })
    : undefined;

export function restoreDeckPreferences(value: unknown): DeckPreferences {
  const parsed = deckPreferencesSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : defaultDeckPreferences;
}

export function shouldConfirmCloseAction(
  kind: "remove_agent" | "archive_agent" | "kill_terminal",
  running: boolean,
  prefs: Pick<
    DeckPreferences,
    "confirmRemoveRunningAgentTab" | "destructiveCloseConfirmation"
  >,
): boolean {
  if (kind === "remove_agent") return false;
  if (kind === "archive_agent")
    return (
      prefs.destructiveCloseConfirmation === "always" ||
      (prefs.destructiveCloseConfirmation === "running_only" && running)
    );
  return prefs.destructiveCloseConfirmation !== "never";
}

export type SidebarStatusKey =
  | "needs_input"
  | "failed"
  | "running"
  | "attention";

export function visibleSidebarStatuses(
  mode: DeckPreferences["sidebarStatusBadges"],
): readonly SidebarStatusKey[] {
  if (mode === "hidden") return [];
  if (mode === "alerts") return ["needs_input", "failed"];
  return ["needs_input", "failed", "running", "attention"];
}
