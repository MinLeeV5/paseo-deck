import test from "node:test";
import assert from "node:assert/strict";
import { pane } from "./workspace-fixture.mjs";
import { closeIntent } from "../plugin/client/workspace-close.ts";
test("a followed tab cannot inherit destructive close preferences", () => {
  const agent = { ...pane("a"), followedBy: "bind-1" };
  const terminal = { ...agent, target: { kind: "terminal", terminalId: "t" } };
  assert.equal(closeIntent(agent, "single", "archive"), "hide");
  assert.equal(closeIntent(terminal, "single", "kill"), "hide");
  assert.equal(closeIntent(pane("a"), "all", "archive"), "remove");
  assert.equal(closeIntent(pane("a"), "single", "archive"), "archive");
});
