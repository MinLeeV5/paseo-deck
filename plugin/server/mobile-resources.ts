import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import type {
  PluginHandlerContext,
  PluginServerContext,
} from "@getpaseo/plugin/server";
import {
  isWorkspaceRelativePath,
  mobileDeckSettings,
  mobileDirectoryRpc,
  mobileProjectIconRpc,
  readMobileFileRpc,
  writeMobileFileRpc,
} from "../shared/mobile-deck";

const maxFileBytes = 1024 * 1024;
const supportedImages = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

// The optional raw driver comes from the daemon worker at runtime.
// Keep the local contract small so clean installs can build without npm.
interface DaemonClient {
  connect(): Promise<void>;
  close(): Promise<void>;
  getProjectIcon(projectId: string): Promise<{
    icon: { mimeType: string; data: string } | null;
  }>;
  listDirectory(
    cwd: string,
    path: string,
  ): Promise<{
    entries: { name: string; path: string; kind: string }[];
  }>;
  readFile(
    cwd: string,
    path: string,
    requestId?: string,
    maxBytes?: number,
  ): Promise<{
    bytes: Uint8Array;
    kind: string;
    size: number;
    modifiedAt: string;
    revision?: string;
  }>;
  writeFile(input: {
    cwd: string;
    path: string;
    content: string;
    expectedModifiedAt: string;
    expectedRevision?: string;
  }): Promise<
    | { status: "written"; modifiedAt: string; revision?: string }
    | { status: "conflict" }
    | { status: "error"; error: string }
  >;
}

function socketTarget(listen: string) {
  if (listen.startsWith("unix://") || listen.startsWith("/")) {
    const socketPath = listen.replace(/^unix:\/\//, "");
    return { url: `ws+unix://${socketPath}:/ws`, socketPath };
  }
  const address = /^(?:\[[0-9a-f:]+\]|[^/:\s]+):\d+$/i.exec(listen)?.[0];
  return address ? { url: `ws://${address}/ws` } : null;
}

async function withHostDaemon<T>(run: (client: DaemonClient) => Promise<T>) {
  // Resolve the protocol client from the running plugin worker, so it matches
  // the daemon. The authenticated connection and its credentials stay on the host.
  if (!process.argv[1]) throw new Error("无法连接本机 Paseo 主机。");
  const require = createRequire(process.argv[1]);
  const load = (name: string) =>
    import(pathToFileURL(require.resolve(name)).href);
  const [driver, control, ws] = await Promise.all([
    load("@getpaseo/client/internal/daemon-client"),
    load("@getpaseo/server/daemon-control"),
    load("ws"),
  ]);
  const home: string =
    process.env.PASEO_HOME || control.resolvePaseoHome(process.env);
  const listen: string | undefined = (await control.readDaemonInstance(home))
    ?.listen;
  const target = listen ? socketTarget(listen) : null;
  if (!listen || !target) throw new Error("无法找到本机 Paseo 主机。");
  const WebSocket = ws.WebSocket ?? ws.default;
  const client: DaemonClient = new driver.DaemonClient({
    url: target.url,
    clientId: `cid_paseo_deck_mobile_${randomUUID()}`,
    clientType: "cli",
    localCredential: () =>
      control.readLocalCredentialForTarget(home, listen) ?? undefined,
    connectTimeoutMs: 5000,
    reconnect: { enabled: false },
    webSocketFactory: (
      url: string,
      options?: {
        headers?: Record<string, string>;
        protocols?: string | string[];
      },
    ) =>
      new WebSocket(url, options?.protocols, {
        headers: options?.headers,
        socketPath: target.socketPath,
      }),
  });
  try {
    await client.connect();
    return await run(client);
  } finally {
    await client.close().catch(() => {});
  }
}

async function workspaceDirectory(
  { paseo }: PluginHandlerContext,
  workspaceId: string,
) {
  const workspace = await paseo.workspaces.ref(workspaceId).refresh();
  if (!workspace?.workspaceDirectory || workspace.archivingAt)
    throw new Error("此 Workspace 已不可用。");
  return workspace.workspaceDirectory;
}

export function registerMobileResources(server: PluginServerContext) {
  server.registerSettings?.(mobileDeckSettings);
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
