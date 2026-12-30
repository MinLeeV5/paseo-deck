import {
  openExternalUrl,
  useRpc,
  type PluginHostProps,
} from "@getpaseo/plugin/client";
import { copyText, useToast } from "@getpaseo/plugin/client/ui";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { mobilePageUrl, mobileScriptRpc } from "../../shared/mobile-deck";
import { OpenFileInBrowser } from "../file-preview";
import { isPreviewablePath } from "../../shared/file-preview";
import { pluginButtonIdentity } from "../../shared/toolbar";
import type { NativeBridge } from "../native-types";
import { directoryKey } from "../directory";
import type { PaseoWorkspace } from "../paseo-types";
import type { ButtonBehavior } from "../workspace-types";
import { useWorkspaceOpenTargets } from "../official-menus";
import { ExtensionBody } from "../workspace-actions";
import {
  readToolbarPreferences,
  subscribeToolbarPreferences,
  writeToolbarPreferences,
} from "../web";
import type { HomeItem } from "./home-model";
import { MenuRow } from "./menu-row";
import { MobileMessage, mobileStyles as s, type MobileTheme } from "./ui";

function message(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason);
}

export function WorkspaceScripts({
  workspace,
  theme,
  hostId,
  liveTerminalIds,
  onTerminal,
}: {
  workspace: PaseoWorkspace;
  theme: MobileTheme;
  hostId: string;
  liveTerminalIds: string[];
  onTerminal(id: string): void;
}) {
  const control = useRpc(mobileScriptRpc);
  const cache = useQueryClient();
  const toast = useToast();
  const [pending, setPending] = useState<string | null>(null);
  // A slow start must not pull the user back from a different tab.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = async (
    scriptName: string,
    action: "start" | "stop" | "restart",
  ) => {
    if (pending) return;
    setPending(scriptName);
    try {
      const result = await control({
        workspaceId: workspace.id,
        scriptName,
        action,
      });
      if (!mounted.current) return;
      if (result.terminalId) onTerminal(result.terminalId);
      else toast.show(action === "stop" ? "脚本已停止" : "脚本已启动");
    } catch (error) {
      toast.error(message(error));
    } finally {
      setPending(null);
      void cache.invalidateQueries({
        queryKey: ["deck-more-workspace", hostId, workspace.id],
      });
      void cache.invalidateQueries({ queryKey: directoryKey(hostId) });
    }
  };
  return (
    <>
      {workspace.scripts.map((script) => {
        const name = script.scriptName;
        const running = script.lifecycle === "running";
        const terminal =
          script.terminalId && liveTerminalIds.includes(script.terminalId)
            ? script.terminalId
            : null;
        const links = [
          ...new Set(
            [
              script.localProxyUrl,
              script.publicProxyUrl,
              script.proxyUrl,
            ].filter((url): url is string => !!url && !!mobilePageUrl(url)),
          ),
        ];
        return (
          <View
            key={name}
            style={{
              paddingVertical: 6,
              borderBottomWidth: 1,
              borderColor: theme.colors.border,
            }}
          >
            <Text
              style={[
                s.title,
                { color: theme.colors.foreground, paddingHorizontal: 10 },
              ]}
            >
              {name} ·{" "}
              {pending === name ? "处理中…" : running ? "运行中" : "已停止"}
            </Text>
            <MenuRow
              theme={theme}
              label={running ? "重新启动" : "启动脚本"}
              testID="mobile-script-start"
              icon={running ? "RotateCw" : "Play"}
              disabled={!!pending}
              onPress={() => void run(name, running ? "restart" : "start")}
            />
            {running && (
              <MenuRow
                theme={theme}
                label="停止脚本"
                icon="Square"
                testID="mobile-script-stop"
                disabled={!!pending}
                onPress={() => void run(name, "stop")}
              />
            )}
            {terminal && (
              <MenuRow
                theme={theme}
                label="查看终端"
                icon="Terminal"
                onPress={() => onTerminal(terminal)}
              />
            )}
            {links.map((url) => (
              <View key={url}>
                <MenuRow
                  theme={theme}
                  label="打开服务"
                  detail={url}
                  icon="ExternalLink"
                  onPress={() =>
                    void openExternalUrl(url).catch((e) =>
                      toast.error(message(e)),
                    )
                  }
                />
                {typeof copyText === "function" && (
                  <MenuRow
                    theme={theme}
                    label="复制地址"
                    icon="Copy"
                    onPress={() =>
                      void copyText(url).then(
                        () => toast.show("地址已复制"),
                        (e) => toast.error(message(e)),
                      )
                    }
                  />
                )}
              </View>
            ))}
          </View>
        );
      })}
    </>
  );
}

