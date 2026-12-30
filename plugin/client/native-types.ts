import type { ComponentType, ReactNode } from "react";
import type { QueryClient } from "@tanstack/react-query";
import type { Pane, Target } from "../shared/model";
import type { WorkspaceBridge } from "./workspace-types";
import type { TabMenuBridge } from "./tab-menu-types";
import type { Directory } from "./directory";
import type { ForkNavigationBridge } from "./fork-navigation";
import type { BrowserTabSources } from "./browser-tabs";
import type { WorkspaceHostPort, WorkspaceModel } from "./native-workspace";
import type { CreateScriptOperations } from "./script-operations";

export type NativeStatusBucket =
  | "needs_input"
  | "failed"
  | "running"
  | "waiting"
  | "attention"
  | "done";

export interface NativeTabPresentation {
  label: string;
  titleState: "ready" | "loading";
  statusBucket: NativeStatusBucket | null;
  modified?: boolean;
  icon?: ComponentType<{ size: number; color: string }>;
}

export interface NativeFileEntry {
  name: string;
  path: string;
  kind: "file" | "directory";
}

// Paseo's workspace file-open types (`@/workspace/file-open` and
// `@/assistant-file-links/parse`). The pane-context callback receives a
// `{ location, disposition }` request, while AssistantFileLinkResolverProvider
// calls `(target, disposition)` with two arguments.
export type OpenFileDisposition = "main" | "preferred" | "side";
export interface WorkspaceFileLocation {
  path: string;
  lineStart?: number;
  lineEnd?: number;
}
export interface InlinePathTarget extends WorkspaceFileLocation {
  raw: string;
}

// Paseo 0.22 passes a compact workspace reference through native pane
// contexts. Older builds ignore the extra value and continue using the
// serverId/workspaceId fields below.
export interface NativeWorkspaceRef {
  serverId: string;
  workspaceId: string;
  key: string;
}

export function createNativeWorkspaceRef(
  serverId: string,
  workspaceId: string,
): NativeWorkspaceRef {
  return { serverId, workspaceId, key: `${serverId}:${workspaceId}` };
}

export interface NativePaneInput {
  tab: {
    tabId: string;
    key: string;
    kind: string;
    target: Target;
    state?: Pane["state"];
  };
  workspace: NativeWorkspaceRef;
  normalizedServerId: string;
  normalizedWorkspaceId: string;
  host: "main" | "sheet";
  panelRevision: number;
  onOpenTab(target: Target): void;
  onOpenPreferredTarget(target: Target, source?: unknown): void;
  onOpenTargetToSide(target: Target): void;
  onCloseCurrentTab(): void;
  onRetargetCurrentTab(target: Target): void;
  onSetCurrentTabState(state: Pane["state"]): void;
  onOpenWorkspaceFile(request: {
    location: WorkspaceFileLocation;
    disposition: OpenFileDisposition;
  }): void;
  onOpenImportSheet(): void;
}
type PaneFocus = {
  isWorkspaceFocused: boolean;
  isPaneFocused: boolean;
  onFocusPane(): void;
};
type PaneContent =
  | { content: unknown }
  | {
      tab: NativePaneInput["tab"];
      paneId: string;
      host: "main" | "explorer";
      panelRevision: number;
      onCloseCurrentTab(): void;
    };
