import { test } from "node:test";
import assert from "node:assert/strict";
import { installSidebarWorkspaceAction } from "../plugin/client/sidebar-workspace.ts";

test("the native menu keeps its props and archive remains untouched, even across hosts and disposal", () => {
  const Menu = () => null,
    Archive = () => null;
  const module = {
    SidebarWorkspaceMenu: Menu,
    SidebarWorkspaceArchiveButton: Archive,
  };
  const a = () => null,
    b = () => null;
  const removeA = installSidebarWorkspaceAction(module, "a", a);
  const removeB = installSidebarWorkspaceAction(module, "b", b);
  const props = { serverId: "a", workspaceId: "order", onArchive: () => {} };
  const items = module.SidebarWorkspaceMenu(props).props.children;
  assert.equal(items[0].type, a);
  assert.equal(items[0].props.workspaceId, "order");
  assert.equal(items[1].type, Menu);
  assert.equal(items[1].props.onArchive, props.onArchive);
  assert.equal(module.SidebarWorkspaceArchiveButton, Archive);
  assert.equal(
    module.SidebarWorkspaceMenu({ ...props, serverId: "b" }).props.children[0]
      .type,
    b,
  );
  assert.equal(
    module.SidebarWorkspaceMenu({ ...props, serverId: "other" }).type,
    Menu,
  );
  removeA();
  assert.equal(module.SidebarWorkspaceMenu(props).type, Menu);
  removeB();
  assert.equal(module.SidebarWorkspaceMenu, Menu);
});
test("skip unavailable or read-only sidebar exports and never undo another plugin's changes", () => {
  const menu = () => null;
  for (const mod of [
    {},
    { SidebarWorkspaceMenu: menu },
    Object.freeze({
      SidebarWorkspaceMenu: menu,
      SidebarWorkspaceArchiveButton: menu,
    }),
  ]) {
    const old = mod.SidebarWorkspaceMenu;
    installSidebarWorkspaceAction(mod, "a", menu)();
    assert.equal(mod.SidebarWorkspaceMenu, old);
  }
  const mod = {
    SidebarWorkspaceMenu: menu,
    SidebarWorkspaceArchiveButton: menu,
  };
  const release = installSidebarWorkspaceAction(mod, "a", menu);
  const replacement = () => null;
  mod.SidebarWorkspaceMenu = replacement;
  release();
  assert.equal(mod.SidebarWorkspaceMenu, replacement);
});
