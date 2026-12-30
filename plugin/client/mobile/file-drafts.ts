import { localCardKey } from "./data.ts";
import {
  type MobileCard,
  type MobileFileContents,
} from "../../shared/mobile-deck.ts";

export type FileDraft = { original: MobileFileContents; text: string };
export type FileDrafts = Record<string, { card: MobileCard; draft: FileDraft }>;
export function updateDraft(
  previous: FileDrafts,
  card: MobileCard,
  update: (draft?: FileDraft) => FileDraft | undefined,
) {
  const key = localCardKey(card);
  const draft = update(previous[key]?.draft);
  if (draft) return { ...previous, [key]: { card, draft } };
  const next = { ...previous };
  delete next[key];
  return next;
}

// A removed or retargeted pane may no longer have a directory entry. Retain
// the original location locally even after the drawer has been dismissed.
export function pendingDrafts(local: FileDrafts, cards: readonly MobileCard[]) {
  const visible = new Set(cards.map(localCardKey));
  return Object.entries(local).flatMap(([key, { card }]) =>
    visible.has(key) ? [] : [card],
  );
}

type FileLocation = { workspaceId: string; path: string };
type WriteResult =
  | { status: "conflict" }
  | ({ status: "written" } & Omit<MobileFileContents, "text">);
export async function writeDraft(
  location: FileLocation,
  draft: FileDraft,
  write: (input: FileLocation & MobileFileContents) => Promise<WriteResult>,
) {
  const { modifiedAt, revision } = draft.original;
  const result = await write({
    ...location,
    text: draft.text,
    modifiedAt,
    revision,
  });
  if (result.status === "conflict") return null;
  return {
    text: draft.text,
    modifiedAt: result.modifiedAt,
    revision: result.revision,
  };
}
export function afterSave(
  current: FileDraft | undefined,
  draft: FileDraft,
  saved: MobileFileContents,
) {
  if (!current || current === draft) return undefined;
  if (current.original !== draft.original) return current;
  return current.text === saved.text
    ? undefined
    : { ...current, original: saved };
}

export function discardConfirmed(
  current: FileDrafts,
  confirmed: FileDrafts,
  cards: MobileCard[],
) {
  const remaining = { ...current };
  for (const card of cards) {
    const key = localCardKey(card);
    if (current[key]?.draft === confirmed[key]?.draft) delete remaining[key];
  }
  return remaining;
}
