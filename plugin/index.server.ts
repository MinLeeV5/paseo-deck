import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readBridgeInfo } from "./server/bridge";
import { registerMobileResources } from "./server/mobile-resources";
import { registerDeckBoard } from "./server/board-sync";
import { registerDeckSettings } from "./server/settings";
import { bridgeInfoRpc } from "./shared/bridge";

export default function contribute(server: PluginServerContext) {
  server.handle(bridgeInfoRpc, readBridgeInfo);
  registerDeckBoard(server);
  registerDeckSettings(server);
  registerMobileResources(server);
  return () => {};
}
