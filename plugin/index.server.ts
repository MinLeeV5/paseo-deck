import type { PluginServerContext } from "@getpaseo/plugin/server";
import { registerAgentAutoTitles } from "./server/agent-auto-title";
import { readBridgeInfo } from "./server/bridge";
import { registerMobileResources } from "./server/mobile-resources";
import { registerDeckBoard } from "./server/board-sync";
import { registerDeckSettings } from "./server/settings";
import { bridgeInfoRpc } from "./shared/bridge";

export default function contribute(server: PluginServerContext) {
  server.handle(bridgeInfoRpc, readBridgeInfo);
  const readBoard = registerDeckBoard(server);
  const readPreferences = registerDeckSettings(server);
  registerMobileResources(server);
  return registerAgentAutoTitles(server, readPreferences, readBoard);
}
