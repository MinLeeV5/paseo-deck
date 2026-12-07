import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readBridgeInfo } from "./server/bridge";
import { registerMobileResources } from "./server/mobile-resources";
import { bridgeInfoRpc } from "./shared/bridge";

export default function contribute(server: PluginServerContext) {
  server.handle(bridgeInfoRpc, readBridgeInfo);
  registerMobileResources(server);
  return () => {};
}
