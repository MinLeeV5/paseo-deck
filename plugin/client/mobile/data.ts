import { useRpc } from "@getpaseo/plugin/client";
import { useCallback } from "react";
import {
  type MobileCard,
  type MobileTarget,
  readMobileDeckRpc,
  writeMobileDeckRpc,
} from "../../shared/mobile-deck";
import { pickerAgentActivity } from "../agent-picker";
import type { Directory } from "../directory";
import type { PaseoWorkspace } from "../paseo-types";

export function cardForWorkspace(
  workspace: PaseoWorkspace,
  target: MobileTarget,
  title: string,
): MobileCard {
  return {
    workspaceId: workspace.id,
    workspaceName: workspace.title || workspace.name,
    projectId: workspace.projectId,
    projectName: workspace.projectCustomName || workspace.projectDisplayName,
    title,
    target,
  };
}

export function activeWorkspaces(directory: Directory | undefined) {
  return (directory?.workspaces ?? []).filter(
    (workspace) =>
      !workspace.internal && !workspace.background && !workspace.archivingAt,
  );
}

export function cardDetails(
  card: MobileCard,
  directory: Directory | undefined,
) {
  const workspace = directory?.workspaces.find(
    ({ id }) => id === card.workspaceId,
  );
  const source = workspace
    ? cardForWorkspace(workspace, card.target, card.title)
    : card;
  const project = directory?.projects.find(
    ({ projectId }) => projectId === source.projectId,
  );
  const projectName =
    project?.projectCustomName ||
    project?.projectDisplayName ||
    source.projectName;
  const revision =
    project?.projectCustomIconRevision ??
    project?.projectIconRevision ??
    workspace?.projectCustomIconRevision;
  const target = card.target;
  let title = card.title;
  let detail = "";
  let status = "";
  if (target.kind === "agent") {
    const agent = directory?.agents.find(({ id }) => id === target.agentId);
    title = agent?.title?.trim() || title;
    detail = agent?.provider ?? "";
    if (agent) status = pickerAgentActivity(agent).badge ?? "";
  } else if (target.kind === "terminal") {
    const terminal = directory?.terminals.find(
      ({ id }) => id === target.terminalId,
    );
    title = terminal?.title || terminal?.name || title;
  } else if (target.kind === "file") {
    detail = target.path;
  } else {
    detail = target.url;
  }
  return { ...source, projectName, revision, title, detail, status };
}

// Merge each operation into the latest revision so edits on another device
// cannot silently replace this device's changes or be overwritten by them.
export function useMobileDeckMutation() {
  const read = useRpc(readMobileDeckRpc);
  const write = useRpc(writeMobileDeckRpc);
  return useCallback(
    async (update: (cards: MobileCard[]) => MobileCard[]) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const current = await read({});
        if (current.status !== "ready") throw new Error(current.error);
        const cards = update(current.values.cards);
        if (cards === current.values.cards) return;
        const result = await write({
          values: { cards },
          revision: current.revision,
        });
        if (result.status === "saved") return;
        if (result.status === "invalid") throw new Error(result.error);
      }
      throw new Error("移动 Deck 在其他设备上发生了变化，请重试。");
    },
    [read, write],
  );
}
