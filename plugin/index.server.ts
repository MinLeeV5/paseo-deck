import type { PluginServerContext } from "@getpaseo/plugin/server";
import { registerAgentAutoTitles } from "./server/agent-auto-title";
import { readBridgeInfo } from "./server/bridge";
import { registerMobileResources } from "./server/mobile-resources";
import { registerDeckBoard } from "./server/board-sync";
import { registerWorkspaceArchives } from "./server/workspace-archives";
import { registerDeckSettings } from "./server/settings";
import { installFilePreviewServer } from "./server/file-preview";
import { bridgeInfoRpc } from "./shared/bridge";

export default function contribute(server: PluginServerContext) {
  server.handle(bridgeInfoRpc, readBridgeInfo);
  const readBoard = registerDeckBoard(server);
  const stopArchives = registerWorkspaceArchives(server);
  const readPreferences = registerDeckSettings(server);
  registerMobileResources(server);
  const stopFilePreview = installFilePreviewServer(server);
  const stopAgentTitles = registerAgentAutoTitles(
    server,
    readPreferences,
    readBoard,
  );
  return () => {
    stopArchives();
    stopAgentTitles();
    stopFilePreview();
  };
}
