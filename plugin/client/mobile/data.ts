import {
  mobileCardKey,
  type MobileCard,
  type MobileTarget,
} from "../../shared/mobile-deck.ts";
import { previewRelativePath as mobileFilePath } from "../../shared/file-preview.ts";
import type { Pane } from "../../shared/model";
import { pickerAgentActivity } from "../agent-picker.ts";
import type { Directory } from "../directory";
import type { PaseoAgent, PaseoWorkspace } from "../paseo-types";

export function workspaceIdentity(workspace: PaseoWorkspace) {
  return {
    workspaceId: workspace.id,
    workspaceName: workspace.title?.trim() || workspace.name.trim(),
    projectId: workspace.projectId,
    projectName: workspace.projectCustomName || workspace.projectDisplayName,
  };
}

export function projectIdentity(
  source: Pick<MobileCard, "projectId" | "projectName">,
  directory: Directory | undefined,
  workspace?: PaseoWorkspace,
) {
  const project = directory?.projects.find(
    ({ projectId }) => projectId === source.projectId,
  );
  return {
    projectName:
      project?.projectCustomName ||
      project?.projectDisplayName ||
      source.projectName,
    revision:
      project?.projectCustomIconRevision ??
      project?.projectIconRevision ??
      workspace?.projectCustomIconRevision,
  };
}

// Keep the provider badge and its activity tied to one actual Agent.
export function workspaceTabAgents(
  agents: readonly PaseoAgent[],
  activeAgentId?: string,
) {
  const byWorkspace = new Map<string, PaseoAgent>();
  for (const agent of agents) {
    if (
      !agent.workspaceId ||
      agent.archivedAt ||
      agent.internal ||
      agent.background
    )
      continue;
    const current = byWorkspace.get(agent.workspaceId);
    if (
      !current ||
      agent.id === activeAgentId ||
      (current.id !== activeAgentId && agent.updatedAt > current.updatedAt)
    ) {
      byWorkspace.set(agent.workspaceId, agent);
    }
  }
  return byWorkspace;
}

export function workspaceTabIdentity(
  workspace: PaseoWorkspace,
  directory: Directory | undefined,
  agent?: PaseoAgent,
) {
  const base = workspaceIdentity(workspace);
  return {
    ...base,
    ...projectIdentity(base, directory, workspace),
    ...(agent && agent.workspaceId === workspace.id
      ? {
          target: { kind: "agent" as const, agentId: agent.id },
          detail: agent.provider,
          activity: pickerAgentActivity(agent),
        }
      : {}),
  };
}

export function cardForWorkspace(
  workspace: PaseoWorkspace,
  target: MobileTarget,
  title: string,
): MobileCard {
  return {
    ...workspaceIdentity(workspace),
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

export { mobileFilePath };

// Keep line ranges from desktop tabs distinct without changing the legacy
// mobile settings schema or the path used for file RPCs.
type FileTarget = Extract<Pane["target"], { kind: "file" }>;
export function localCardKey(card: MobileCard) {
  const key = mobileCardKey(card);
  if (card.target.kind !== "file") return key;
  const { lineStart, lineEnd }: FileTarget = card.target;
  return lineStart === undefined && lineEnd === undefined
    ? key
    : JSON.stringify([key, lineStart, lineEnd]);
}

export function cardForPane(
  pane: Pane,
  directory: Directory | undefined,
): MobileCard | null {
  const workspace = directory?.workspaces.find(
    ({ id }) => id === pane.workspaceId,
  );
  let target: MobileTarget;
  switch (pane.target.kind) {
    case "agent":
    case "terminal":
      target = pane.target;
      break;
    case "file": {
      const path = mobileFilePath(
        pane.target.path,
        workspace?.workspaceDirectory,
      );
      if (!path) return null;
      target = { ...pane.target, path };
      break;
    }
    case "web_link":
      target = { kind: "browser", url: pane.target.url };
      break;
    case "browser":
      if (!pane.sharedUrl) return null;
      target = { kind: "browser", url: pane.sharedUrl };
      break;
    default:
      return null;
  }
  const identity = workspace
    ? workspaceIdentity(workspace)
    : paneIdentity(pane, directory);
  return { ...identity, title: pane.title || pane.workspaceName, target };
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
  const target = card.target;
  let title = card.title;
  let detail = "";
  let activity: ReturnType<typeof pickerAgentActivity> | undefined;
  if (target.kind === "agent") {
    const agent = directory?.agents.find(({ id }) => id === target.agentId);
    title = agent?.title?.trim() || title;
    detail = agent?.provider ?? "";
    if (agent) activity = pickerAgentActivity(agent);
  } else if (target.kind === "terminal") {
    const terminal = directory?.terminals.find(
      ({ id }) => id === target.terminalId,
    );
    title = terminal?.title || terminal?.name || title;
  } else if (target.kind === "file") {
    const { lineStart, lineEnd }: FileTarget = target;
    const range =
      lineStart === undefined
        ? ""
        : ":" + lineStart + (lineEnd === undefined ? "" : "–" + lineEnd);
    detail = (target.preview ? "预览 · " : "") + target.path + range;
  } else {
    detail = target.url;
  }
  return {
    ...source,
    ...projectIdentity(source, directory, workspace),
    title,
    detail,
    activity,
    status: activity?.badge ?? "",
  };
}

export type CardDetails = ReturnType<typeof cardDetails>;

export function paneIdentity(pane: Pane, directory: Directory | undefined) {
  const workspace = directory?.workspaces.find(
    ({ id }) => id === pane.workspaceId,
  );
  if (workspace) {
    const source = workspaceIdentity(workspace);
    return {
      ...source,
      ...projectIdentity(source, directory, workspace),
      target: pane.target,
    };
  }
  const [projectName, ...workspaceName] = pane.workspaceName.split(" / ");
  return {
    target: pane.target,
    workspaceId: pane.workspaceId,
    projectId: "",
    projectName: workspaceName.length ? projectName : "",
    workspaceName:
      workspaceName.join(" / ") || pane.workspaceName || pane.workspaceId,
  };
}
