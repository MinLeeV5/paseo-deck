import test from "node:test";
import assert from "node:assert/strict";
import {
  installAgentPerformance,
  manyVisibleAgents,
} from "../plugin/client/agent-performance.ts";

test("count visible Agents, including inspector openers, not retained tabs", () => {
  const panes = Array.from({ length: 6 }, (_, index) => ({
    id: String(index),
    target: { kind: "agent" },
  }));
  const groups = panes.slice(0, 5).map(({ id }) => ({
    id,
    tabIds: [id],
    activeTabId: id,
  }));
  groups[0].tabIds.push("5");
  const board = { groups, panes };
  assert.equal(manyVisibleAgents(board, null), true);
  assert.equal(manyVisibleAgents(board, "0"), false);
  assert.equal(
    manyVisibleAgents({ groups: groups.slice(1), panes }, null),
    false,
  );
  const side = { id: "side", target: { kind: "plugin" }, openerTabId: "0" };
  panes.push(side);
  groups[0].tabIds.push(side.id);
  groups[0].activeTabId = side.id;
  assert.equal(manyVisibleAgents(board, null), false);
  side.presentation = "inspector";
  assert.equal(manyVisibleAgents(board, null), true);
});

test("only skip intermediate frames in a background stream, keeping the native text boundary", () => {
  let reduced = false;
  const phases = [];
  const original = (text, phase) => {
    phases.push(phase);
    return phase === "streaming" ? text.slice(0, 1) : text;
  };
  const module = {
    useRevealedText: original,
    visibleRevealedText({ target, revealed }, options) {
      assert.equal(revealed, target.length);
      assert.equal(options.streaming, true);
      return target.replace(/\u200d$/, "");
    },
  };
  const dispose = installAgentPerformance(
    () => module,
    () => reduced,
  );
  const text = "正在输出\u200d";
  assert.equal(module.useRevealedText(text, "streaming"), "正");
  reduced = true;
  assert.equal(module.useRevealedText(text, "streaming"), "正在输出");
  assert.equal(module.useRevealedText(text, "complete"), text);
  reduced = false;
  assert.equal(module.useRevealedText(text, "streaming"), "正");
  assert.deepEqual(phases, ["streaming", "complete", "complete", "streaming"]);
  dispose();
  assert.equal(module.useRevealedText, original);
});

test("missing and read-only exports remain untouched, cleanup respects other wrappers", () => {
  const original = () => "";
  const module = { useRevealedText: original };
  installAgentPerformance(() => module);
  assert.equal(module.useRevealedText, original);
  module.visibleRevealedText = original;
  const frozen = Object.freeze({ ...module });
  installAgentPerformance(() => frozen);
  assert.equal(frozen.useRevealedText, original);
  const dispose = installAgentPerformance(() => module);
  const other = () => "another plugin";
  module.useRevealedText = other;
  dispose();
  assert.equal(module.useRevealedText, other);
});

test("large pastes use the original plain text without parsing clipboard markup", () => {
  let conversions = 0;
  const convert = () => {
    conversions++;
    return "[link](example)";
  };
  const module = { convertLinkedPasteToMarkdown: convert };
  const dispose = installAgentPerformance(() => module);
  const paste = (text) =>
    module.convertLinkedPasteToMarkdown("<a>link</a>", text) ?? text;
  for (const text of [
    Array.from({ length: 1000 }, (_, i) => `  const n${i} = "测试👋";`).join(
      "\r\n",
    ),
    "a\n".repeat(199),
    "x".repeat(16384),
  ])
    assert.equal(paste(text), text);
  assert.equal(conversions, 0);
  assert.equal(paste("link"), "[link](example)");
  assert.equal(paste(""), "[link](example)");
  assert.equal(paste("a\n".repeat(198)), "[link](example)");
  assert.equal(conversions, 3);
  dispose();
  assert.equal(module.convertLinkedPasteToMarkdown, convert);
});

test("excess inline references stay plain while editing, sent rendering stays native", () => {
  const tokens = Array.from({ length: 1000 }, (_, start) => ({ start }));
  const read = (language) => language.tokens;
  const module = { readPromptTokens: read };
  const dispose = installAgentPerformance(() => module);
  const code = 'NSString *s = @"text";\n'.repeat(1000);
  const normal = tokens.slice(0, 10);
  assert.equal(
    module.readPromptTokens({ tokens: normal }, "small", "editing"),
    normal,
  );
  assert.deepEqual(
    module.readPromptTokens({ tokens }, code, "editing"),
    tokens.slice(0, 64),
  );
  assert.equal(module.readPromptTokens({ tokens }, code, "sent"), tokens);
  assert.equal(tokens.length, 1000);
  dispose();
  assert.equal(module.readPromptTokens, read);
});
