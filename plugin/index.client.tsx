import type {
  PluginClientContext,
  PluginScreenProps,
  PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { useEffect } from "react";
import { SplitBoard } from "./client/board";
import { DeckSidebarItem } from "./client/sidebar-item";
import { DeckIcon } from "./client/deck-icon";
import {
  disposeNativeComposerSync,
  disposeNativeMobileSheetLayout,
  disposeNativeSubagentNavigation,
  usesMobileDeck,
} from "./client/web";
import { installNativeDeckEntries } from "./client/native-entry";
import { MobileDeck } from "./client/mobile/screen";
import { registerDeckTabShortcuts } from "./client/tab-shortcuts";
import { installDeckBoardSync } from "./client/board-state";

function DeckScreen(props: PluginScreenProps) {
  return usesMobileDeck(props.layout) ? (
    <MobileDeck {...props} />
  ) : (
    <SplitBoard {...props} />
  );
}

export default function contribute(client: PluginClientContext) {
  const sync = installDeckBoardSync(client);
  function DeckOnHost(props: PluginScreenProps) {
    useEffect(() => sync.connect(props.host.id), [props.host.id]);
    return <DeckScreen {...props} />;
  }
  function SidebarOnHost(props: PluginSidebarItemProps) {
    useEffect(() => sync.connect(props.host.id), [props.host.id]);
    return <DeckSidebarItem {...props} />;
  }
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
  client.addCommandCenterItem({
    id: "open-deck",
    title: "打开 Paseo Deck",
    icon: DeckIcon,
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: "main" });
    },
  });
  const removeNativeEntries = installNativeDeckEntries(client, sync.connect);
  return () => {
    removeNativeEntries();
    sync.dispose();
    disposeNativeSubagentNavigation();
    disposeNativeMobileSheetLayout();
    disposeNativeComposerSync();
  };
}
