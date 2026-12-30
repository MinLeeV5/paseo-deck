import { usePaseo } from "@getpaseo/plugin/client";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Text, type PressableProps } from "react-native";
import { mobilePageUrl } from "../shared/mobile-deck";
import type { Pane, RelatedTabs, Target } from "../shared/model";
import { isPreviewablePath, previewRelativePath } from "../shared/file-preview";
import type { DeckPreferences } from "../shared/settings";
import {
  editBoard,
  tabIsOnAnotherDevice,
  useBoardSyncStatus,
} from "./board-state";
import { browserTabBridge } from "./browser-tabs";
import type { Directory } from "./directory";
import type { NativeBridge } from "./native-types";
import type { TabMutationClient } from "./tab-menu-types";
import { onTabContextMenuKeys } from "./web";

const icons = {
  copy: "Copy",
  pencil: "Pencil",
  "arrow-left-to-line": "ArrowLeftToLine",
  "arrow-right-to-line": "ArrowRightToLine",
  "copy-x": "CopyX",
  "rotate-cw": "RotateCw",
  archive: "Archive",
  "circle-stop": "CircleStop",
  smartphone: "Smartphone",
  globe: "Globe",
  x: "X",
} as const;

export function TabContextMenu({
  onOpen,
  pane,
  nativeTabId,
  title,
  index,
  tabCount,
  directory,
  bridge,
  theme,
  deckSettings,
  onClose,
  onRemoveOnly,
  onCloseTerminal,
  onArchive,
  onArchiveWorkspace,
  onCloseRelated,
  onResourceChanged,
  children,
}: {
  onOpen(tabId: string, target: Target): void;
  pane: Pane;
  nativeTabId: string;
  title: string;
  index: number;
  tabCount: number;
  directory?: Directory;
  bridge: NativeBridge;
  theme: PluginScreenProps["theme"];
  deckSettings: DeckPreferences;
  onClose(tabId: string): void;
  onRemoveOnly(tabId: string): void;
  onCloseTerminal(terminalId: string): Promise<void>;
  onArchive(agentId: string): Promise<void>;
  onArchiveWorkspace(tabId: string): Promise<void>;
  onCloseRelated(tabId: string, scope: RelatedTabs): void;
  onResourceChanged(): Promise<unknown>;
  children: ReactNode;
}) {
  const paseo = usePaseo();
  const sync = useBoardSyncStatus(pane.serverId);
  const client = bridge.useHostRuntimeClient(
    pane.serverId,
  ) as TabMutationClient | null;
  const toast = bridge.useToast();
  const { t } = bridge.useTranslation();
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const testID = `split-tab-context-${pane.id}`;
  const openWith = bridge.useFilePanelOpenWithMenu(
    {
      serverId: pane.serverId,
      workspaceId: pane.workspaceId,
      tabId: nativeTabId,
    },
    testID,
  );
  const run = (action: () => Promise<void>) => {
    void action().catch((error: unknown) =>
      toast.error(error instanceof Error ? error.message : String(error)),
    );
  };
  const copy = async (text: string, message: string) => {
    await bridge.copyToClipboard(text);
    toast.copied(t(message));
  };
  const entries = bridge.buildWorkspaceTabMenuEntries({
    surface: "desktop",
    tab: { tabId: pane.id, target: pane.target },
    index,
    tabCount,
    menuTestIDBase: testID,
    onCopyResumeCommand: (agentId) =>
      run(async () => {
        const agent =
          // A reload may replace the provider session without changing the title
          // or status observed by the lightweight tab directory.
          (await paseo.agents.ref(agentId).refresh())?.agent ??
          directory?.agents.find((agent) => agent.id === agentId);
        const sessionId =
          agent?.runtimeInfo?.sessionId ?? agent?.persistence?.sessionId;
        if (!agent || !sessionId)
          throw new Error(t("workspace.tabs.toasts.resumeIdUnavailable"));
        const command = bridge.buildProviderCommand({
          provider: agent.provider,
          id: "resume",
          sessionId,
        });
        if (!command)
          throw new Error(t("workspace.tabs.toasts.resumeCommandUnavailable"));
        await copy(command, "workspace.tabs.toasts.resumeCommandCopiedLabel");
      }),
    onCopyAgentId: (id) =>
      run(() => copy(id, "workspace.tabs.toasts.agentIdCopiedLabel")),
    onCopyTerminalId: (id) =>
      run(() => copy(id, "workspace.tabs.toasts.terminalIdCopiedLabel")),
    onCopyFilePath: (path) =>
      run(() => copy(path, "workspace.tabs.toasts.filePathCopiedLabel")),
    onRenameTab: () => setRenaming(true),
    onReloadAgent: (agentId) =>
      run(async () => {
        toast.show(t("workspace.tabs.toasts.reloadingAgent"), {
          durationMs: null,
        });
        await paseo.agents.ref(agentId).reload();
        await bridge
          .getHostRuntimeStore()
          .prepareAgentTimeline(pane.serverId, agentId);
        toast.show(t("workspace.tabs.toasts.reloadedAgent"), {
          variant: "success",
        });
      }),
    onCloseTab: onClose,
    onCloseTabsBefore: (id) => onCloseRelated(id, "before"),
    onCloseTabsAfter: (id) => onCloseRelated(id, "after"),
    onCloseOtherTabs: (id) => onCloseRelated(id, "others"),
  });
  if (
    pane.target.kind === "browser" &&
    !pane.followedBy &&
    !pane.privateTarget &&
    !tabIsOnAnotherDevice(pane) &&
    sync.status === "ready"
  ) {
    const { browserId } = pane.target;
    const store = browserTabBridge(bridge)?.useBrowserStore;
    const page = store?.getState().browsersById[browserId];
    entries.push({
      kind: "item",
      key: "send-browser-to-mobile",
      label: "同步此网页链接",
      icon: "smartphone",
      disabled: !page || !mobilePageUrl(page.url),
      testID: `${testID}-send-browser-to-mobile`,
      onSelect: () =>
        run(async () => {
          const current = store?.getState().browsersById[browserId];
          const url = current && mobilePageUrl(current.url);
          if (!url) throw new Error("此网页没有可用的 HTTP 或 HTTPS 链接。");
          const title = current.title.trim() || url;
          editBoard(pane.serverId, (board) => ({
            ...board,
            panes: board.panes.map((item) =>
              item.id === pane.id ? { ...item, sharedUrl: url, title } : item,
            ),
          }));
          toast.show("网页链接已加入共享 Deck。", { variant: "success" });
        }),
    });
  }
  if (
    pane.target.kind === "file" &&
    !pane.target.preview &&
    isPreviewablePath(pane.target.path)
  ) {
    const path = previewRelativePath(
      pane.target.path,
      directory?.workspaces.find(({ id }) => id === pane.workspaceId)
        ?.workspaceDirectory,
    );
    entries.push({
      kind: "item",
      key: "open-html-in-browser",
      label: "在浏览器中打开",
      icon: "globe",
      testID: `${testID}-open-html-in-browser`,
      onSelect: () => {
        if (!path) return toast.error("此文件不在工作区目录内。");
        onOpen(pane.id, { kind: "file", path, preview: true });
      },
    });
  }
  if (pane.followedBy)
    entries.push({
      kind: "item",
      key: "hide-in-deck",
      label: "在 Deck 隐藏",
      icon: "x",
      testID: testID + "-hide-in-deck",
      onSelect: () => onRemoveOnly(pane.id),
    });
  entries.push({ kind: "separator", key: "archive-separator" });
  if (pane.target.kind === "agent") {
    const agentId = pane.target.agentId;
    if (!pane.followedBy && deckSettings.agentTabCloseAction === "archive") {
      entries.push({
        kind: "item",
        key: "remove-from-deck",
        label: "仅从 Deck 移除",
        icon: "x",
        testID: `${testID}-remove-from-deck`,
        onSelect: () => onRemoveOnly(pane.id),
      });
    }
    entries.push({
      kind: "item",
      key: "archive-agent",
      label: "归档 Agent",
      icon: "archive",
      destructive: true,
      disabled: !directory?.agents.some((agent) => agent.id === agentId),
      testID: `${testID}-archive-agent`,
      onSelect: () => run(() => onArchive(agentId)),
    });
  } else if (pane.target.kind === "terminal") {
    const terminalId = pane.target.terminalId;
    if (!pane.followedBy && deckSettings.terminalTabCloseAction === "kill") {
      entries.push({
        kind: "item",
        key: "remove-from-deck",
        label: "仅从 Deck 移除",
        icon: "x",
        testID: `${testID}-remove-from-deck`,
        onSelect: () => onRemoveOnly(pane.id),
      });
    }
    entries.push({
      kind: "item",
      key: "close-terminal",
      label: "关闭终端",
      icon: "circle-stop",
      destructive: true,
      disabled: !directory?.terminals.some((item) => item.id === terminalId),
      testID: `${testID}-close-terminal`,
      onSelect: () => run(() => onCloseTerminal(terminalId)),
    });
  }
  entries.push({
    kind: "item",
    key: "archive-workspace",
    label: "归档 workspace",
    icon: "archive",
    destructive: true,
    testID: `${testID}-archive-workspace`,
    onSelect: () => run(() => onArchiveWorkspace(pane.id)),
  });
  const renameTarget =
    pane.target.kind === "agent"
      ? { kind: "agent", id: pane.target.agentId, currentTitle: title }
      : pane.target.kind === "terminal"
        ? { kind: "terminal", id: pane.target.terminalId, currentTitle: title }
        : null;

  return (
    <>
      <bridge.MenuRoot open={open} onOpenChange={setOpen} compactMode="sheet">
        {children}
        <bridge.MenuSurface
          testID={testID}
          align="start"
          width={240}
          maxHeight={440}
          scrollable
          sheetTitle={title}
          pages={openWith.pages}
        >
          {entries.map((entry) => {
            if (entry.kind === "separator")
              return <bridge.MenuSeparator key={entry.key} />;
            if (entry.kind === "file-panel-open-with")
              return <Fragment key={entry.key}>{openWith.trigger}</Fragment>;
            if (entry.kind !== "item") return null;
            return (
              <bridge.MenuItem
                key={entry.key}
                testID={entry.testID}
                disabled={entry.disabled}
                destructive={entry.destructive}
                tooltip={entry.tooltip}
                onSelect={entry.onSelect}
                leading={
                  <Icon
                    name={icons[entry.icon as keyof typeof icons] ?? "Circle"}
                    size={16}
                    color={
                      entry.destructive
                        ? theme.colors.statusDanger
                        : theme.colors.foregroundMuted
                    }
                  />
                }
                trailing={
                  entry.hint ? (
                    <Text
                      style={{
                        fontSize: 12,
                        color: theme.colors.foregroundMuted,
                      }}
                    >
                      {entry.hint}
                    </Text>
                  ) : undefined
                }
              >
                {entry.label}
              </bridge.MenuItem>
            );
          })}
        </bridge.MenuSurface>
      </bridge.MenuRoot>
      <bridge.WorkspaceTabRenameModal
        renamingTab={renaming ? renameTarget : null}
        onClose={() => setRenaming(false)}
        onSubmit={async (value: string) => {
          if (!client)
            throw new Error(t("workspace.terminal.hostDisconnected"));
          if (!renameTarget) return;
          if (renameTarget.kind === "terminal") {
            const result = await client.renameTerminal({
              terminalId: renameTarget.id,
              title: value.trim(),
            });
            if (!result.success)
              throw new Error(result.error ?? "Failed to rename terminal");
            void bridge.queryClient.invalidateQueries({
              queryKey: ["terminals", pane.serverId],
            });
          } else {
            await client.updateAgent(renameTarget.id, { name: value.trim() });
            void bridge.queryClient.invalidateQueries({
              queryKey: ["sidebarAgentsList", pane.serverId],
            });
            void bridge.queryClient.invalidateQueries({
              queryKey: ["allAgents", pane.serverId],
            });
          }
          await onResourceChanged();
        }}
      />
    </>
  );
}

export function TabMenuTrigger({
  bridge,
  tabId,
  children,
  ...props
}: {
  bridge: NativeBridge;
  tabId: string;
  children: ReactNode;
} & Omit<PressableProps, "children">) {
  const menu = bridge.useMenuContext("SplitTabContextMenu");
  useEffect(
    () =>
      onTabContextMenuKeys(
        tabId,
        (rect) => {
          menu.setAnchorRect(rect);
          menu.setOpen(true);
        },
        menu.open ? () => menu.setOpen(false) : undefined,
      ),
    [tabId, menu.open, menu.setAnchorRect, menu.setOpen],
  );
  return (
    <bridge.ContextMenuTrigger {...props}>{children}</bridge.ContextMenuTrigger>
  );
}
