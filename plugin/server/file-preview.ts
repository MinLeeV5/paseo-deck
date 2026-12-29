import { createServer } from "node:http";
import { realpath, stat } from "node:fs/promises";
import { join, relative, sep, extname } from "node:path";
import type { AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import { randomBytes } from "node:crypto";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { resolvePreviewUrlRpc } from "../shared/file-preview.ts";
import { isWorkspaceRelativePath } from "../shared/mobile-deck.ts";
import { withHostDaemon } from "./host-daemon.ts";
import { workspaceDirectory } from "./mobile-resources.ts";

const maxServeBytes = 32 * 1024 * 1024;

const mimeTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".xhtml": "application/xhtml+xml; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".pdf": "application/pdf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
};

function lanAddress() {
  for (const [name, entries] of Object.entries(networkInterfaces())) {
    if (/^(utun|tun|tap|docker|veth|bridge)/i.test(name)) continue;
    for (const entry of entries ?? []) {
      if (
        entry.family === "IPv4" &&
        !entry.internal &&
        /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(entry.address)
      )
        return entry.address;
    }
  }
  throw new Error("主机没有可用的局域网地址。请确认设备与主机在同一网络。");
}

const unavailable = "文件不存在或不支持预览。";
async function resolveAsset(root: string, path: string) {
  const type = mimeTypes[extname(path).toLowerCase()];
  if (
    !type ||
    !isWorkspaceRelativePath(path) ||
    path.split("/").some((part) => part.startsWith("."))
  )
    throw new Error(unavailable);
  const file = await realpath(join(root, path)).catch(() => null);
  // Reject links to other files, including a public-looking link to a secret.
  if (!file || relative(root, file).split(sep).join("/") !== path)
    throw new Error(unavailable);
  const info = await stat(file);
  if (!info.isFile()) throw new Error(unavailable);
  if (info.size > maxServeBytes)
    throw new Error("浏览器预览支持不超过 32 MB 的文件。");
  return type;
}

async function readAsset(root: string, path: string) {
  // The public listener can require a password even on loopback. Use the same
  // authenticated owner connection as the mobile editor for every resource.
  return withHostDaemon(async (client) => {
    const file = await client.readFile(root, path, undefined, maxServeBytes);
    return file.bytes;
  });
}

async function listen(
  address: string,
  root: string,
  read: typeof readAsset,
  expire: () => void,
) {
  const prefix = `/s/${randomBytes(24).toString("base64url")}/`;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    const pathname = req.url?.split("?", 1)[0];
    try {
      if (
        !pathname?.startsWith(prefix) ||
        !["GET", "HEAD"].includes(req.method ?? "")
      )
        throw new Error(unavailable);
      const path = decodeURIComponent(pathname.slice(prefix.length));
      const type = await resolveAsset(root, path);
      const bytes = await read(root, path);
      idle?.refresh();
      res.writeHead(200, {
        "Content-Type": type,
        "Content-Length": bytes.byteLength,
      });
      res.end(req.method === "HEAD" ? undefined : bytes);
    } catch (error) {
      const missing =
        error instanceof URIError ||
        (error instanceof Error && error.message === unavailable);
      res.writeHead(missing ? 404 : 502, {
        "Content-Type": "text/plain; charset=utf-8",
      });
      res.end(
        missing
          ? unavailable
          : "无法读取工作区文件，请检查 Paseo 主机连接后重新打开预览。",
      );
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, address, () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  if (address !== "127.0.0.1")
    idle = setTimeout(expire, 15 * 60 * 1000).unref();
  return {
    url(path: string) {
      idle?.refresh();
      return `http://${address}:${port}${prefix}${path.split("/").map(encodeURIComponent).join("/")}`;
    },
    close() {
      clearTimeout(idle);
      server.close();
    },
  };
}

export function installFilePreviewServer(
  server: PluginServerContext,
  read = readAsset,
) {
  // Each workspace gets its own origin. The Deck board never stores a port
  // or access token. Share pending binds across simultaneous tab restores.
  const servers = new Map<string, ReturnType<typeof listen>>();
  const stop = (key: string) => {
    const pending = servers.get(key);
    servers.delete(key);
    void pending?.then(
      (instance) => instance.close(),
      () => {},
    );
  };
  let disposed = false;
  server.handle(
    resolvePreviewUrlRpc,
    async ({ workspaceId, path, lan }, context) => {
      const root = await realpath(
        await workspaceDirectory(context, workspaceId),
      );
      await resolveAsset(root, path);
      if (disposed) throw new Error("预览服务已关闭。");
      const address = lan ? lanAddress() : "127.0.0.1";
      const key = JSON.stringify([address, root]);
      let pending = servers.get(key);
      if (!pending) {
        pending = listen(address, root, read, () => stop(key)).catch(
          (error) => {
            servers.delete(key);
            throw error;
          },
        );
        servers.set(key, pending);
      }
      return { url: (await pending).url(path) };
    },
  );
  return () => {
    disposed = true;
    for (const key of servers.keys()) stop(key);
  };
}
