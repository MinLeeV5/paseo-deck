import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  extractSettingsBundlePaths,
  findPluginTileModule,
  resolveBridgeInfo,
} from "../shared/bridge.ts";

export async function readBridgeInfo() {
  const appDist =
    process.env.PASEO_DECK_APP_DIST ??
    "/Applications/Paseo.app/Contents/Resources/app-dist";
  const index = await readFile(join(appDist, "index.html"), "utf8");
  const scripts = index.match(
    /src="([^"]*\/_expo\/static\/js\/web\/index-[^"]+\.js)"/,
  );
  const jsDir = join(appDist, "_expo/static/js/web");
  const bundleName =
    scripts?.[1].split("/").pop() ??
    (await readdir(jsDir)).find((name) => /^index-.*\.js$/.test(name));
  if (!bundleName)
    throw new Error(
      "找不到本机 Paseo 的 Web 构建；请设置 PASEO_DECK_APP_DIST。",
    );
  const source = await readFile(join(jsDir, bundleName), "utf8");
  const info = resolveBridgeInfo(bundleName, source);
  // 0.23 loads the shared plugins chunk directly from index.html.
  const paths = [
    ...extractSettingsBundlePaths(index),
    ...extractSettingsBundlePaths(source),
  ];
  const names = paths.length
    ? paths.map((path) => basename(path))
    : (await readdir(jsDir).catch(() => [] as string[])).filter((name) =>
        /^(?:settings-screen|__common)-[\w-]+\.js$/.test(name),
      );
  for (const name of new Set(names)) {
    const chunk = await readFile(join(jsDir, name), "utf8").catch(() => "");
    const id = findPluginTileModule(chunk);
    if (id !== undefined) {
      info.moduleIds.PluginTile = id;
      break;
    }
  }
  return info;
}
