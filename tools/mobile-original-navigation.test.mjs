import assert from "node:assert/strict";
import test from "node:test";
import { scheduleOriginalNavigation } from "../plugin/client/mobile/original-navigation.ts";

function schedule(t, navigation, target) {
  let frame;
  const finished = [];
  globalThis.requestAnimationFrame = (callback) => {
    frame = callback;
    return 42;
  };
  globalThis.cancelAnimationFrame = (id) => {
    assert.equal(id, 42);
    frame = undefined;
  };
  t.after(() => {
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  const cancel = scheduleOriginalNavigation(
    navigation,
    "host-a",
    target,
    (error) => finished.push(error),
  );
  return { cancel, finished, advance: () => frame?.() };
}

for (const [method, target] of [
  ["openAgent", { agentId: "agent-a" }],
  ["openWorkspace", { workspaceId: "workspace-a" }],
]) {
  test(`${method} waits for the frame after dismissal and keeps the original host`, async (t) => {
    const calls = [];
    const navigation = {
      [method](input) {
        assert.equal(this, navigation);
        calls.push(input);
      },
    };
    const request = schedule(t, navigation, target);
    assert.deepEqual(calls, []);
    await request.advance();
    assert.deepEqual(calls, [{ serverId: "host-a", ...target }]);
    assert.deepEqual(request.finished, [undefined]);
  });
}

test("a synchronous host error becomes a Deck message", async (t) => {
  const request = schedule(
    t,
    {
      openAgent() {
        throw new Error("会话已归档");
      },
    },
    { agentId: "archived" },
  );
  await request.advance();
  assert.deepEqual(request.finished, ["无法打开原会话：会话已归档"]);
});

test("an asynchronous workspace rejection is handled", async (t) => {
  const request = schedule(
    t,
    {
      openWorkspace: () => Promise.reject("主机离线"),
    },
    { workspaceId: "offline" },
  );
  await request.advance();
  assert.deepEqual(request.finished, ["无法打开原工作区：主机离线"]);
});

test("a host that lost navigation support does not crash the next frame", async (t) => {
  const request = schedule(t, undefined, { workspaceId: "removed" });
  await request.advance();
  assert.match(request.finished[0], /当前客户端不支持/);
});

test("leaving Deck before the frame cancels navigation", async (t) => {
  const openWorkspace = t.mock.fn();
  const request = schedule(t, { openWorkspace }, { workspaceId: "w" });
  request.cancel();
  await request.advance();
  assert.equal(openWorkspace.mock.callCount(), 0);
  assert.deepEqual(request.finished, []);
});

test("a late failure cannot update an unmounted Deck", async (t) => {
  const pending = Promise.withResolvers();
  const request = schedule(
    t,
    { openAgent: () => pending.promise },
    { agentId: "a" },
  );
  const opened = request.advance();
  request.cancel();
  pending.reject(new Error("offline"));
  await opened;
  assert.deepEqual(request.finished, []);
});
