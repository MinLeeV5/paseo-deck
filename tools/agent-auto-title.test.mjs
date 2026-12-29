import test from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_AUTO_TITLE,
  registerAgentAutoTitles,
} from "../plugin/server/agent-auto-title.ts";
import { generateAgentTitle } from "../plugin/server/agent-title-model.ts";

const message = (type, text, turnId = "one") => ({
  item: { type, text },
  turnId,
});

function fixture(t) {
  const hooks = new Map();
  const agent = {
    id: "agent",
    workspaceId: "workspace",
    title: "帮我看看",
    lastUserMessageAt: "2026-12-29T08:00:00Z",
    status: "idle",
    metadata: {},
  };
  const state = {
    agent,
    enabled: true,
    joined: true,
    supported: true,
    entries: [
      message("user_message", "帮我看看\n订单导出超时"),
      message("reasoning", "private"),
      message("tool_call", "private"),
      message("assistant_message", "已定位到导出接口。"),
    ],
    generations: [],
    writes: [],
    reads: [],
    title: "修复订单导出超时",
  };
  const ref = {
    address: { serverId: "host" },
    timeline: {
      async refetch(options) {
        state.reads.push(options);
        return {
          agentId: agent.id,
          agent: structuredClone(agent),
          entries: options.direction === "after" ? state.head : state.entries,
          hasOlder: !!state.head && options.direction === "tail",
        };
      },
    },
    async refresh() {
      return { agent: structuredClone(agent) };
    },
    async setMetadata(values) {
      Object.assign(agent.metadata, values);
    },
  };
  const client = {
    getLastServerInfoMessage: () => ({
      serverId: "host",
      features: { toolPolicyEvaluation: state.supported },
    }),
    async updateAgent(id, { name }) {
      state.writes.push({ id, name });
      agent.title = name;
    },
    async listAgentTimelinePrompts() {
      return { prompts: [{ preview: "继续检查导出问题" }] };
    },
  };
  state.dispose = registerAgentAutoTitles(
    {
      addHook(name, handler) {
        hooks.set(name, handler);
        return () => hooks.delete(name);
      },
      handle(contract, handler) {
        hooks.set(contract.name, handler);
      },
    },
    async () => ({
      status: "ready",
      values: { autoCorrectAgentTitles: state.enabled },
    }),
    async () => ({
      status: "ready",
      values: {
        board: {
          panes: state.joined
            ? [
                {
                  workspaceId: "workspace",
                  target: { kind: "agent", agentId: "agent" },
                },
              ]
            : [],
        },
      },
    }),
    (run) => run(client),
    async (_paseo, _client, snapshot, messages) => {
      state.generations.push({ title: snapshot.title, messages });
      await state.during?.();
      return state.title;
    },
  );
  t.after(state.dispose);
  const context = {
    paseo: { agents: { ref: () => ref } },
    signal: new AbortController().signal,
  };
  state.finish = (turnId = "one", kind = "completed") =>
    hooks.get("agent.turn.after")(
      { agent, turnId, outcome: { kind } },
      context,
    );
  state.start = () => hooks.get("agent.turn.before")({ agent }, context);
  state.local = () => {
    const controller = new AbortController();
    hooks.get("board.local-agent-titles")(
      { agentIds: [agent.id] },
      { signal: controller.signal },
    );
    return () => controller.abort();
  };
  return state;
}

test("off, unjoined, background, subagent and unsuccessful turns never read history", async (t) => {
  const f = fixture(t);
  f.enabled = false;
  await f.finish();
  f.enabled = true;
  f.joined = false;
  await f.finish();
  f.joined = true;
  await f.finish("one", "failed");
  await f.finish("one", "canceled");
  f.agent.background = true;
  await f.finish();
  f.agent.background = false;
  f.agent.parentAgentId = "parent";
  await f.finish();
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.generations, []);
});

test("corrects provisional titles once per turn and stops following manual names", async (t) => {
  const f = fixture(t);
  await Promise.all([f.finish(), f.finish()]);
  await f.finish();
  assert.deepEqual(f.generations, [
    {
      title: "帮我看看",
      messages: [
        "User: 帮我看看\n订单导出超时",
        "Assistant: 已定位到导出接口。",
      ],
    },
  ]);
  assert.deepEqual(f.writes, [{ id: "agent", name: f.title }]);
  assert.deepEqual(f.agent.metadata[AGENT_AUTO_TITLE], {
    title: f.title,
    turnKey: "one",
  });
  f.entries.push(message("user_message", "改为支持分页导出", "two"));
  f.title = "支持订单分页导出";
  await f.finish("two");
  assert.equal(f.agent.title, f.title);
  f.agent.title = "手动标题";
  f.entries.push(message("user_message", "继续", "three"));
  await f.finish("three");
  assert.equal(f.agent.title, "手动标题");
  assert.equal(f.generations.length, 2);
});

test("turns without IDs are deduplicated by message time and unchanged titles are not rewritten", async (t) => {
  const f = fixture(t);
  f.entries = [message("user_message", f.agent.title, null)];
  f.title = f.agent.title;
  await f.finish(null);
  await f.finish(null);
  assert.equal(f.generations.length, 1);
  assert.deepEqual(f.writes, []);
  f.agent.lastUserMessageAt = "later";
  await f.finish(null);
  assert.equal(f.generations.length, 2);
});

