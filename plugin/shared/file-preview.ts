import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { isWorkspaceRelativePath } from "./mobile-deck.ts";

// Files the in-app browser can render directly, so they open in a Deck browser
// Tab instead of the text editor: web documents, images, PDF and media.
export function isPreviewablePath(path: string): boolean {
  return /\.(html?|xhtml|pdf|png|jpe?g|gif|webp|svg|avif|bmp|ico|mp4|webm|mov|m4v|mp3|wav|ogg|m4a|aac|flac)$/i.test(
    path,
  );
}

// Normalize an editor path (absolute or workspace-relative) to the path the
// host's file server expects: relative to the workspace directory.
export function previewRelativePath(
  path: string,
  workspaceDirectory?: string | null,
): string | null {
  const root = workspaceDirectory?.replace(/\\/g, "/").replace(/\/+$/, "");
  const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "");
  const relative =
    root && normalized.startsWith(`${root}/`)
      ? normalized.slice(root.length + 1)
      : normalized;
  return isWorkspaceRelativePath(relative) ? relative : null;
}

export const resolvePreviewUrlRpc = defineRpc({
  name: "file_preview.resolve_url",
  input: z.object({
    workspaceId: z.string().min(1),
    path: z.string().refine(isWorkspaceRelativePath).refine(isPreviewablePath),
    // Only an explicit request to open on a separate device needs a LAN listener.
    lan: z.boolean().optional(),
  }),
  output: z.object({ url: z.string() }),
});

// The original preview server persisted /s/<18-byte token>/<workspace>/<path>.
// Recover only this exact format. Ordinary browser links must stay untouched.
export function legacyPreviewPath(url: string, workspaceId: string) {
  const match =
    /^http:\/\/(?:\d{1,3}\.){3}\d{1,3}:\d+\/s\/[\w-]{24}\/([^/]+)\/([^?#]+)$/.exec(
      url,
    );
  if (!match) return null;
  try {
    if (decodeURIComponent(match[1]) !== workspaceId) return null;
    const path = decodeURIComponent(match[2]);
    return isWorkspaceRelativePath(path) && isPreviewablePath(path)
      ? path
      : null;
  } catch {
    return null;
  }
}
