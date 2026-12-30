import { useEffect, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { resolvePreviewUrlRpc } from "../shared/file-preview";
import { MobileAction, MobileMessage, type MobileTheme } from "./mobile/ui";
import type { NativeBridge } from "./native-types";

type FileProps = { workspaceId: string; path: string; theme: MobileTheme };

export function OpenFileInBrowser({ workspaceId, path, theme }: FileProps) {
  const resolve = useRpc(resolvePreviewUrlRpc);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true);
    setError("");
    try {
      const { url } = await resolve({ workspaceId, path, lan: true });
      await openExternalUrl(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View>
      {error && <MobileMessage theme={theme} error text={error} />}
      <MobileAction
        theme={theme}
        testID="mobile-file-open-browser"
        label="在浏览器中打开"
        icon="ExternalLink"
        busy={busy}
        onPress={() => void open()}
      />
    </View>
  );
}

export function canEmbedFilePreview(bridge: NativeBridge) {
  return Boolean(
    bridge.getIsElectron?.() &&
      bridge.hasPanel("browser") &&
      bridge.createWorkspaceBrowser &&
      bridge.useBrowserStore,
  );
}

// The file is shared like any other workspace file. A browser for it belongs
// only to this mounted pane, not to the native workspace's list of open tabs.
export function FilePreview({
  bridge,
  serverId,
  workspaceId,
  path,
  visible,
  theme,
  children,
}: FileProps & {
  bridge: NativeBridge;
  serverId: string;
  visible: boolean;
  children(browserId: string): ReactNode;
}) {
  const resolve = useRpc(resolvePreviewUrlRpc);
  const embedded = canEmbedFilePreview(bridge);
  const preview = useQuery({
    queryKey: ["deck-file-preview", serverId, workspaceId, path],
    queryFn: () => resolve({ workspaceId, path }),
    enabled: embedded && visible,
    retry: false,
    gcTime: 0,
  });
  const url = preview.data?.url;
  const [browserId, setBrowserId] = useState<string>();
  useEffect(() => {
    if (!url || !bridge.createWorkspaceBrowser || !bridge.useBrowserStore)
      return;
    // Paseo routes loopback through the host proxy for remote workspaces.
    const { browserId } = bridge.createWorkspaceBrowser({ initialUrl: url });
    const store = bridge.useBrowserStore;
    setBrowserId(browserId);
    return () => store.getState().removeBrowser(browserId);
  }, [bridge, url]);
  if (!embedded)
    return (
      <View style={{ padding: 16, gap: 12 }}>
        <Text selectable style={{ color: theme.colors.foreground }}>
          {path}
        </Text>
        <OpenFileInBrowser
          theme={theme}
          workspaceId={workspaceId}
          path={path}
        />
      </View>
    );
  if (preview.error)
    return (
      <View style={{ padding: 16 }}>
        <MobileMessage theme={theme} error text={preview.error.message} />
        <MobileAction
          theme={theme}
          label="重试"
          onPress={() => void preview.refetch()}
        />
      </View>
    );
  return browserId ? (
    children(browserId)
  ) : (
    <MobileMessage theme={theme} text="正在打开预览…" />
  );
}
