import {
  createNativeWorkspaceRef,
  type NativeBridge,
  type NativeWorkspaceRef,
} from "./native-types.ts";
import type { WorkspaceHostPort } from "./native-workspace";
import type { PaseoWorkspace } from "./paseo-types";

export interface ScriptOperations {
  subscribe(listener: () => void): () => void;
  getSnapshot(): object;
  observe(input: {
    scripts: PaseoWorkspace["scripts"];
    terminals: {
      directory: string | null;
      liveIds: string[];
      listedAt: number;
    };
  }): () => void;
  dispose(): void;
}

export type CreateScriptOperations = (
  workspace: NativeWorkspaceRef,
  host: WorkspaceHostPort,
  tabs: { open(target: { kind: "terminal"; terminalId: string }): void },
  pending: { observeTerminalList(): void; trackScriptTerminal(): void },
) => ScriptOperations;

// The 0.23 menu consumes operations owned by a workspace screen. Deck owns
// its tabs instead, so only borrow the host's script and tunnel lifecycle.
export function createDeckScriptOperations(
  bridge: NativeBridge,
  serverId: string,
  workspaceId: string,
  onStarted: (id: string) => void,
  onError: (message: string) => void,
) {
  if (!bridge.createScriptOperations || !bridge.createWorkspaceHostPort)
    return undefined;
  const host = bridge.createWorkspaceHostPort({
    onUserAction() {},
    reportScriptFailure: onError,
  });
  return bridge.createScriptOperations(
    createNativeWorkspaceRef(serverId, workspaceId),
    host,
    { open: ({ terminalId }) => onStarted(terminalId) },
    // Opening the Deck tab already refreshes its terminal directory. There
    // are no pending creations to register in the original workspace.
    { observeTerminalList() {}, trackScriptTerminal() {} },
  );
}
