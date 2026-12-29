import {
  defineRpc,
  defineSubscription,
  type SettingsDefinition,
} from "@getpaseo/plugin";
import { z } from "zod";
import { mobileCardSchema, type MobileCard } from "./mobile-deck.ts";
import {
  addPane,
  boardSchema,
  emptyBoard,
  type Board,
  type Pane,
} from "./model.ts";

// Panel state belongs to the device that opened it. In particular, a draft's
// provider setup is local even though its tab and split are visible elsewhere.
export function shareBoard(board: Board): Board {
  return {
    ...board,
    panes: board.panes.map(({ state: _state, ...pane }) =>
      pane.target.kind === "draft"
        ? { ...pane, target: { kind: "draft", draftId: pane.target.draftId } }
        : pane,
    ),
  };
}

const valuesSchema = z.object({
  sequence: z.number().int().nonnegative().default(0),
  board: boardSchema.transform(shareBoard).nullable().default(null),
  desktopLayout: z.boolean().default(false),
});

export const deckBoardSettings = {
  id: "board",
  scope: "host",
  version: 1,
  schema: valuesSchema,
} satisfies SettingsDefinition;

const snapshotSchema = z.object({
  status: z.literal("ready"),
  revision: z.string(),
  values: valuesSchema,
  legacyCards: z.array(mobileCardSchema).optional(),
});
const invalid = z.object({ status: z.literal("invalid"), error: z.string() });
const stateSchema = z.discriminatedUnion("status", [
  snapshotSchema,
  invalid,
  z.object({ status: z.literal("unsupported") }),
]);

export type DeckBoardSnapshot = z.output<typeof snapshotSchema>;
export type DeckBoardState = z.output<typeof stateSchema>;

export const readDeckBoardRpc = defineRpc({
  name: "board.read",
  input: z.object({}),
  output: stateSchema,
});

export const writeDeckBoardRpc = defineRpc({
  name: "settings.board.write",
  input: z.object({ revision: z.string(), values: valuesSchema }),
  output: z.discriminatedUnion("status", [
    snapshotSchema.extend({ status: z.literal("saved") }),
    z.object({ status: z.literal("conflict"), error: z.string() }),
    invalid,
  ]),
});

export const watchDeckBoard =
  typeof defineSubscription === "function"
    ? defineSubscription({
        name: "board.watch",
        input: z.object({}),
        event: stateSchema,
      })
    : undefined;

// An independent layout stays on the device. Only register its Agent IDs
// for as long as the client is connected and auto-correction is enabled.
export const watchLocalAgentTitles =
  typeof defineSubscription === "function"
    ? defineSubscription({
        name: "board.local-agent-titles",
        input: z.object({ agentIds: z.array(z.string().min(1)) }),
        event: z.null(),
      })
    : undefined;

export function paneFromMobileCard(
  card: MobileCard,
  hostId: string,
  id: string,
): Pane {
  const { workspaceId, workspaceName, projectName, title, target } = card;
  return {
    id,
    serverId: hostId,
    workspaceId,
    workspaceName: `${projectName} / ${workspaceName}`,
    title,
    target:
      target.kind === "browser"
        ? { kind: "web_link", url: target.url }
        : target,
  };
}

export function initialDeckBoard(
  legacy: Board | null,
  cards: readonly MobileCard[],
  hostId: string,
): Board {
  return cards.reduce(
    (board, card, index) =>
      addPane(board, paneFromMobileCard(card, hostId, `mobile-card-${index}`), {
        groupId: board.groups[0].id,
        background: true,
      }),
    legacy ?? emptyBoard,
  );
}

export function hasDesktopLayout(board: Board) {
  return (
    board.groups.length > 1 ||
    !!board.splitTree ||
    board.direction !== "row" ||
    board.ratio !== 0.5 ||
    (board.layout !== undefined && board.layout !== "auto")
  );
}

export function seedDesktopLayout(desktop: Board, shared: Board): Board {
  // A phone can migrate its cards before the first desktop comes online.
  // Keep those cards while adopting the desktop's saved split tree and sizes.
  return shared.groups.reduce((board, group, index) => {
    const groupId = desktop.groups[index]?.id ?? desktop.groups[0].id;
    return group.tabIds.reduce((next, tabId) => {
      const pane = shared.panes.find(({ id }) => id === tabId)!;
      return addPane(next, pane, { groupId, background: true });
    }, board);
  }, desktop);
}
