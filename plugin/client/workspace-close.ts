import type { Pane } from "../shared/model.ts";
export function closeIntent(
  pane: Pane,
  scope: "single" | "all" | "related" | "removeOnly",
  preferred: "archive" | "kill" | "remove",
) {
  if (pane.followedBy) return "hide";
  if (scope !== "single") return "remove";
  if (pane.target.kind === "agent" && preferred === "archive") return "archive";
  if (pane.target.kind === "terminal" && preferred === "kill") return "kill";
  return "remove";
}
