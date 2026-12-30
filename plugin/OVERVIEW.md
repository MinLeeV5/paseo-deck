# Paseo Deck

[English](OVERVIEW.md) · [简体中文](OVERVIEW.zh-CN.md)

**Agents, terminals, and files across workspaces, in one Paseo window.**

![Native conversations and files from two workspaces in Paseo Deck](https://raw.githubusercontent.com/MinLeeV5/paseo-deck/26ae82b6af241b3fdae6542288d87eb88d5b08b8/assets/workspace.png)

## 🧩 Native tools across workspaces

Open Paseo Deck from the sidebar or Command Center and use a split's `＋` to select a workspace. Create Agents, terminals, and files from that workspace or double-click an existing resource to open it. Status indicators show workspace activity and the highest-priority status in a collapsed project. A project's `＋` creates a workspace and opens a new Agent draft in your selected split. Archiving a workspace closes its Tabs and collapses any splits that become empty.

- **Native conversations**: Use Paseo's conversation UI, composer, and file panels inside each split.
- **Shared drafts**: Unsent text stays in sync between Deck and the Agent's original workspace on the same client.
- **Choose a base branch**: When creating a worktree, search local and remote branches or use the project's automatic choice. The last selection is remembered separately for each host and project on this client. The branch menu adapts to available space, and the compact form keeps the workspace name and project path close to their labels.
- **Deck locations**: Agents already on the board show the Deck icon and split number in the add panel, alongside their activity status. Within each activity group, Agents sort by Deck number before Agents not yet added; activity order is preserved within each Deck. Locations and ordering follow Tab moves.
- **Follow a workspace**. Hover over a workspace in the left sidebar and click the Deck icon to the left of Archive. Existing Tabs for that workspace join a dedicated split. Other workspaces keep their Tabs in place. The split number appears under the workspace name.
- **Native entry points (0.16+)**: Add the current Agent through Command Center, or choose a Deck destination (`Auto`, current split, or new split; `Auto` groups matching workspaces or expands horizontally up to four columns) on New workspace to add its first Agent automatically. Workspace sidebar badges show which Deck splits contain its Tabs and update when you move them. An unnamed workspace follows its first Agent's generated title until you rename the workspace yourself.
- **Automatic Agent titles** (Paseo 0.21+) are enabled by default. Disable them under **Deck settings → 工作区与外观**. Deck uses the host’s metadata generation model to revise the original conversation title from recent messages. This makes additional model calls after successful turns and stops when you rename the Agent manually.
- **Subagents in the current split**: Open managed and provider subagents as Tabs beside their parent, including children in another workspace on the same host. A child already open in another split moves into the current split.
- **Agent status at a glance**: Tabs show running, unread, input or approval requests, and failures using Paseo's native indicators and read behavior. The sidebar entry keeps live counts for each state and hides zero counts.

By default, closing a Tab removes its view without terminating its Agent or terminal; unsaved content is checked before a batch closes. In **Deck settings** (synced across devices connected to the same Paseo host, with an optional per-device local layout toggle), you can choose whether closing a single Agent or terminal Tab removes it from Deck, archives the Agent, or closes the terminal, along with confirmation rules. Right-clicking a terminal Tab or terminal row in the add panel can also close the terminal directly, and context menus retain the complementary action. The add panel also supports **Auto / Current split / New split** destinations and a one-click button to add all running Agents not yet in Deck.

![Creating a worktree from a selected base branch](assets/workspace-creation.png)

## ↔️ Drag Tabs to arrange your view

Reorder Tabs within a bar, move them between splits, or drop into another split's center to join its group. Drop at a content area's left, right, top, or bottom edge to create a new split in that direction.

![Dragging Frontend README to the bottom edge previews a new split](https://raw.githubusercontent.com/MinLeeV5/paseo-deck/26ae82b6af241b3fdae6542288d87eb88d5b08b8/assets/tab-drag-preview.png)

_The highlighted area shows where the Tab will land._

![Three panes after the drop, with a draft on the left and two files stacked on the right](https://raw.githubusercontent.com/MinLeeV5/paseo-deck/26ae82b6af241b3fdae6542288d87eb88d5b08b8/assets/tab-drag-three-panes.png)

_Two columns become three panes while the draft stays in place._

Moving Tabs preserves their content, including unsent drafts and unsaved file edits. Press `Esc` or release outside the board to cancel. An empty source split collapses when its last Tab moves out.

Resize with the dividers, maximize a split temporarily, or choose two, three, or four columns or a 2 × 2 grid from the layout menu.

## ⚡ Actions from the active workspace

Each Tab bar follows its active Tab's source workspace. Run its scripts, open files in an external editor, and use registered plugin buttons and panels without leaving the board.

![Workspace actions and the external editor menu](https://raw.githubusercontent.com/MinLeeV5/paseo-deck/26ae82b6af241b3fdae6542288d87eb88d5b08b8/assets/workspace-actions.png)

Choose which plugin buttons stay in the Tab bar. Narrow splits keep the same actions in the overflow menu. Toolbar preferences are saved on the current device.

## Mobile cards and drawers

The overview follows desktop split and Tab order. Tap the Deck title to locate a split, a split name to collapse it, or **＋** to add existing resources. The **⋯** menu moves or removes cards. You can undo a removal for a few seconds.

From the overview or a split, tap **＋ → Agent → 新建 Agent**. Choose a destination split, an existing workspace, and a model. The name is optional. Tap **创建并打开** to add the new Agent to that split and open the conversation in Deck. No prompt is sent until you send the first message.

Use **⋯** at the top right to reorder or split Tabs, change layouts, manage workspace scripts, open external links, and edit Deck settings. From the overview, tap the menu title to switch splits. Mobile Web can use host-provided plugin buttons. Native clients can open the original workspace from the plugin menu. Closing one Tab may archive the Agent or stop the terminal according to your settings. Closing all Tabs asks for confirmation and keeps the original conversations and terminals.

Search across Deck or filter by split, project, and type. Switch to pending or running Agents within that selection. Tap **逐个处理** to review pending conversations in turn. You decide each permission request in the conversation.

Open an Agent card to continue that conversation in the drawer, use the existing terminal, or edit a UTF-8 file up to 1 MB. HTML, image, PDF, and media files can also be opened in the browser, on desktop and mobile. Browser links open in the device browser.

Right-click an HTML file Tab and choose **在浏览器中打开** to preview the saved page and its relative assets. On the same trusted LAN, open the preview from the mobile browser category or a file card. Keep the temporary link private.

Swipe left for the next Agent or right for the previous one. Tap the title to pick an Agent by split, **⋯** to open other Deck resources, or the project icon to return to the overview. Its corners show the workspace initial, provider or resource type, and Agent activity. Scroll to the top of the conversation to load older messages. Clients without the full conversation view can send text and read recent replies in the drawer.

## Requirements and data

Requires **Paseo daemon and client 0.13.0+** for desktop splits. The mobile card view uses the host's plugin settings API. Agent cards support in-drawer chat and use Paseo's full composer when the client exports `AgentChat`. Current plugin menus use Simplified Chinese.

A board contains up to **8 splits** from one selected host, with no limit on resource Tabs. The add panel reads up to 200 Agents and 200 workspaces. External editor targets depend on Paseo's desktop capabilities; third-party panels keep their own requirements.

The selected host saves the Deck layout and pushes changes to connected devices. Existing mobile cards and the first saved desktop layout are imported on upgrade. Draft content and browser sessions stay on their device. Messages, attachments, and tool results use Paseo's existing host and configured provider connections. Scripts run in their source workspace on the selected host.

This experimental plugin uses private Paseo UI components. Its daemon-side component reads the installed Paseo web bundle to locate native views, and its client component wraps the host composer to synchronize drafts (and restores the Deck icon in plugin list and detail views for local or Git installs). It does not change application files. Matching daemon/client builds of 0.13.0, 0.14.0, 0.15.4, 0.16.0, 0.22, and 0.23.0 were tested. Future builds may need adaptation, and an unsupported build displays an error. GitLens, conversation bookmarks, and Keep awake were exercised; other integrations may behave differently.

Source, installation, and development: [MinLeeV5/paseo-deck](https://github.com/MinLeeV5/paseo-deck#readme). Report problems in [GitHub Issues](https://github.com/MinLeeV5/paseo-deck/issues).
