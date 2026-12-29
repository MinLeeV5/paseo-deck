import assert from "node:assert/strict";
import test from "node:test";
import {
  cardDetails,
  cardForPane,
  paneIdentity,
} from "../plugin/client/mobile/data.ts";
import { sameAgentDirectoryEntry } from "../plugin/client/agent-picker.ts";
import { providerIconFor } from "../plugin/client/provider-icons.ts";

const workspace = {
  id: "ws",
  title: "  移动端优化  ",
  name: "main",
  projectId: "app",
  projectDisplayName: "App",
  projectCustomIconRevision: "old",
};
const agent = {
  id: "agent",
  provider: "codex",
  pendingPermissions: [],
  status: "running",
};
const directory = {
  agents: [agent],
  projects: [
    {
      projectId: "app",
      projectCustomName: "Deck",
      projectCustomIconRevision: "new",
    },
  ],
  workspaces: [workspace],
  terminals: [],
};
const pane = {
  workspaceId: "ws",
  workspaceName: "App / main",
  target: { kind: "agent", agentId: "agent" },
  title: "Review",
};
const card = cardForPane(pane, undefined);

test("a saved mobile card uses the latest project icon, workspace title and provider", () => {
  const details = cardDetails(card, directory);
  assert.equal(card.workspaceName, "main");
  assert.equal(details.workspaceName, "移动端优化");
  assert.equal(details.projectName, "Deck");
  assert.equal(details.revision, "new");
  assert.equal(details.detail, "codex");
  assert.ok(providerIconFor(details.detail).svg);
  assert.equal(
    sameAgentDirectoryEntry(agent, { ...agent, provider: "claude" }),
    false,
  );
});

test("status follows the card's own agent and permission requests take priority", () => {
  const state = (change) =>
    cardDetails(card, {
      ...directory,
      agents: [
        { ...agent, id: "other", status: "error" },
        { ...agent, ...change },
      ],
    }).activity;
  assert.equal(state({}).status, "running");
  assert.equal(
    state({ pendingPermissions: [{ id: 1 }] }).status,
    "needs_input",
  );
  assert.equal(state({ status: "error" }).status, "failed");
  assert.equal(state({ status: "idle" }).status, null);
  assert.equal(
    state({ status: "idle", backgroundWork: { count: 1 } }).group,
    "background",
  );
});

test("non-agent resources share project and workspace identity without a chat status", () => {
  const file = { ...pane, target: { kind: "file", path: "guide.md" } };
  const details = cardDetails(cardForPane(file, directory), directory);
  const unavailable = paneIdentity(
    { ...pane, target: { kind: "working_diff" } },
    directory,
  );
  assert.equal(details.activity, undefined);
  assert.equal(details.target.kind, "file");
  assert.equal(details.workspaceName, unavailable.workspaceName);
  assert.equal(details.revision, unavailable.revision);
  assert.equal(details.projectName, unavailable.projectName);
});
