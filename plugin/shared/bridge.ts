import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { findMetroModule } from "./model.ts";

export const nativeExports = [
  "WorkspacePaneContent",
  "WorkspaceTabPresentationResolver",
  "StatusIcon",
  "StatusRing",
  "getPanelRegistration",
  "ensurePanelsRegistered",
  "WorkspaceComposerEditingSessionsProvider",
  "ComposerEditingSessionsProvider",
  "DiffDocumentWorkspaceCacheProvider",
  "AssistantFileLinkResolverProvider",
  "useHostRuntimeClient",
  "useWorkspaceDirectory",
  "useWorkspaceFields",
  "getHostRuntimeStore",
  "useSessionStore",
  "useIsFocused",
  "RetainedPanelActivity",
  "getPanelInstanceAttributes",
  "confirmDialog",
  "useProjectIcons",
  "ProjectIconView",
  "WorkspaceScriptsButton",
  "WorkspaceOpenInEditorButton",
  "useWorkspaceScriptActions",
  "usePreferredEditor",
  "resolvePreferredEditorId",
  "useDesktopOpenTargets",
  "openDesktopTarget",
  "planWorkspaceOpenTargets",
  "useCheckoutStatusQuery",
  "useCheckoutPrStatusQuery",
  "useHostRuntimeIsConnected",
  "useIsLocalDaemon",
  "openExternalUrl",
  "EditorTargetIcon",
  "computePosition",
  "MenuRoot",
  "MenuTrigger",
  "MenuSurface",
  "MenuItem",
  "MenuSubTrigger",
  "MenuSeparator",
  "ContextMenuTrigger",
  "useMenuContext",
  "buildWorkspaceTabMenuEntries",
  "WorkspaceTabRenameModal",
  "useFilePanelOpenWithMenu",
  "buildProviderCommand",
  "copyToClipboard",
  "useToast",
  "useTranslation",
  "PluginEnvironmentProvider",
  "PluginInstallationProvider",
  "PluginClientStateProvider",
  "createPluginClientStateSource",
  "useInstalledPlugin",
  "usePublishPanelInstanceAttributes",
  "usePaneContext",
  "createPluginNavigation",
  "pluginIconComponent",
] as const;
// These optional host capabilities are not needed by every supported build.
export const optionalNativeExports = [
  "useActionScope",
  "useActionHandler",
  "useShortcutKeys",
  "useKeyboardActionDispatcher",
  "hasActiveWebOverlay",
  "AdaptiveModalSheet",
  "Composer",
  "SheetPaneHostProvider",
  // Paseo 0.22 moved the workspace context used by sheet content out of the
  // old focus wrapper. Deck can provide that context for retained native
  // panes when these factories are available.
  "WorkspaceProvider",
  "WorkspaceScreenModelProvider",
  "createWorkspaceScreenModel",
  "createWorkspaceHostPort",
  // Paseo 0.22 uses this wrapper for hidden mounted panels. It also carries
  // the retained-panel activity context used by native panel hooks.
  "RetainedPanel",
  // Paseo 0.22 provides pane focus from WorkspacePaneContent itself. Older
  // builds still expose this wrapper, so keep it optional for compatibility.
  "WorkspaceFocusProvider",
  "projectIconPlaceholderLabelFromDisplayName",
  "getIsElectron",
  "createWorkspaceBrowser",
  "useBrowserStore",
  "useWorkspaceLayoutStore",
  "collectAllTabs",
  "buildWorkspaceTabPersistenceKey",
  "openUrlInWorkspaceBrowser",
  "navigateToWorkspace",
  "buildDraftWorkspaceAttachmentScopeKey",
  "useWorkspaceAttachmentsStore",
  "SubagentsTrack",
] as const;
// 0.16 shares the overlay registry across web and hardware keyboards. Keep
// Deck's bridge key stable while reading the export supplied by each build.
function nativeExportNames(name: string): readonly string[] {
  return name === "hasActiveWebOverlay"
    ? ["hasActiveOverlay", "hasActiveWebOverlay"]
    : [name];
}

export function readNativeExport(
  module: Record<string, unknown>,
  name: string,
): unknown {
  for (const candidate of nativeExportNames(name)) {
    if (module[candidate] !== undefined) return module[candidate];
  }
  return undefined;
}

function findNativeModule(source: string, name: string): number {
  // These host modules share hook names with the public plugin SDK.
  let candidates = nativeExportNames(name);
  if (name === "useTranslation") candidates = ["getI18n"];
  if (name === "useActionScope" || name === "useActionHandler")
    candidates = ["useActionRegistry"];
  for (const candidate of candidates) {
    try {
      return findMetroModule(source, candidate);
    } catch {
      // Try the equivalent export in another supported Paseo release.
    }
  }
  throw new Error(
    `此 Paseo 构建没有可识别的 ${name} 入口（已检查 ${candidates.join(" / ")}）。`,
  );
}

export function resolveNativeModules(source: string): Record<string, number> {
  return Object.fromEntries([
    ...nativeExports.map((name) => [name, findNativeModule(source, name)]),
    ["queryClient", findMetroModule(source, "queryClient")],
    ["pluginButtonStore", findMetroModule(source, "pluginButtonStore")],
    ...optionalNativeExports.flatMap((name) => {
      try {
        return [[name, findNativeModule(source, name)]];
      } catch {
        return [];
      }
    }),
  ]);
}
export function extractSettingsBundlePaths(indexSource: string): string[] {
  const matches = indexSource.match(
    /\/_expo\/static\/js\/web\/settings-screen-[^"'?#\s\\]+\.js/g,
  );
  return matches ? [...new Set(matches)] : [];
}

export const bridgeInfoRpc = defineRpc({
  name: "bridge.info",
  input: z.object({}),
  output: z.object({
    bundleName: z.string(),
    moduleIds: z.record(z.string(), z.number().int()),
  }),
});