type ExternalProps = {
  theme: MobileTheme;
  workspace?: PaseoWorkspace;
  item?: HomeItem;
  workspaceId: string;
  serverId: string;
};

export function ExternalTargets({
  bridge,
  ...props
}: ExternalProps & { bridge?: NativeBridge }) {
  if (bridge && props.workspace)
    return (
      <QueryClientProvider client={bridge.queryClient}>
        <WebTargets {...props} bridge={bridge} workspace={props.workspace} />
      </QueryClientProvider>
    );
  return <DeviceTargets {...props} />;
}

function WebTargets({
  bridge,
  workspaceId,
  serverId,
  item,
  workspace,
  theme,
}: ExternalProps & { bridge: NativeBridge; workspace: PaseoWorkspace }) {
  const target = item?.pane.target;
  const { targets, preferredId, open, pending } = useWorkspaceOpenTargets(
    bridge,
    {
      serverId,
      cwd: workspace.workspaceDirectory ?? workspace.projectRootPath,
      projectId: workspace.projectId,
      activeFile: target?.kind === "file" ? target : null,
    },
  );
  return (
    <>
      {targets.map((t) => (
        <MenuRow
          key={t.id}
          theme={theme}
          icon="ExternalLink"
          label={`在 ${t.label} 中打开`}
          selected={t.id === preferredId}
          disabled={pending !== null}
          onPress={() => void open(t)}
        />
      ))}
      <DeviceTargets
        {...{ item, workspace, theme, workspaceId, serverId }}
        hasTargets={targets.length > 0}
      />
    </>
  );
}

function DeviceTargets({
  theme,
  workspaceId,
  workspace,
  item,
  hasTargets,
}: ExternalProps & { hasTargets?: boolean }) {
  const toast = useToast();

  const target = item?.card?.target;
  const file = target?.kind === "file" ? target.path : undefined;
  const previewable = !!file && isPreviewablePath(file);
  const open = async (url?: string) => {
    try {
      const href = url && mobilePageUrl(url);
      if (!href) throw new Error("此地址无法在浏览器中打开。");
      await openExternalUrl(href);
    } catch (reason) {
      toast.error(message(reason));
    }
  };
  const remote = workspace?.gitRuntime?.remoteUrl
    ?.replace(/^git@([^:]+):/, "https://$1/")
    .replace(/\.git\/?$/, "");
  const pr = workspace?.githubRuntime?.pullRequest?.url;
  const links = [
    {
      label: "在浏览器中打开",
      url: target?.kind === "browser" ? target.url : undefined,
    },
    { label: "打开合并请求", url: pr },
    { label: "打开代码仓库", url: hasTargets ? undefined : remote },
  ].filter((link) => link.url && mobilePageUrl(link.url));
  const path = workspace?.workspaceDirectory ?? workspace?.projectRootPath;
  const location = path && file ? path.replace(/\/$/, "") + "/" + file : path;
  return (
    <>
      {previewable && (
        <OpenFileInBrowser
          workspaceId={workspaceId}
          path={file}
          theme={theme}
        />
      )}
      {links.map(({ label, url }) => (
        <MenuRow
          key={label}
          theme={theme}
          label={label}
          detail={url}
          icon="ExternalLink"
          onPress={() => void open(url)}
        />
      ))}
      {location && typeof copyText === "function" && (
        <MenuRow
          theme={theme}
          label={file ? "复制文件路径" : "复制工作区路径"}
          icon="Copy"
          detail={location}
          onPress={() =>
            void copyText(location).then(
              () => toast.show("路径已复制"),
              (e) => toast.error(message(e)),
            )
          }
        />
      )}
      {!hasTargets && !links.length && !previewable && (
        <MobileMessage
          theme={theme}
          text="当前没有可在手机浏览器打开的链接。桌面编辑器需在电脑端使用。"
        />
      )}
    </>
  );
}