export interface ProjectIconTarget {
  projectViewKey: string;
  serverId: string;
  projectId: string;
  iconWorkingDir: string;
  customIconRevision?: string | null;
  iconRevision?: string;
}
export interface NativeBridge
  extends WorkspaceBridge,
    TabMenuBridge,
    ForkNavigationBridge,
    Partial<BrowserTabSources> {
  supportsMobileSheetLayout: boolean;
  getPluginRegistry?(): {
    getSnapshot(): readonly {
      id: string;
      serverId: string;
      workspacePanels: readonly {
        id: string;
        context: "workspace" | "agent";
        paramsSchema?: unknown;
        identity?: unknown;
        locations?: readonly string[];
      }[];
    }[];
  };
  WorkspaceTabPresentationResolver: ComponentType<{
    tab: NativePaneInput["tab"];
    workspace: NativeWorkspaceRef;
    serverId: string;
    workspaceId: string;
    children(presentation: NativeTabPresentation): ReactNode;
  }>;
  StatusIcon: ComponentType<{
    statusBucket: NativeStatusBucket | null;
    size: number;
    backdrop: "surface0" | "surface1" | "surface2";
    children?: ReactNode;
  }>;
  StatusRing: ComponentType<{ backdrop?: "surfaceSidebar" }>;
  projectIconPlaceholderLabelFromDisplayName?(name: string): string;
  useProjectIcons(input: {
    projects: ProjectIconTarget[];
  }): Map<string, string | null>;
  ProjectIconView: ComponentType<{
    iconDataUri: string | null;
    initial: string;
    projectViewKey: string;
    size: number;
    textStyle?: unknown;
  }>;

  useActionScope?(name: string, options: { active: boolean }): unknown;
  useActionHandler?(
    actionIds: readonly string[],
    handler: (invocation: {
      actionId: string;
      index?: number;
    }) => void | { handled: false },
    options: { scope: unknown },
  ): void;
  useShortcutKeys?(action: string): string[][] | null;
  useKeyboardActionDispatcher?(): {
    dispatch(action: { id: string; scope: string }): boolean;
  };
  hasActiveWebOverlay?(): boolean;
  queryClient: QueryClient;
  bundleName: string;
  moduleIds: Record<string, number>;
  workspaceActionPrefix?: "paseo.workspace." | "paseo/workspace.";
  SheetPaneHostProvider?: ComponentType<{
    value: unknown;
    children?: ReactNode;
  }>;
  WorkspaceProvider?: ComponentType<{
    workspace: NativeWorkspaceRef;
    children?: ReactNode;
  }>;
  WorkspaceScreenModelProvider?: ComponentType<{
    model: unknown;
    children?: ReactNode;
  }>;
  createWorkspaceScreenModel?: (
    workspace: NativeWorkspaceRef,
    hostPort: WorkspaceHostPort,
  ) => WorkspaceModel;
  createWorkspaceHostPort?: (options: {
    onUserAction(): void;
    reportScriptFailure?(message: string): void;
  }) => WorkspaceHostPort;
  createScriptOperations?: CreateScriptOperations;
  WorkspaceComposerEditingSessionsProvider: ComponentType<{
    workspaceKey: string;
    tabIds: readonly string[];
    children?: ReactNode;
  }>;
  ComposerEditingSessionsProvider: ComponentType<{ children?: ReactNode }>;
  RetainedPanel?: ComponentType<{
    active: boolean;
    children?: ReactNode;
    style?: unknown;
    testID?: string;
  }>;
  WorkspaceFocusProvider?: ComponentType<{
    workspaceKey: string;
    children?: ReactNode;
  }>;
  DiffDocumentWorkspaceCacheProvider?: ComponentType<{ children?: ReactNode }>;
  AssistantFileLinkResolverProvider: ComponentType<{
    client: unknown;
    serverId: string;
    workspace: NativeWorkspaceRef;
    workspaceId: string;
    workspaceRoot?: string;
    onOpenBrowserUrl?(url: string): void;
    toast?: unknown;
    // Paseo calls this with two arguments, not a single request object.
    onOpenWorkspaceFile(
      target: InlinePathTarget,
      disposition: OpenFileDisposition,
    ): void;
    children?: ReactNode;
  }>;
  useHostRuntimeClient(serverId: string): unknown;
  useWorkspaceDirectory(serverId: string, workspaceId: string): string | null;
  getPanelInstanceAttributes(identity: {
    serverId: string;
    workspaceId: string;
    tabId: string;
    workspace: NativeWorkspaceRef;
  }): { modified: boolean; suspendPendingSave?: () => () => void };
  confirmDialog(options: {
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
    destructive: boolean;
  }): Promise<boolean>;
  getHostRuntimeStore(): {
    acquireDirectoryDemand(serverId: string): () => void;
    getClient(serverId: string): {
      listTerminals(): Promise<{ terminals: Directory["terminals"] }>;
      listDirectory?(
        cwd: string,
        path: string,
      ): Promise<{ entries: NativeFileEntry[] }>;
      createFileEntry?(input: {
        cwd: string;
        parentPath: string;
        name: string;
        kind: "file";
      }): Promise<{
        path: string | null;
        success: boolean;
        error: string | null;
      }>;
      getBranchSuggestions(options: {
        cwd: string;
        query?: string;
        limit?: number;
        refMode?: "exact";
      }): Promise<{ branches: string[]; error: string | null }>;
    } | null;
    prepareAgentTimeline(serverId: string, agentId: string): Promise<unknown>;
  };
  useSessionStore: {
    (
      selector: (state: {
        sessions: Record<
          string,
          | {
              viewedTimelineSync?: {
                replaceVisibleAgentIds(owner: string, ids: string[]): void;
              };
            }
          | undefined
        >;
      }) => {
        replaceVisibleAgentIds(owner: string, ids: string[]): void;
      } | null,
    ): { replaceVisibleAgentIds(owner: string, ids: string[]): void } | null;
    getState(): {
      sessions: Record<
        string,
        | {
            agents: Map<string, { workspaceId?: string | null }>;
            agentDetails: Map<string, { workspaceId?: string | null }>;
          }
        | undefined
      >;
    };
  };
  useIsFocused(): boolean;
  RetainedPanelActivity: ComponentType<{
    active: boolean;
    children?: ReactNode;
  }>;
  WorkspacePaneContent: ComponentType<PaneFocus & PaneContent>;
  PaneProvider?: ComponentType<{
    value: unknown;
    target: Target;
    state?: Pane["state"];
    panelRevision: number;
    children?: ReactNode;
  }>;
  PaneFocusProvider?: ComponentType<{
    value: unknown;
    children?: ReactNode;
  }>;
  usePaneTabState?(): Pane["state"];
  buildWorkspacePaneContentModel?(input: NativePaneInput): unknown;
  hasPanel(kind: string): boolean;
  openUrlInWorkspaceBrowser?(input: {
    serverId: string;
    workspaceId: string;
    url: string;
  }): void;
}
