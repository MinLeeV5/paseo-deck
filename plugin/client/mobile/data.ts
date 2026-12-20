import {
  type MobileCard,
  type MobileTarget,
  isWorkspaceRelativePath,
} from "../../shared/mobile-deck";
import type { Pane } from "../../shared/model";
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

export function mobileFilePath(
  path: string,
  workspaceDirectory?: string | null,
) {
  const root = workspaceDirectory?.replace(/\\/g, "/").replace(/\/+$/, "");
  const normalized = path.replace(/\\/g, "/");
  const relative =
    root && normalized.startsWith(`${root}/`)
      ? normalized.slice(root.length + 1)
      : normalized;
  return isWorkspaceRelativePath(relative) ? relative : null;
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
      target = { kind: "file", path };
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
  if (workspace)
    return cardForWorkspace(
      workspace,
      target,
      pane.title || pane.workspaceName,
    );
  const [projectName, ...workspaceName] = pane.workspaceName.split(" / ");
  return {
    workspaceId: pane.workspaceId,
    workspaceName:
      workspaceName.join(" / ") || pane.workspaceName || pane.workspaceId,
    projectId: "",
    projectName: workspaceName.length ? projectName : "",
    title: pane.title || pane.workspaceName,
    target,
  };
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