// Only the Web runtime exposes other plugins' registered header buttons.
// Resolve the exact host and workspace again on each render, including nested actions.
export function WorkspacePlugins({
  bridge,
  host,
  theme,
  item,
  workspaceId,
  close,
}: Pick<PluginHostProps, "theme" | "host"> & {
  bridge: NativeBridge;
  item?: HomeItem;
  workspaceId: string;
  close(): void;
}) {
  const store = bridge.pluginButtonStore;
  const buttons = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const prefs = useSyncExternalStore(subscribeToolbarPreferences, () =>
    readToolbarPreferences(host.id),
  );
  const entries = buttons.filter(
    (e) =>
      e.installation.serverId === host.id &&
      e.placement === "header" &&
      e.button.visible &&
      e.context.workspaceId === workspaceId &&
      (!e.context.agentId ||
        (item?.pane.target.kind === "agent" &&
          item.pane.target.agentId === e.context.agentId)),
  );
  const toast = useToast();
  const [pins, setPins] = useState(false);
  const [selection, setSelection] = useState<{
    key: number;
    path: string[];
  } | null>(null);
  const pinned = prefs.pinned ?? entries.slice(0, 3).map(pluginButtonIdentity);
  const save = (next: string[] | null) => {
    try {
      writeToolbarPreferences(host.id, next);
    } catch {
      toast.error("无法保存按钮设置。");
    }
  };
  if (pins)
    return (
      <>
        <MenuRow
          theme={theme}
          icon="ChevronLeft"
          label="返回插件"
          onPress={() => setPins(false)}
        />
        <MobileMessage
          theme={theme}
          text="设置当前客户端在宽屏 Tab 栏显示的插件按钮。"
        />
        {entries.map((e) => {
          const id = pluginButtonIdentity(e),
            selected = pinned.includes(id);
          return (
            <MenuRow
              theme={theme}
              key={e.key}
              icon="Pin"
              label={e.button.title}
              selected={selected}
              onPress={() =>
                save(
                  selected ? pinned.filter((x) => x !== id) : [...pinned, id],
                )
              }
            />
          );
        })}
        <MenuRow
          theme={theme}
          label="恢复默认"
          icon="RotateCcw"
          onPress={() => save(null)}
        />
      </>
    );
  const entry = entries.find((e) => e.key === selection?.key);
  const run = async (key: number, path: string[]) => {
    try {
      await store.run(key, path);
      close();
    } catch (error) {
      toast.error(message(error));
    }
  };
  if (entry && selection) {
    const { key, path } = selection;
    let behavior: ButtonBehavior | undefined = entry.button.behavior;
    for (const id of path) {
      if (behavior?.kind !== "menu") {
        behavior = undefined;
        break;
      }
      const choice: (typeof behavior.items)[number] | undefined =
        behavior.items.find((i) => i.id === id);
      behavior =
        choice?.kind === "item" && choice.visible !== false && !choice.disabled
          ? choice.behavior
          : undefined;
    }
    return (
      <>
        <MenuRow
          theme={theme}
          label={entry.button.title}
          icon="ChevronLeft"
          onPress={() =>
            setSelection(path.length ? { key, path: path.slice(0, -1) } : null)
          }
        />
        {behavior?.kind === "popover" && (
          <ExtensionBody
            {...{ entry, behavior, path, bridge, theme, host, close }}
            pageId="deck-mobile"
            compact
            run={(p) => run(key, p)}
          />
        )}
        {behavior?.kind === "menu" &&
          behavior.items.map(
            (i) =>
              i.kind === "item" &&
              i.visible !== false && (
                <MenuRow
                  key={i.id}
                  label={i.title}
                  theme={theme}
                  icon="Puzzle"
                  disabled={
                    entry.pending || entry.button.disabled || i.disabled
                  }
                  sub={i.behavior.kind !== "action"}
                  onPress={() => {
                    const next = [...path, i.id];
                    if (i.behavior.kind === "action") void run(key, next);
                    else setSelection({ key, path: next });
                  }}
                />
              ),
          )}
      </>
    );
  }
  return (
    <>
      {entries.map((e) => (
        <MenuRow
          theme={theme}
          key={e.key}
          icon="Puzzle"
          label={e.button.title}
          disabled={e.pending || e.button.disabled}
          sub={e.button.behavior.kind !== "action"}
          onPress={() => {
            if (e.button.behavior.kind === "action") void run(e.key, []);
            else setSelection({ key: e.key, path: [] });
          }}
        />
      ))}
      {!entries.length && (
        <MobileMessage theme={theme} text="此工作区没有可用的插件按钮。" />
      )}
      <MenuRow
        theme={theme}
        label="按钮显示设置"
        icon="Settings2"
        sub
        onPress={() => setPins(true)}
      />
    </>
  );
}
