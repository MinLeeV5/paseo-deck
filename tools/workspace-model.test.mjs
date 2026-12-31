import assert from "node:assert/strict";
import test from "node:test";
import * as m from "../plugin/shared/model.ts";
const binding = {
  id: "bind",
  workspaceId: "w",
  name: "workspace",
  epoch: 1,
  deviceId: "desktop",
  entries: [],
};
const pane = {
  id: "t",
  serverId: "host",
  workspaceId: "w",
  workspaceName: "workspace",
  title: "A",
  target: { kind: "agent", agentId: "a" },
};
const old = { ...m.addPane(m.emptyBoard, pane), version: 2, ratio: 0.7 };
test("old boards migrate only on read and keep layout", () => {
  const expected = { ...old, version: 3 };
  assert.deepEqual(m.restoreBoard(old), expected);
  assert.deepEqual(m.restoreBoard(expected), expected);
  assert.equal(m.boardSchema.safeParse(old).success, false);
  assert.equal(m.restoreBoard({ ...old, version: 4 }), null);
});
test("workspace identity preserves file position and device ownership", () => {
  const key = (target, d = "d") =>
    m.workspaceResourceKey({ ...pane, target }, d);
  assert.equal(
    key({ kind: "file", path: "p" }),
    key({ path: "p", kind: "file" }),
  );
  assert.notEqual(
    key({ kind: "file", path: "p" }),
    key({ path: "p", lineStart: 2, kind: "file" }),
  );
  assert.notEqual(
    key({ kind: "browser", browserId: "b" }),
    key({ kind: "browser", browserId: "b" }, "e"),
  );
});
test("strict membership validates empty bindings, owners and references", () => {
  const group = { ...m.emptyBoard.groups[0], binding };
  const bound = { ...m.emptyBoard, groups: [group] };
  assert.deepEqual(m.boardSchema.parse(bound), bound);
  for (const invalid of [
    { ...bound, groups: [group, { ...group, id: "g" }] },
    { ...bound, groups: [{ ...group, binding: { ...binding, epoch: 0 } }] },
    {
      ...bound,
      groups: [
        {
          ...group,
          binding: {
            ...binding,
            entries: [
              {
                id: "e",
                sourceIds: ["q"],
                hidden: false,
                target: pane.target,
                paneId: "missing",
              },
            ],
          },
        },
      ],
    },
    {
      ...bound,
      panes: [{ ...pane, followedBy: "unknown" }],
      groups: [{ ...group, tabIds: ["t"], activeTabId: "t" }],
    },
    {
      ...bound,
      panes: [{ ...pane, workspaceId: "else" }],
      groups: [{ ...group, tabIds: ["t"], activeTabId: "t" }],
    },
  ])
    assert.equal(m.boardSchema.safeParse(invalid).success, false);
});
