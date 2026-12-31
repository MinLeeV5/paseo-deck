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
  restoreBoard,
  emptyBoard,
  type Board,
  type Pane,
} from "./model.ts";

// Panel state belongs to the device that opened it. In particular, a draft's
// provider setup is local even though its tab and split are visible elsewhere.
export function shareBoard(input: Board): Board {
  const board = boardSchema.parse(input);
  const safeTarget = (target: Pane["target"]) =>
    target.kind === "draft"
      ? { kind: "draft" as const, draftId: target.draftId }
      : target;
  return {
    ...board,
    groups: board.groups.map((g) =>
      g.binding
        ? {
            ...g,
            binding: {
              ...g.binding,
              entries: g.binding.entries.map(({ target, ...e }) => {
                if (target?.kind === "browser" || target?.kind === "draft")
                  return { ...e, reason: "device" as const };
                return target ? { ...e, target: safeTarget(target) } : e;
              }),
            },
          }
        : g,
    ),
    panes: board.panes.map(({ state: _state, sharedUrl, ...pane }): Pane => {
      const t = safeTarget(pane.target);
      const redact = pane.followedBy || pane.privateTarget;
      if (t.kind === "draft")
        return {
          ...pane,
          title: "本机草稿",
          target: redact ? { kind: "draft", draftId: pane.id } : t,
        };
      if (t.kind === "browser")
        return {
          ...pane,
          title: "本机浏览器",
          ...(!redact && sharedUrl ? { sharedUrl } : {}),
          target: redact ? { kind: "browser", browserId: pane.id } : t,
        };
      return { ...pane, target: t };
    }),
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
  version: 2,
  schema: valuesSchema,
} satisfies SettingsDefinition;

const writeSchema = z.strictObject({
  sequence: z.number().int().nonnegative(),
  board: boardSchema.transform(shareBoard),
  desktopLayout: z.boolean(),
});
export function installationBoardSettings(legacy: () => Promise<MobileCard[]>) {
  let initialized = false;
  let blocked = false;
  const definition = {
    ...deckBoardSettings,
    schema: z
      .unknown()
      .transform((value, ctx): z.output<typeof valuesSchema> => {
        if (
          !blocked &&
          !initialized &&
          z.strictObject({}).safeParse(value).success
        )
          return valuesSchema.parse({});
        const result = writeSchema.safeParse(value);
        if (blocked || !result.success) {
          ctx.addIssue({
            code: "custom",
            message: "布局格式无效，请升级 Paseo Deck 后重试。",
          });
          return z.NEVER;
        }
        initialized = true;
        return result.data;
      }),
    async migrate(value: unknown, version: number) {
      if (version !== 1) throw new Error("不兼容的布局版本");
      const previous = z
        .object({
          sequence: z.number().int().nonnegative(),
          board: z.unknown(),
          desktopLayout: z.boolean(),
        })
        .parse(value);
      const board =
        previous.board === null
          ? initialDeckBoard(null, await legacy(), "legacy-host")
          : restoreBoard(previous.board);
      if (!board) throw new Error("旧布局损坏，已保留原数据");
      return { ...previous, board };
    },
  } satisfies SettingsDefinition;
  return {
    definition,
    block() {
      blocked = true;
    },
  };
}
const snapshotSchema = z.object({
  status: z.literal("ready"),
  revision: z.string(),
  values: valuesSchema,
  legacyCards: z.array(mobileCardSchema).optional(),
});
const invalid = z.object({ status: z.literal("invalid"), error: z.string() });
const stateSchema = z.union([
  z
    .object({
      status: z.literal("ready"),
      values: z.object({
        board: z.object({ version: z.union([z.literal(1), z.literal(2)]) }),
      }),
    })
    .transform(() => ({
      status: "invalid" as const,
      error: "请升级主机上的 Paseo Deck。",
    })),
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
  input: z.object({ revision: z.string(), values: writeSchema }),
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

export const watchWorkspaceArchives =
  typeof defineSubscription === "function"
    ? defineSubscription({
        name: "board.workspace-archives",
        input: z.object({ workspaceIds: z.array(z.string().min(1)) }),
        event: z.object({ workspaceId: z.string().min(1) }),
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
    board.groups.some((group) => group.binding) ||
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
  if (shared.groups.some((g) => g.binding)) return shared;
  return shared.groups.reduce((board, group, index) => {
    const groupId = desktop.groups[index]?.id ?? desktop.groups[0].id;
    return group.tabIds.reduce((next, tabId) => {
      const pane = shared.panes.find(({ id }) => id === tabId)!;
      return addPane(next, pane, { groupId, background: true });
    }, board);
  }, desktop);
}
