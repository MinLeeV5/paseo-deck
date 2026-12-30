import { workspaceDeckGroups } from "./deck-entry.ts";
import type { Board } from "../shared/model.ts";
export type JoinRequest = { workspaceId: string; name: string; focus?: string };
const requests = new Map<string, JoinRequest & { hostId: string }>();
export function storeJoin(hostId: string, workspaceId: string, name: string) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
  for (const [key, r] of requests)
    if (r.hostId === hostId) requests.delete(key);
  requests.set(id, { hostId, workspaceId, name });
  return id;
}
export function takeJoin(hostId: string, id: string) {
  const request = requests.get(id);
  if (request?.hostId === hostId) {
    requests.delete(id);
    return request;
  }
}
export function clearJoins() {
  requests.clear();
}
export function workspaceMembership(
  board: Board,
  hostId: string,
  workspaceId: string,
) {
  const index = board.groups.findIndex(
    (g) => g.binding?.workspaceId === workspaceId,
  );
  const bound = index >= 0 ? index + 1 : undefined;
  return {
    groups: workspaceDeckGroups(board, hostId, workspaceId).filter(
      (n) => n !== bound,
    ),
    bound,
  };
}
