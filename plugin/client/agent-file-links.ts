import { previewRelativePath } from "../shared/file-preview.ts";

export type AgentFileTarget = {
  path: string;
  lineStart?: number;
  lineEnd?: number;
};

type ParsedTarget = AgentFileTarget & { absolute: boolean };

function parseLineReference(value: string): ParsedTarget | null {
  let path = value;
  let lineStart: number | undefined;
  let lineEnd: number | undefined;
  const match = /^(.+?):(\d+)(?::\d+)?(?:-(\d+)(?::\d+)?)?$/.exec(path);
  if (match) {
    path = match[1] ?? "";
    lineStart = Number(match[2]);
    lineEnd = match[3] === undefined ? undefined : Number(match[3]);
    if (
      !Number.isSafeInteger(lineStart) ||
      lineStart <= 0 ||
      (lineEnd !== undefined &&
        (!Number.isSafeInteger(lineEnd) || lineEnd < lineStart))
    )
      return null;
  }
  if (!path) return null;
  const absolute = /^(?:[a-z]:)?[\\/]/i.test(path);
  if (!absolute && /^[a-z][\w+.-]*:/i.test(path)) return null;
  return {
    path,
    ...(lineStart === undefined ? {} : { lineStart }),
    ...(lineEnd === undefined ? {} : { lineEnd }),
    absolute,
  };
}

// File cards render the path as the raw href. Copying the link on desktop
// can turn it into a URL relative to the Deck surface instead.
export function agentFileTarget(
  href: string,
  serverId: string,
  workspaceRoot?: string,
  cwd?: string,
): AgentFileTarget | null {
  if (href !== href.trim() || /[?#]/.test(href)) return null;
  const prefix = `paseo://app/h/${encodeURIComponent(serverId)}/plugin/paseo-deck/surface/`;
  let raw = href;
  if (raw.startsWith(prefix)) {
    try {
      raw = decodeURIComponent(raw.slice(prefix.length));
    } catch {
      return null;
    }
  }
  const target = parseLineReference(raw);
  if (!target) return null;
  let path = target.path;
  // Relative file cards refer to the Agent's cwd, which can be a subfolder.
  if (cwd && workspaceRoot && !target.absolute) {
    path = `${cwd.replace(/[\\/]+$/, "")}/${path.replace(/^\.[\\/]/, "")}`;
  }
  const relative = previewRelativePath(path, workspaceRoot);
  if (!relative) return null;
  return {
    path: relative,
    ...(target.lineStart === undefined ? {} : { lineStart: target.lineStart }),
    ...(target.lineEnd === undefined ? {} : { lineEnd: target.lineEnd }),
  };
}

type LinkClick = {
  button: number;
  defaultPrevented: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target?: {
    closest(
      selector: string,
    ): { getAttribute(name: string): string | null } | null;
  };
  preventDefault(): void;
  stopPropagation(): void;
};

type LinkRegion = {
  addEventListener(
    type: "click",
    listener: (event: LinkClick) => void,
    capture: boolean,
  ): void;
  removeEventListener(
    type: "click",
    listener: (event: LinkClick) => void,
    capture: boolean,
  ): void;
};

// GenUI's nested Pressable opens the native workspace directly, bypassing
// AssistantFileLinkResolverProvider. Capture only inside the source pane.
export function onAgentFileLink(
  view: unknown,
  resolve: (href: string) => AgentFileTarget | null,
  open: (target: AgentFileTarget) => void,
) {
  const region = view as LinkRegion | null;
  if (!region?.addEventListener) return;
  const click = (event: LinkClick) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link = event.target?.closest?.("a[href]:not([download])");
    const href = link?.getAttribute("href");
    const target = href && resolve(href);
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    open(target);
  };
  region.addEventListener("click", click, true);
  return () => region.removeEventListener("click", click, true);
}
