import { previewRelativePath } from "../shared/file-preview.ts";

// File cards render the path as the raw href. Copying the link on desktop
// can turn it into a URL relative to the Deck surface instead.
export function agentHtmlPath(
  href: string,
  serverId: string,
  workspaceRoot?: string,
  cwd?: string,
): string | null {
  if (href !== href.trim() || /[?#]/.test(href)) return null;
  const prefix = `paseo://app/h/${encodeURIComponent(serverId)}/plugin/paseo-deck/surface/`;
  let path = href;
  if (path.startsWith(prefix)) {
    try {
      path = decodeURIComponent(path.slice(prefix.length));
    } catch {
      return null;
    }
  }
  if (!/\.(?:html?|xhtml)$/i.test(path)) return null;
  const absolute = /^(?:[a-z]:)?[\\/]/i.test(path);
  if (!absolute && /^[a-z][\w+.-]*:/i.test(path)) return null;
  // Relative file cards refer to the Agent's cwd, which can be a subfolder.
  if (cwd && workspaceRoot && !absolute) {
    path = `${cwd.replace(/[\\/]+$/, "")}/${path.replace(/^\.[\\/]/, "")}`;
  }
  return previewRelativePath(path, workspaceRoot);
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
export function onAgentHtmlLink(
  view: unknown,
  resolve: (href: string) => string | null,
  open: (path: string) => void,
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
    const path = href && resolve(href);
    if (!path) return;
    event.preventDefault();
    event.stopPropagation();
    open(path);
  };
  region.addEventListener("click", click, true);
  return () => region.removeEventListener("click", click, true);
}
