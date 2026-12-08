import type {
  PluginClientContext,
  PluginScreenProps,
} from "@getpaseo/plugin/client";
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

function DeckScreen(props: PluginScreenProps) {
  return usesMobileDeck(props.layout) ? (
    <MobileDeck {...props} />
  ) : (
    <SplitBoard {...props} />
  );
}

export default function contribute(client: PluginClientContext) {
  registerDeckTabShortcuts(client);
  client.addScreen({
    id: "main",
    // Paseo requires a non-empty title; leave the header label visually empty.
    title: "\u200B",
    Component: DeckScreen,
  });
  client.addSidebarHeaderItem({
    id: "main",
    title: "Paseo Deck",
    Component: DeckSidebarItem,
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
  const removeNativeEntries = installNativeDeckEntries(client);
  return () => {
    removeNativeEntries();
    disposeNativeSubagentNavigation();
    disposeNativeMobileSheetLayout();
    disposeNativeComposerSync();
  };
}
