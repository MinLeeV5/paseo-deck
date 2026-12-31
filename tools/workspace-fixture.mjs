export const pane = (id, workspaceId = "w") => ({
  id,
  serverId: "host",
  workspaceId,
  workspaceName: workspaceId,
  title: id,
  target: { kind: "agent", agentId: id },
});
export const entries = (...ids) =>
  ids.map((id) => ({
    id: "entry-" + id,
    sourceIds: ["source-" + id],
    pane: pane(id),
  }));
export const join = {
  workspaceId: "w",
  name: "订单",
  deviceId: "desk",
  bindingId: "bind-1",
  groupId: "right",
  focus: "group-main",
  moveExisting: false,
  entries: entries("a", "b", "c", "d"),
  focusedEntry: "entry-b",
};
export const stamp = { deviceId: "desk", bindingId: "bind-1", epoch: 1 };
