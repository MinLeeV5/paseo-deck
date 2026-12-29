import type {
  NativeBridge,
  NativePaneInput,
  NativeWorkspaceRef,
} from "./native-types";
import type { Pane, Target } from "../shared/model";

export interface WorkspaceHostPort {
  tabs?: { bindPendingTerminals?: unknown };
}

export interface WorkspaceModel {
  dispose?(): void;
  commands?: {
    tabs: {
      close(tabId: string): Promise<void>;
      replace(tabId: string, target: Target): void;
      setState(tabId: string, state: Pane["state"]): void;
    };
    files: object;
  };
  dialogs?: object;
}

export function createPaneWorkspace(
  bridge: NativeBridge,
  workspace: NativeWorkspaceRef,
) {
  if (
    !bridge.WorkspaceProvider ||
    !bridge.WorkspaceScreenModelProvider ||
    !bridge.createWorkspaceScreenModel ||
    !bridge.createWorkspaceHostPort
  )
    return null;
  const host = bridge.createWorkspaceHostPort({ onUserAction() {} });
  // 0.23 registers a single pending-terminal owner per workspace. A retained
  // Deck tab must not replace the real workspace's registration.
  return bridge.createWorkspaceScreenModel(
    workspace,
    host.tabs?.bindPendingTerminals
      ? { ...host, tabs: { ...host.tabs, bindPendingTerminals: undefined } }
      : host,
  );
}

// In 0.23 WorkspacePaneContent builds commands from the screen model. Keep
// the native cache and lifecycle, but scope mutations to this Deck tab. Sheet
// tabs have their own IDs and still belong to Paseo.
export function scopePaneWorkspace(
  model: WorkspaceModel,
  input: NativePaneInput,
) {
  const { commands, dialogs } = model;
  if (!commands?.tabs || !commands.files || !dialogs)
    throw new Error("原生工作区命令入口已变化。");
  const { tabs } = commands;
  const own = input.tab.tabId;
  return {
    ...model,
    commands: {
      ...commands,
      tabs: {
        ...tabs,
        open(target: Target) {
          // Opening in Deck already selects the tab. Do not return an ID
          // that Paseo would then reveal in its own workspace layout.
          input.onOpenTab(target);
        },
        openPreview: (target: Target) => input.onOpenPreferredTarget(target),
        openBeside: (target: Target) => input.onOpenTargetToSide(target),
        replace: (id: string, target: Target) =>
          id === own
            ? input.onRetargetCurrentTab(target)
            : tabs.replace(id, target),
        setState: (id: string, state: Pane["state"]) =>
          id === own
            ? input.onSetCurrentTabState(state)
            : tabs.setState(id, state),
        async close(id: string) {
          if (id === own) input.onCloseCurrentTab();
          else await tabs.close(id);
        },
      },
      files: {
        ...commands.files,
        openFromPane: ({
          request,
        }: {
          request: Parameters<NativePaneInput["onOpenWorkspaceFile"]>[0];
        }) => input.onOpenWorkspaceFile(request),
      },
    },
    dialogs: { ...dialogs, openImportSheet: input.onOpenImportSheet },
  };
}
