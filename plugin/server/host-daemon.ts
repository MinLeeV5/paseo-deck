import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

// The optional raw driver comes from the daemon worker at runtime.
// Keep the local contract small so clean installs can build without npm.
export interface DaemonClient {
  startWorkspaceScript(
    workspaceId: string,
    scriptName: string,
  ): Promise<{ terminalId: string | null; error: string | null }>;
  stopWorkspaceScript(
    workspaceId: string,
    scriptName: string,
  ): Promise<{ error: string | null }>;
  getLastServerInfoMessage(): {
    serverId: string;
    features?: { toolPolicyEvaluation?: boolean };
  } | null;
  createAgent(options: {
    workspaceId: string;
    background: true;
    config: {
      provider: string;
      model?: string;
      thinkingOptionId?: string;
      title: string;
      cwd: string;
      toolPolicy: { preapproved: []; unmatched: "deny" };
    };
  }): Promise<{ id: string }>;
  deleteAgent(id: string): Promise<void>;
  updateAgent(id: string, updates: { name: string }): Promise<void>;
  listAgentTimelinePrompts(
    id: string,
  ): Promise<{ prompts: { preview: string }[] }>;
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
  if (listen.startsWith("pipe://") || listen.startsWith("\\\\.\\pipe\\")) {
    return {
      url: "ws://localhost/ws",
      socketPath: listen.replace(/^pipe:\/\//, ""),
    };
  }
  const address = /^(?:\[[0-9a-f:]+\]|[^/:\s]+):\d+$/i.exec(listen)?.[0];
  return address ? { url: `ws://${address}/ws` } : null;
}

export async function withHostDaemon<T>(
  run: (client: DaemonClient) => Promise<T>,
) {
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
  const instance = await control.readDaemonInstance(home);
  // Recent hosts accept local owner connections on their IPC endpoint.
  const listen: string | undefined =
    instance?.ownerEndpoint ?? instance?.listen;
  const target = listen ? socketTarget(listen) : null;
  if (!listen || !target) throw new Error("无法找到本机 Paseo 主机。");
  const WebSocket = ws.WebSocket ?? ws.default;
  const client: DaemonClient = new driver.DaemonClient({
    url: target.url,
    clientId: `cid_paseo_deck_${randomUUID()}`,
    clientType: "cli",
    localCredential: () =>
      control.readLocalCredentialForTarget?.(home, listen) ?? undefined,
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
