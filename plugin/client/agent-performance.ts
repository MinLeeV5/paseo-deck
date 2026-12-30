import { createContext, use } from "react";
import { groupInspector, type Board } from "../shared/model.ts";

export const ReduceTextAnimation = createContext(false);

// A maximized split or compact layout only shows one group. An inspector
// leaves the Agent that opened it visible beside the inspector.
export function manyVisibleAgents(board: Board, visibleGroup: string | null) {
  if (visibleGroup || board.groups.length < 5) return false;
  let count = 0;
  for (const group of board.groups) {
    const pane =
      groupInspector(board, group)?.opener ??
      board.panes.find((pane) => pane.id === group.activeTabId);
    if (pane?.target.kind === "agent" && ++count >= 5) return true;
  }
  return false;
}

type RevealText = (text: string, phase: string) => string;
type ConvertPaste = (html: string | null, text: string) => string | null;
type ReadTokens = (language: unknown, text: string, phase: string) => unknown[];

function largePaste(text: string) {
  if (text.length >= 16_384) return true;
  // Count line breaks without allocating an array of all lines.
  let lines = 1;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1))
    if (++lines >= 200) return true;
  return false;
}

export function installAgentPerformance(
  moduleFor: (name: string) => Record<string, unknown> | undefined,
  reduced = () => use(ReduceTextAnimation),
) {
  const cleanups: (() => void)[] = [];
  function wrap<T>(name: string, create: (original: T) => T) {
    const module = moduleFor(name);
    if (!module || !Object.getOwnPropertyDescriptor(module, name)?.writable)
      return;
    const original = module[name];
    if (typeof original !== "function") return;
    const wrapped = create(original as T);
    module[name] = wrapped;
    cleanups.push(() => {
      if (module[name] === wrapped) module[name] = original;
    });
  }

  const visibleText = moduleFor("visibleRevealedText")?.visibleRevealedText;
  if (typeof visibleText === "function" && typeof use === "function") {
    // React 19's use(context) does not add a stateful hook to existing host
    // components. Always run the original hook, including on focus changes,
    // so it cancels pending frames. Only skip interpolation between chunks.
    wrap<RevealText>("useRevealedText", (original) => (text, phase) => {
      const immediate = phase === "streaming" && reduced();
      const result = original(text, immediate ? "complete" : phase);
      return immediate
        ? visibleText(
            { target: result, revealed: result.length },
            { streaming: true },
          )
        : result;
    });
  }

  // The native composer calls this after processing files and images. A null
  // result tells it to insert the plain clipboard text in one undoable edit.
  wrap<ConvertPaste>(
    "convertLinkedPasteToMarkdown",
    (original) => (html, text) =>
      html && typeof text === "string" && largePaste(text)
        ? null
        : original(html, text),
  );

  // Each recognized file or command becomes a separate React node and a
  // document replacement. Keep excess matches as editable source text.
  wrap<ReadTokens>(
    "readPromptTokens",
    (original) => (language, text, phase) => {
      const tokens = original(language, text, phase);
      return phase === "editing" && Array.isArray(tokens) && tokens.length > 64
        ? tokens.slice(0, 64)
        : tokens;
    },
  );

  return () => cleanups.forEach((cleanup) => cleanup());
}