test("provider failures keep the original name and conversation text out of logs", async (t) => {
  const f = fixture(t);
  const warn = t.mock.method(console, "warn", () => {});
  f.during = () => {
    throw new Error("private transcript");
  };
  await f.finish();
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.agent.metadata, {});
  assert.equal(warn.mock.calls.length, 1);
  assert.doesNotMatch(warn.mock.calls[0].arguments.join(" "), /private/);
});

test("preserves existing names and skips stale, archived or unsupported sessions", async (t) => {
  const f = fixture(t);
  f.agent.title = "已经命名";
  await f.finish();
  f.agent.title = null;
  await f.finish("stale");
  f.agent.archivedAt = "today";
  await f.finish();
  f.agent.archivedAt = null;
  f.supported = false;
  await f.finish();
  assert.deepEqual(f.generations, []);
  f.supported = true;
  await f.finish();
  assert.equal(f.agent.title, f.title);
});

test("local membership lasts only until the independent client disconnects", async (t) => {
  const f = fixture(t);
  f.joined = false;
  const disconnect = f.local();
  f.during = disconnect;
  await f.finish();
  await f.finish();
  assert.equal(f.generations.length, 1);
  assert.deepEqual(f.writes, []);
});

test("long turns use a bounded first page and prompt previews, excluding tool data", async (t) => {
  const f = fixture(t);
  f.head = [message("user_message", "  帮我看看  \n详细描述")];
  f.entries = [
    message("tool_call", "private"),
    message("assistant_message", "好".repeat(4000)),
  ];
  await f.finish();
  assert.deepEqual(f.reads, [
    { direction: "tail", limit: 16 },
    { direction: "after", limit: 5 },
  ]);
  const [user, answer] = f.generations[0].messages;
  assert.equal(user, "User: 继续检查导出问题");
  assert.equal(answer, "Assistant: " + "好".repeat(1200));
});

test("drops late results after changes to the Agent, layout, settings or plugin", async (t) => {
  for (const change of [
    (f) => {
      f.enabled = false;
    },
    (f) => {
      f.joined = false;
    },
    (f) => {
      f.agent.title = "手动标题";
    },
    (f) => {
      f.agent.lastUserMessageAt = "later";
    },
    (f) => {
      f.agent.status = "running";
    },
    (f) => f.start(),
    (f) => f.dispose(),
  ]) {
    const f = fixture(t);
    f.during = () => change(f);
    await f.finish();
    assert.equal(f.generations.length, 1);
    assert.deepEqual(f.writes, []);
    assert.deepEqual(f.agent.metadata, {});
  }
});

test("Paseo selects the model and validates the response in a disposable background Agent", async () => {
  const candidate = {
    provider: "metadata",
    model: "small",
    thinkingOptionId: "low",
  };
  const metadataGeneration = {
    providers: [candidate],
    instructions: "Use Chinese.",
  };
  const calls = [],
    deleted = [];
  let response = '{"title":"  订单导出  "}';
  const runtime = {
    async resolveProviders({
      daemonConfig,
      currentSelection,
      providerSnapshotManager,
    }) {
      assert.deepEqual(daemonConfig, { metadataGeneration });
      assert.equal(currentSelection.provider, "original");
      assert.equal(
        (await providerSnapshotManager.listProviders())[0].provider,
        "metadata",
      );
      return daemonConfig.metadataGeneration.providers;
    },
    async generate({ providers, runner, manager, timeoutMs }) {
      assert.equal(
        (await manager.getProviderAvailability("metadata")).available,
        true,
      );
      return runner({ agentConfig: providers[0], timeoutMs });
    },
    async structuredResponse({ caller, prompt, schema }) {
      assert.match(prompt, /Use Chinese\./);
      assert.match(prompt, /订单导出超时/);
      return schema.parse(JSON.parse(await caller(prompt)));
    },
  };
  const generate = () =>
    generateAgentTitle(
      {
        config: {
          get: async () => ({
            config: { metadataGeneration, unrelated: "private" },
          }),
        },
        providers: {
          waitForReady: async () => ({
            entries: [{ provider: "metadata", enabled: true, status: "ready" }],
          }),
        },
        agents: {
          ref(id) {
            assert.equal(id, "helper");
            return {
              run: async () => ({ status: "idle", lastMessage: response }),
            };
          },
        },
      },
      {
        async createAgent(input) {
          calls.push(input);
          return { id: "helper" };
        },
        async deleteAgent(id) {
          deleted.push(id);
        },
      },
      {
        workspaceId: "w",
        cwd: "/project",
        provider: "original",
        model: "large",
        title: null,
      },
      ["User: 订单导出超时"],
      () => true,
      runtime,
    );
  assert.equal(await generate(), "订单导出");
  assert.equal(calls[0].background, true);
  assert.equal(calls[0].workspaceId, "w");
  assert.equal(calls[0].config.model, "small");
  assert.equal(calls[0].config.thinkingOptionId, "low");
  assert.deepEqual(calls[0].config.toolPolicy, {
    preapproved: [],
    unmatched: "deny",
  });
  for (const title of ["", "\n", "多行\n标题", "过".repeat(81)]) {
    response = JSON.stringify({ title });
    await assert.rejects(generate);
  }
  assert.deepEqual(deleted, Array(5).fill("helper"));
});
