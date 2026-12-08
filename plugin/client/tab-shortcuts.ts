import * as PluginClient from "@getpaseo/plugin/client";
import type { PluginClientContext } from "@getpaseo/plugin/client";

const scopeName = "board-tabs";
const nextTabAction = "tab.next";
const previousTabAction = "tab.previous";

// Paseo 0.20 added these APIs. Older hosts use Deck's legacy keyboard bindings.
type ShortcutClient = PluginClientContext & {
  addAction?(action: { id: string; title: string; context: "global" }): void;
  addKeybinding?(binding: {
    action: string;
    combo: string;
    when: { scope: string };
  }): void;
};

const { useActionScope, useActionHandler } =
  PluginClient as typeof PluginClient & {
    useActionScope?(name: string, options: { active: boolean }): unknown;
    useActionHandler?(
      action: string,
      handler: () => void,
      options: { scope: unknown },
    ): void;
  };

export function registerDeckTabShortcuts(context: PluginClientContext): void {
  const client = context as ShortcutClient;
  if (!client.addAction || !client.addKeybinding) return;

  client.addAction({
    id: nextTabAction,
    title: "下一个 Deck 标签",
    context: "global",
  });
  client.addAction({
    id: previousTabAction,
    title: "上一个 Deck 标签",
    context: "global",
  });
  client.addKeybinding({
    action: nextTabAction,
    combo: "Ctrl+Tab",
    when: { scope: scopeName },
  });
  client.addKeybinding({
    action: previousTabAction,
    combo: "Ctrl+Shift+Tab",
    when: { scope: scopeName },
  });
}

type DeckTabShortcutsProps = {
  active: boolean;
  pickerOpen: boolean;
  onCycleTab(direction: -1 | 1): void;
};

export const DeckTabShortcuts: (props: DeckTabShortcutsProps) => null =
  useActionScope && useActionHandler
    ? function DeckTabShortcuts({ active, pickerOpen, onCycleTab }) {
        const scope = useActionScope(scopeName, { active });
        // Keep the keys in Deck while its picker is open.
        const cycle = (direction: -1 | 1) => () => {
          if (!pickerOpen) onCycleTab(direction);
        };
        useActionHandler(nextTabAction, cycle(1), { scope });
        useActionHandler(previousTabAction, cycle(-1), { scope });
        return null;
      }
    : () => null;
