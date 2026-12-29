import { withHostDaemon } from "./host-daemon.ts";
import type {
  PluginHandlerContext,
  PluginServerContext,
} from "@getpaseo/plugin/server";
import {
  isWorkspaceRelativePath,
  mobileDirectoryRpc,
  mobileProjectIconRpc,
  readMobileFileRpc,
  writeMobileFileRpc,
} from "../shared/mobile-deck.ts";

const maxFileBytes = 1024 * 1024;
const supportedImages = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

export async function workspaceDirectory(
  { paseo }: PluginHandlerContext,
  workspaceId: string,
) {
  const workspace = await paseo.workspaces.ref(workspaceId).refresh();
  if (!workspace?.workspaceDirectory || workspace.archivingAt)
    throw new Error("此 Workspace 已不可用。");
  return workspace.workspaceDirectory;
}

export function registerMobileResources(server: PluginServerContext) {
  server.handle(mobileProjectIconRpc, async ({ projectId }) => {
    const { icon } = await withHostDaemon((client) =>
      client.getProjectIcon(projectId),
    );
    if (!icon) return null;
    if (icon.mimeType === "image/svg+xml") {
      return { svg: Buffer.from(icon.data, "base64").toString("utf8") };
    }
    return supportedImages.has(icon.mimeType)
      ? { uri: `data:${icon.mimeType};base64,${icon.data}` }
      : null;
  });
  server.handle(mobileDirectoryRpc, async ({ workspaceId, path }, context) => {
    const cwd = await workspaceDirectory(context, workspaceId);
    const { entries } = await withHostDaemon((client) =>
      client.listDirectory(cwd, path),
    );
    return entries
      .filter((entry) => isWorkspaceRelativePath(entry.path))
      .map((entry) => ({
        name: entry.name,
        path: entry.path,
        kind: entry.kind === "directory" ? "directory" : "file",
      }));
  });
  server.handle(readMobileFileRpc, async ({ workspaceId, path }, context) => {
    const cwd = await workspaceDirectory(context, workspaceId);
    const file = await withHostDaemon((client) =>
      client.readFile(cwd, path, undefined, maxFileBytes),
    );
    if (file.kind !== "text" || file.size > maxFileBytes)
      throw new Error("抽屉支持编辑不超过 1 MB 的 UTF-8 文本文件。");
    return {
      text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        file.bytes,
      ),
      modifiedAt: file.modifiedAt,
      revision: file.revision,
    };
  });
  server.handle(
    writeMobileFileRpc,
    async ({ workspaceId, path, text, modifiedAt, revision }, context) => {
      if (Buffer.byteLength(text, "utf8") > maxFileBytes)
        throw new Error("文件超过 1 MB。");
      const cwd = await workspaceDirectory(context, workspaceId);
      const result = await withHostDaemon((client) =>
        client.writeFile({
          cwd,
          path,
          content: text,
          expectedModifiedAt: modifiedAt,
          expectedRevision: revision,
        }),
      );
      if (result.status === "error") throw new Error(result.error);
      return result.status === "conflict"
        ? { status: "conflict" as const }
        : result;
    },
  );
}
