import { workspaceResourceKey, type Pane } from "../shared/model.ts";
export function pendingEdits() {
  const visited = new Set<string>(),
    generations = new Map<string, string>(),
    retained = new Map<string, Pane>();
  const key = (id: string) => generations.get(id) ?? id;
  const identity = (p: Pane) =>
    JSON.stringify([p.id, workspaceResourceKey(p, "")]);
  let serial = 0;
  let approved = new Set<string>();
  function transition(
    previous: Pane[],
    next: Pane[],
    modified: (pane: Pane, key: string) => boolean | undefined,
  ) {
    const live = new Map(next.map((p) => [p.id, p]));
    for (const p of previous) {
      if (!visited.has(p.id)) continue;
      const after = live.get(p.id);
      if (after && (p === after || identity(p) === identity(after))) continue;
      const old = key(p.id);
      const editable = p.target.kind === "file" || p.target.kind === "draft";
      if (!approved.has(identity(p))) {
        const dirty = modified(p, old);
        if (
          dirty ||
          p.target.kind === "draft" ||
          (editable && dirty === undefined)
        )
          retained.set(old, p);
      }
      generations.set(p.id, p.id + "-mount-" + ++serial);
      visited.delete(p.id);
    }
  }
  return {
    key,
    transition,
    visit(p: Pane) {
      visited.add(p.id);
      return key(p.id);
    },
    active: (mount: string, id: string) =>
      key(id) === mount && !retained.has(mount),
    pending: () => Array.from(retained, ([key, pane]) => ({ key, pane })),
    release: (key: string) => retained.delete(key),
    allow<T>(panes: Pane[], action: () => T) {
      const prior = approved;
      approved = new Set(panes.map(identity));
      try {
        return action();
      } finally {
        approved = prior;
      }
    },
  };
}
