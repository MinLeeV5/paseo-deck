import { currentSource, type Stamp } from "../shared/workspace-reconcile.ts";
import type { Board } from "../shared/model.ts";

export type LockProvider = {
  request(
    name: string,
    options: { ifAvailable?: boolean },
    callback: (lock: unknown) => Promise<void>,
  ): Promise<void>;
};
export type Writer = { held: () => boolean; release: () => void };
export function takeWriter(
  locks: LockProvider | null,
  name: string,
  wait = false,
): Promise<Writer | null> {
  if (!locks) return Promise.resolve(null);
  return new Promise((resolve) => {
    void locks
      .request(name, wait ? {} : { ifAvailable: true }, async (lock) => {
        if (!lock) return resolve(null);
        let active = true;
        await new Promise<void>((release) =>
          resolve({
            held: () => active,
            release: () => {
              active = false;
              release();
            },
          }),
        );
      })
      .catch(() => resolve(null));
  });
}
export function advanceEpoch(board: Board, stamp: Stamp): Board {
  const owner = currentSource(board, stamp);
  if (!owner?.binding) return board;
  const binding = { ...owner.binding, epoch: stamp.epoch + 1 };
  return {
    ...board,
    groups: board.groups.map((g) => (g === owner ? { ...g, binding } : g)),
  };
}
