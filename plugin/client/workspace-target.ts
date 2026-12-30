import type { Target } from "../shared/model";
import type { NativeBridge } from "./native-types";
import type { RawTab } from "./workspace-layout-source";
import { workspaceFilePath } from "./workspace-file.ts";

type Description =
  | { kind: "open"; target: Target }
  | { kind: "placeholder"; reason: "device" | "unsupported" }
  | { kind: "skip" };

const unsupported = { kind: "placeholder", reason: "unsupported" } as const;
const device = { kind: "placeholder", reason: "device" } as const;
const open = (target: Target): Description => ({ kind: "open", target });
const validId = (id: unknown): id is string =>
  typeof id === "string" && !!id.trim();
const isLine = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0;
function relativePath(value: unknown) {
  if (typeof value !== "string") return;
  try {
    return workspaceFilePath(value).path;
  } catch {
    return;
  }
}
function fields(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

// Public IDs and parameter names come from the host's panel manifest. A tab
// ID may happen to contain a path or a resource ID. Never decode it.
export function describeWorkspaceTab(
  tab: Pick<RawTab, "panelId" | "params" | "registeredContext">,
): Description {
  const params = tab.params === undefined ? {} : fields(tab.params);
  if (tab.panelId === "paseo/new_tab") return { kind: "skip" };
  if (tab.panelId === "paseo/browser")
    return validId(params?.browserId)
      ? open({ kind: "browser", browserId: params.browserId })
      : device;
  if (tab.panelId === "paseo/draft")
    return validId(params?.draftId)
      ? open({ kind: "draft", draftId: params.draftId })
      : device;
  if (!params) return unsupported;
  switch (tab.panelId) {
    case "paseo/agent":
      return validId(params.agentId)
        ? open({ kind: "agent", agentId: params.agentId })
        : unsupported;
    case "paseo/terminal":
      return validId(params.terminalId)
        ? open({ kind: "terminal", terminalId: params.terminalId })
        : unsupported;
    case "paseo/subagent": {
      const { parentAgentId, subagentId } = params;
      return validId(parentAgentId) && validId(subagentId)
        ? open({ kind: "provider_subagent", parentAgentId, subagentId })
        : unsupported;
    }
    case "paseo/files":
      return open({ kind: "files" });
    case "paseo/file": {
      const path = relativePath(params.path);
      const { lineStart, lineEnd, preview } = params;
      if (
        !path ||
        (preview !== undefined && typeof preview !== "boolean") ||
        (lineStart !== undefined && !isLine(lineStart)) ||
        (lineEnd !== undefined &&
          (!isLine(lineEnd) || lineStart === undefined || lineEnd < lineStart))
      )
        return unsupported;
      return open({
        kind: "file",
        path,
        ...(preview ? { preview: true } : {}),
        ...(lineStart ? { lineStart } : {}),
        ...(lineEnd ? { lineEnd } : {}),
      });
    }
    case "paseo/diff": {
      if (params.focusPath === undefined) return open({ kind: "working_diff" });
      const focusPath = relativePath(params.focusPath);
      return focusPath
        ? open({ kind: "working_diff", focusPath })
        : unsupported;
    }
    default: {
      const [pluginId, panelId, extra] = tab.panelId.split("/");
      const context = tab.registeredContext;
      if (
        !pluginId ||
        pluginId === "paseo" ||
        !panelId ||
        extra !== undefined ||
        !context
      )
        return unsupported;
      if (context === "workspace" && Object.keys(params).length === 0)
        return open({ kind: "plugin", pluginId, panelId, context });
      if (
        context === "agent" &&
        validId(params.agentId) &&
        Object.keys(params).length === 1
      )
        return open({
          kind: "plugin",
          pluginId,
          panelId,
          context,
          agentId: params.agentId,
        });
      return unsupported;
    }
  }
}

function registeredContext(
  bridge: NativeBridge | undefined,
  hostId: string,
  publicId: string,
) {
  const [pluginId, panelId] = publicId.split("/");
  if (pluginId === "paseo") return;
  const registration = bridge
    ?.getPluginRegistry?.()
    .getSnapshot()
    .find((p) => p.serverId === hostId && p.id === pluginId)
    ?.workspacePanels.find((p) => p.id === panelId);
  if (
    !registration ||
    registration.paramsSchema ||
    registration.identity ||
    (registration.locations && !registration.locations.includes("workspace"))
  )
    return;
  return registration.context;
}

// Keep private parameters and labels out of preview, reconciliation and storage.
// Draft labels may include the pending prompt, browser labels a signed URL.
export function safeWorkspaceTab(
  tab: RawTab,
  hostId: string,
  bridge?: NativeBridge,
): RawTab {
  const { id, paneId, panelId, title } = tab;
  const base = { id, paneId, panelId };
  let registered: RawTab["registeredContext"];
  try {
    registered = registeredContext(bridge, hostId, panelId);
  } catch {
    // Other panels stay available while the plugin registry is unavailable.
  }
  const description = describeWorkspaceTab({
    panelId,
    params: tab.params,
    registeredContext: registered,
  });
  if (description.kind !== "open") return { ...base, params: null };
  const target = description.target;
  if (target.kind === "plugin") {
    return {
      ...base,
      registeredContext: target.context,
      params: target.context === "agent" ? { agentId: target.agentId } : {},
      title,
    };
  }
  if (
    target.kind === "browser" &&
    (bridge?.getIsElectron?.() === false ||
      bridge?.hasPanel?.("browser") === false)
  )
    return { ...base, params: null };
  const { kind, ...params } = target;
  return {
    ...base,
    params,
    ...(kind !== "browser" && kind !== "draft" && title ? { title } : {}),
  };
}

// Native targets are used only after the store, workspace key and main pane
// have been verified. Older hosts expose no public panel IDs for these tabs.
export function nativePanel(target: unknown) {
  const t = fields(target);
  if (!t) throw new Error("Invalid native target");
  switch (t.kind) {
    case "agent":
    case "terminal":
    case "draft":
    case "browser":
    case "file":
    case "files":
    case "new_tab":
      return { panelId: "paseo/" + t.kind, params: t };
    case "provider_subagent":
      return { panelId: "paseo/subagent", params: t };
    case "working_diff":
      return { panelId: "paseo/diff", params: t };
    case "plugin":
      if (
        validId(t.pluginId) &&
        t.pluginId !== "paseo" &&
        validId(t.panelId) &&
        t.identityKey === undefined &&
        (t.params === undefined ||
          Object.keys(fields(t.params) ?? { invalid: true }).length === 0)
      )
        return {
          panelId: t.pluginId + "/" + t.panelId,
          params: t.context === "agent" ? { agentId: t.agentId } : {},
        };
  }
  return { panelId: "paseo/unsupported", params: null };
}

export function supplementWorkspaceTab(
  tab: RawTab,
  native: RawTab | undefined,
): RawTab {
  if (
    !native ||
    tab.paneId !== native.paneId ||
    tab.id !== native.id ||
    tab.panelId !== native.panelId
  )
    return tab;
  const backup = fields(native.params);
  const params = fields(tab.params);
  if (!backup) return tab;
  if (tab.panelId === "paseo/draft" && !validId(params?.draftId))
    return { ...tab, params: { draftId: backup.draftId } };
  if (tab.panelId === "paseo/browser" && !validId(params?.browserId))
    return { ...tab, params: { browserId: backup.browserId } };
  if (tab.panelId === "paseo/diff" && params?.focusPath === undefined)
    return { ...tab, params: { focusPath: backup.focusPath } };
  if (
    tab.panelId === "paseo/file" &&
    params &&
    params.path === backup.path &&
    backup.preview === true &&
    params.preview === undefined
  )
    return {
      ...tab,
      params: {
        path: params.path,
        lineStart: params.lineStart,
        lineEnd: params.lineEnd,
        preview: true,
      },
    };
  return tab;
}
