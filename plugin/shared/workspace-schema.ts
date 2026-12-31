import { z } from "zod";
import type { Board } from "./model.ts";

const id = z.string().min(1);
export function workspaceSchema<T extends z.ZodType>(target: T) {
  const entry = z
    .object({
      id,
      sourceIds: z.array(id).min(1),
      target: target.optional(),
      paneId: id.optional(),
      beforeId: id.optional(),
      hidden: z.boolean(),
      reason: z.enum(["device", "unsupported"]).optional(),
    })
    .refine((e) => Boolean(e.target || e.reason));
  return z.object({
    id,
    workspaceId: id,
    name: z.string(),
    deviceId: id,
    epoch: z.number().int().positive(),
    entries: z.array(entry),
  });
}

export function validBindings(board: Pick<Board, "groups" | "panes">) {
  const panes = new Map(board.panes.map((p) => [p.id, p]));
  const bindings = new Set<string>(),
    workspaces = new Set<string>();
  for (const group of board.groups) {
    const b = group.binding;
    if (b) {
      if (bindings.has(b.id) || workspaces.has(b.workspaceId)) return false;
      bindings.add(b.id);
      workspaces.add(b.workspaceId);
      const entries = new Set<string>(),
        sources = new Set<string>(),
        refs = new Set<string>();
      for (const e of b.entries) {
        if (
          entries.has(e.id) ||
          (e.beforeId && !group.tabIds.includes(e.beforeId))
        )
          return false;
        entries.add(e.id);
        for (const id of e.sourceIds) {
          if (sources.has(id)) return false;
          sources.add(id);
        }
        if (e.paneId) {
          const p = panes.get(e.paneId);
          if (
            e.hidden ||
            refs.has(e.paneId) ||
            !p ||
            p.workspaceId !== b.workspaceId ||
            (e.target &&
              (e.target.kind === "draft" && p.target.kind === "draft"
                ? e.target.draftId !== p.target.draftId ||
                  (p.deviceId && p.deviceId !== b.deviceId)
                : JSON.stringify(e.target) !== JSON.stringify(p.target)))
          )
            return false;
          refs.add(e.paneId);
        }
      }
    }
    for (const tabId of group.tabIds) {
      const p = panes.get(tabId);
      if (!p || (b && p.workspaceId !== b.workspaceId)) return false;
      if (
        p.followedBy &&
        (p.followedBy !== b?.id || !b.entries.some((e) => e.paneId === p.id))
      )
        return false;
    }
  }
  return true;
}
