import { createElement, Fragment, type ComponentType } from "react";

// Paseo 0.23 exposes a read-only badge slot. Its native hover menu supplies
// both IDs and unmounts itself on pointer exit. Keep the host menu intact.
type Row = { serverId: string; workspaceId: string };
type Action = ComponentType<Pick<Row, "workspaceId">>;
const registration = Symbol.for("paseo-deck.workspace-row");
type Menu = ((props: Row) => ReturnType<typeof createElement>) & {
  [registration]?: {
    original: ComponentType<Row>;
    actions: Map<string, Action>;
  };
};
export function installSidebarWorkspaceAction(
  module: Record<string, unknown>,
  hostId: string,
  action: Action,
) {
  const noop = () => {};
  if (
    !hostId ||
    typeof module.SidebarWorkspaceMenu !== "function" ||
    typeof module.SidebarWorkspaceArchiveButton !== "function"
  )
    return noop;
  let menu = module.SidebarWorkspaceMenu as Menu;
  if (!menu[registration]) {
    const original = menu;
    const actions = new Map<string, Action>();
    menu = (props: Row) => {
      const native = createElement(original, props);
      const Button = actions.get(props.serverId);
      return Button && props.workspaceId
        ? createElement(
            Fragment,
            null,
            createElement(Button, { workspaceId: props.workspaceId }),
            native,
          )
        : native;
    };
    menu[registration] = { original, actions };
    try {
      module.SidebarWorkspaceMenu = menu;
    } catch {
      return noop;
    }
  }
  const { original, actions } = menu[registration]!;
  actions.set(hostId, action);
  return () => {
    if (actions.get(hostId) !== action) return;
    actions.delete(hostId);
    if (!actions.size && module.SidebarWorkspaceMenu === menu)
      module.SidebarWorkspaceMenu = original;
  };
}
