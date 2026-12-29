import assert from "node:assert/strict";
import test from "node:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installFilePreviewServer } from "../plugin/server/file-preview.ts";
import { paneSchema, resourceKey } from "../plugin/shared/model.ts";
import { mobileCardKey, mobileCardKind } from "../plugin/shared/mobile-deck.ts";
import { cardForPane } from "../plugin/client/mobile/data.ts";
import {
  isPreviewablePath,
  previewRelativePath,
  resolvePreviewUrlRpc,
} from "../plugin/shared/file-preview.ts";

test("isPreviewablePath recognizes browser-renderable files", () => {
  const yes = [
    "docs/report.html",
    "index.htm",
    "page.xhtml",
    "report.HTML",
    "image.png",
    "image.JPG",
    "photo.jpeg",
    "anim.gif",
    "icon.webp",
    "vector.svg",
    "photo.avif",
    "photo.bmp",
    "favicon.ico",
    "document.pdf",
    "video.mp4",
    "clip.webm",
    "clip.mov",
    "clip.m4v",
    "audio.mp3",
    "audio.wav",
    "audio.ogg",
    "audio.m4a",
    "audio.aac",
    "audio.flac",
  ];
  for (const path of yes) {
    assert.equal(
      isPreviewablePath(path),
      true,
      `expected previewable: ${path}`,
    );
  }
  const no = [
    "script.js",
    "styles.css",
    "README.md",
    "report.html.bak",
    "report",
    "archive.zip",
    "app.tsx",
    "data.json",
    "config.yaml",
  ];
  for (const path of no) {
    assert.equal(
      isPreviewablePath(path),
      false,
      `expected not previewable: ${path}`,
    );
  }
});

test("previewRelativePath strips the workspace directory prefix", () => {
  assert.equal(
    previewRelativePath("/home/user/repo/docs/index.html", "/home/user/repo"),
    "docs/index.html",
  );
  assert.equal(
    previewRelativePath("docs/index.html", "/home/user/repo"),
    "docs/index.html",
  );
  assert.equal(previewRelativePath("docs/index.html", null), "docs/index.html");
  assert.equal(
    previewRelativePath("C:\\repo\\docs\\index.html", "C:\\repo"),
    "docs/index.html",
  );
});

test("previewRelativePath rejects paths escaping the workspace", () => {
  assert.equal(previewRelativePath("../secret.png", "/home/user/repo"), null);
  assert.equal(
    previewRelativePath("docs/../../secret.png", "/home/user/repo"),
    null,
  );
  assert.equal(previewRelativePath("C:\\other\\index.html", "C:\\repo"), null);
  assert.equal(previewRelativePath("/etc/passwd", "/home/user/repo"), null);
});

const workspaceId = "sample";
const path = "docs/示例 #1%.html";
const encoded = "docs/" + encodeURIComponent("示例 #1%.html");

test("the RPC only accepts renderable, workspace-relative entry points", () => {
  const input = (path) =>
    resolvePreviewUrlRpc.input.safeParse({ workspaceId, path });
  assert.ok(input(path).success);
  for (const invalid of [
    "../escape.html",
    "/tmp/a.html",
    "file:///tmp/a.html",
    "script.js",
    "C:\\outside.html",
  ])
    assert.equal(input(invalid).success, false, invalid);
});

