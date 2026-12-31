import type {
  PluginClientContext,
  PluginScreenProps,
  PluginSidebarItemProps,
  PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { useEffect } from "react";
import { SplitBoard } from "./client/board";
import { DeckSidebarItem } from "./client/sidebar-item";
import { DeckIcon } from "./client/deck-icon";
import {
  disposeNativeComposerSync,
  disposeNativeMobileSheetLayout,
  disposeNativeSubagentNavigation,
  installNativePluginListIcon,
  usesMobileDeck,
} from "./client/web";
import { bridgeInfoRpc } from "./shared/bridge";
import { installNativeDeckEntries } from "./client/native-entry";
import { MobileDeck } from "./client/mobile/screen";
import { registerDeckTabShortcuts } from "./client/tab-shortcuts";
import { installDeckBoardSync } from "./client/board-state";
import { installDeckSettingsSync } from "./client/settings-state";
import { DeckSettingsContent } from "./client/settings-screen";

const DECK_SETTINGS_SCREEN_ID = "deck-settings";

function DeckScreen(
  props: PluginScreenProps & { onOpenSettings?: () => void },
) {
  return usesMobileDeck(props.layout) ? (
    <MobileDeck {...props} />
  ) : (
    <SplitBoard {...props} />
  );
}

export default function contribute(client: PluginClientContext) {
  const sync = installDeckBoardSync(client);
  const settingsSync = installDeckSettingsSync(client);
  const hasNativeSettingsScreen =
    typeof client.addSettingsScreen === "function";
  const openDeckSettings =
    hasNativeSettingsScreen && typeof client.openSettings === "function"
      ? () => client.openSettings(DECK_SETTINGS_SCREEN_ID)
      : undefined;
  function DeckOnHost(props: PluginScreenProps) {
    useEffect(() => {
      settingsSync.connect(props.host.id);
      sync.connect(props.host.id);
    }, [props.host.id]);
    return <DeckScreen {...props} onOpenSettings={openDeckSettings} />;
  }
  function SidebarOnHost(props: PluginSidebarItemProps) {
    useEffect(() => {
      settingsSync.connect(props.host.id);
      // The native workspace badge can be hidden independently of the action.
      nativeEntries.connect(props.host.id);
      sync.connect(props.host.id);
    }, [props.host.id]);
    return <DeckSidebarItem {...props} />;
  }
  function SettingsOnHost(props: PluginSurfaceProps) {
    useEffect(() => {
      settingsSync.connect(props.host.id);
      sync.connect(props.host.id);
    }, [props.host.id]);
    return <DeckSettingsContent {...props} />;
  }
  const removePluginListIcon = installNativePluginListIcon(() => {
    if (typeof client.rpc !== "function") {
      return Promise.reject(new Error("RPC unavailable"));
    }
    return client.rpc(bridgeInfoRpc, {});
  });
  registerDeckTabShortcuts(client);
  client.addScreen({
    id: "main",
    // Paseo requires a non-empty title; leave the header label visually empty.
    title: "\u200B",
    Component: DeckOnHost,
  });
  client.addSidebarHeaderItem({
    id: "main",
    title: "Paseo Deck",
    Component: SidebarOnHost,
  });
  if (hasNativeSettingsScreen) {
    client.addSettingsScreen({
      id: DECK_SETTINGS_SCREEN_ID,
      title: "Paseo Deck",
      icon: DeckIcon,
      Component: SettingsOnHost,
    });
  }
  client.addCommandCenterItem({
    id: "open-deck",
    title: "打开 Paseo Deck",
    icon: DeckIcon,
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: "main" });
    },
  });
  client.addCommandCenterItem({
    id: "open-deck-settings",
    title: "Paseo Deck 设置",
    icon: DeckIcon,
    context: "global",
    onSelect({ openScreen, openSettings }) {
      if (hasNativeSettingsScreen && typeof openSettings === "function")
        openSettings(DECK_SETTINGS_SCREEN_ID);
      else
        openScreen({
          screenId: "main",
          params: { settings: String(Date.now()) },
        });
    },
  });
  const nativeEntries = installNativeDeckEntries(
    client,
    sync.connect,
    settingsSync.connect,
  );
  return () => {
    removePluginListIcon();
    nativeEntries.dispose();
    sync.dispose();
    settingsSync.dispose();
    disposeNativeSubagentNavigation();
    disposeNativeMobileSheetLayout();
    disposeNativeComposerSync();
  };
}
