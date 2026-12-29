import test from "node:test";
import assert from "node:assert/strict";
import {
  agentModels,
  providerEntries,
  preferredModel,
  agentRequest,
} from "../plugin/client/mobile/new-agent.ts";
import {
  workspaceTabAgents,
  workspaceTabIdentity,
} from "../plugin/client/mobile/data.ts";

const ready = {
  provider: "first",
  enabled: true,
  status: "ready",
  models: [
    { id: "hidden", isSelectable: false },
    { id: "vendor/small", label: "Small" },
    { id: "default", label: "Standard", isDefault: true },
  ],
};
const secondary = { ...ready, provider: "second", label: "Local" };
const models = agentModels([ready, secondary]);

test("wire snapshots expose the same choices as expanded workspace catalogs", () => {
  const entries = [
    { ...ready, enabled: false },
    { ...ready, status: "loading" },
    secondary,
  ];
  const compactSnapshot = {
    entries: entries.map((entry) => ({
      ...entry,
      models: entry.models.map((model) => ({ ...model, thinkingSet: 0 })),
    })),
    thinkingSets: [[]],
  };
  const wire = providerEntries({ entries: [], compactSnapshot });
  assert.equal(wire[1].status, "loading");
  assert.deepEqual(agentModels(wire), agentModels(entries));
  assert.equal(preferredModel(agentModels(wire)).value, "second/default");
  assert.deepEqual(providerEntries({ entries, compactSnapshot }), entries);
  assert.deepEqual(providerEntries({ entries: [] }), []);
});

test("workspace badges use the active Agent or the most recent visible Agent in each workspace", () => {
  const active = { id: "selected", workspaceId: "a", updatedAt: 1 };
  const newer = { ...active, id: "newer", updatedAt: 2 };
  const other = { ...newer, id: "other", workspaceId: "b" };
  const agents = [
    { ...other, id: "previous", updatedAt: 1 },
    other,
    active,
    newer,
    { ...other, id: "archived", archivedAt: 9, updatedAt: 8 },
    { ...other, id: "hidden", internal: true, updatedAt: 9 },
    { ...other, id: "worker", background: true, updatedAt: 10 },
  ];
  const selected = workspaceTabAgents(agents, "selected");
  assert.equal(selected.get("a"), active);
  assert.equal(selected.get("b"), other);
  assert.equal(workspaceTabAgents(agents).get("a"), newer);
  assert.equal(workspaceTabAgents([]).size, 0);
});

test("workspace icons keep the project and never borrow another workspace's badges", () => {
  const workspace = { id: "a", name: "main", title: "开发", projectId: "p" };
  const directory = {
    projects: [
      { projectId: "p", projectDisplayName: "Deck", projectIconRevision: "4" },
    ],
  };
  const agent = {
    id: "selected",
    workspaceId: "a",
    provider: "first",
    pendingPermissions: [{}],
  };
  const icon = workspaceTabIdentity(workspace, directory, agent);
  assert.equal(icon.workspaceName, "开发");
  assert.equal(icon.projectName, "Deck");
  assert.equal(icon.revision, "4");
  assert.equal(icon.target.kind, "agent");
  assert.equal(icon.detail, "first");
  assert.equal(icon.activity.status, "needs_input");
  const empty = workspaceTabIdentity(workspace, directory);
  assert.equal(empty.target, undefined);
  assert.equal(empty.activity, undefined);
  assert.equal(empty.detail, undefined);
  assert.deepEqual(
    workspaceTabIdentity(workspace, directory, { ...agent, workspaceId: "b" }),
    empty,
  );
});

test("the mobile creator offers only available, selectable provider models", () => {
  const entries = [
    { ...ready, enabled: false },
    { ...ready, status: "loading" },
    { ...ready, status: "unavailable" },
    { ...ready, status: "error" },
    { ...ready, models: undefined },
    secondary,
  ];
  const available = agentModels(entries);
  assert.deepEqual(
    available.map((m) => m.value),
    ["second/vendor/small", "second/default"],
  );
  assert.equal(available[0].providerLabel, "Local");
  assert.equal(preferredModel([]), undefined);
});

test("prefer the workspace agent's model, then a default under its provider", () => {
  assert.equal(
    preferredModel(models, { provider: "second", model: "vendor/small" }).value,
    "second/vendor/small",
  );
  assert.equal(
    preferredModel(models, { provider: "second", model: "old" }).value,
    "second/default",
  );
  assert.equal(preferredModel(models).value, "first/default");
});

test("a new Agent starts empty without copying permissions or sending a prompt", () => {
  const { options, idempotencyKey } = agentRequest(
    "one",
    "second/vendor/small",
    "   ",
  );
  assert.deepEqual(options, {
    config: { provider: "second/vendor/small" },
    idempotencyKey,
  });
  assert.equal(
    agentRequest("one", "first/default", "  我的任务 ").options.title,
    "我的任务",
  );
});

test("an interrupted submission reuses its request key only for the same form", () => {
  const first = agentRequest("one", "first/default", "title");
  assert.equal(
    agentRequest("one", "first/default", " title ", first).idempotencyKey,
    first.idempotencyKey,
  );
  for (const args of [
    ["two", "first/default", "title"],
    ["one", "second/default", "title"],
    ["one", "first/default", "other"],
  ])
    assert.notEqual(
      agentRequest(...args, first).idempotencyKey,
      first.idempotencyKey,
    );
});