test("old preview tabs restore without persisting a port, token or device owner", () => {
  const prefix = "http://192.168.1.2:54321/s/abcdefghijklmnopqrstuvwx/";
  const old = {
    id: "preview",
    serverId: "host",
    workspaceId,
    workspaceName: "Sample",
    title: "report",
    deviceId: "desktop",
    target: { kind: "browser", browserId: "old-id" },
    state: { scroll: 20 },
    sharedUrl: prefix + workspaceId + "/" + encoded,
  };
  const preview = paneSchema.parse(old);
  assert.deepEqual(preview.target, { kind: "file", path, preview: true });
  assert.equal(preview.sharedUrl, undefined);
  assert.equal(preview.deviceId, undefined);
  assert.equal(preview.state, undefined);
  const editor = { ...preview, target: { kind: "file", path } };
  assert.notEqual(resourceKey(preview), resourceKey(editor));
  const card = cardForPane(preview);
  assert.equal(mobileCardKind(card), "browser");
  assert.notEqual(mobileCardKey(card), mobileCardKey(cardForPane(editor)));
  for (const url of [
    "https://example.org/index.html",
    prefix + "other/report.html",
    prefix + workspaceId + "/%zz.html",
    prefix + workspaceId + "/..%2freport.html",
  ]) {
    const tab = { ...old, sharedUrl: url };
    assert.deepEqual(paneSchema.parse(tab), tab);
  }
});

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "deck-file-preview-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, "docs"));
  await writeFile(join(directory, path), '<script src="./app.js"></script>');
  await writeFile(join(directory, "docs/app.js"), "window.loaded = true");
  await writeFile(join(directory, "theme.css"), "body { color: green }");
  await writeFile(
    join(directory, "docs/image.png"),
    Buffer.from([137, 80, 78, 71]),
  );
  const context = {
    paseo: {
      workspaces: {
        ref(id) {
          assert.equal(id, workspaceId);
          return { refresh: async () => ({ workspaceDirectory: directory }) };
        },
      },
    },
  };
  function start(read = (root, name) => readFile(join(root, name))) {
    let resolve;
    const stop = installFilePreviewServer(
      {
        handle(rpc, handler) {
          assert.equal(rpc, resolvePreviewUrlRpc);
          resolve = async (name = path) =>
            (await handler({ workspaceId, path: name }, context)).url;
        },
      },
      read,
    );
    t.after(stop);
    return { resolve, stop };
  }
  return { directory, start };
}

test("one loopback origin serves the page and relative assets, then renews on reload", async (t) => {
  const { start, directory } = await fixture(t);
  const { resolve, stop } = start();
  const [url, again] = await Promise.all([resolve(), resolve()]);
  assert.equal(url, again);
  assert.equal(new URL(url).hostname, "127.0.0.1");
  assert.ok(url.endsWith(encoded));
  const page = await fetch(url);
  assert.match(page.headers.get("content-type"), /^text\/html/);
  assert.equal(page.headers.get("referrer-policy"), "no-referrer");
  assert.match(await page.text(), /app\.js/);
  const js = await fetch(new URL("app.js?v=1", url));
  assert.match(js.headers.get("content-type"), /javascript/);
  assert.match(await js.text(), /loaded/);
  const css = await fetch(new URL("../theme.css", url));
  assert.match(css.headers.get("content-type"), /text\/css/);
  assert.match(await css.text(), /green/);
  const image = await fetch(new URL("image.png", url));
  assert.deepEqual([...(await image.bytes())], [137, 80, 78, 71]);
  await truncate(join(directory, path), 2 * 1024 * 1024);
  assert.equal((await (await fetch(url)).bytes()).length, 2 * 1024 * 1024);
  stop();
  const fresh = await start().resolve();
  assert.notEqual(url, fresh);
  assert.equal((await fetch(fresh, { method: "HEAD" })).status, 200);
  await assert.rejects(resolve(), /预览服务已关闭/);
});

test("the listener blocks missing tokens, traversal, hidden files, symlinks and oversize pages", async (t) => {
  const { start, directory } = await fixture(t);
  const { resolve } = start();
  const url = await resolve();
  await writeFile(join(directory, ".private.json"), "private");
  await symlink(
    join(directory, ".private.json"),
    join(directory, "docs/link.html"),
  );
  const denied = [
    new URL("/" + encoded, url),
    new URL("../.private.json", url),
    new URL("link.html", url),
    new URL("bad%zz.html", url),
    new URL("..%2F..%2Foutside.html", url),
  ];
  for (const target of denied) assert.equal((await fetch(target)).status, 404);
  assert.equal((await fetch(url, { method: "POST" })).status, 404);
  await assert.rejects(resolve("missing.html"), /不存在/);
  await truncate(join(directory, path), 32 * 1024 * 1024 + 1);
  await assert.rejects(resolve(), /32 MB/);
});

test("a host read failure is distinct from a missing resource and hides connection details", async (t) => {
  const { start } = await fixture(t);
  const { resolve } = start(async () => {
    throw Error("4401 Password required");
  });
  const response = await fetch(await resolve());
  assert.equal(response.status, 502);
  const message = await response.text();
  assert.match(message, /Paseo/);
  assert.doesNotMatch(message, /Password|4401/);
});
