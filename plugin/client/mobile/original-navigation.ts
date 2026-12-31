import type { PluginScreenProps } from "@getpaseo/plugin/client";

export type OriginalTarget = { agentId: string } | { workspaceId: string };

// Wait a frame after the overlays unmount on both native and web. The
// scheduleFrame helper in web.ts intentionally skips iOS and Android.
export function scheduleOriginalNavigation(
  navigation: PluginScreenProps["navigation"],
  serverId: string,
  target: OriginalTarget,
  finish: (error?: string) => void,
) {
  let active = true;
  const frame = requestAnimationFrame(async () => {
    if (!active) return;
    const label = "agentId" in target ? "原会话" : "原工作区";
    try {
      if ("agentId" in target) {
        if (!navigation?.openAgent) throw new Error("当前客户端不支持此操作。");
        await navigation.openAgent({ serverId, agentId: target.agentId });
      } else {
        if (!navigation?.openWorkspace)
          throw new Error("当前客户端不支持此操作。");
        await navigation.openWorkspace({
          serverId,
          workspaceId: target.workspaceId,
        });
      }
    } catch (reason) {
      if (active)
        finish(
          `无法打开${label}：${reason instanceof Error ? reason.message : String(reason)}`,
        );
      return;
    }
    if (active) finish();
  });
  return () => {
    active = false;
    cancelAnimationFrame(frame);
  };
}
