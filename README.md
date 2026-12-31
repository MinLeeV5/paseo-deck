<p align="center"><img src="plugin/assets/icon.png" width="96" height="96" alt="Paseo Deck icon" /></p>

<h1 align="center">Paseo Deck</h1>

<p align="center"><strong>Agents, terminals, and files across workspaces, in one Paseo window.</strong></p>

<p align="center">
  <a href="https://github.com/MinLeeV5/paseo-deck/releases/tag/v1.9.0"><img src="https://img.shields.io/badge/version-v1.9.0-1f6feb" alt="Version v1.9.0" /></a>
  <a href="plugin/paseo-plugin.json"><img src="https://img.shields.io/badge/Paseo-0.13.0%2B-0078D4" alt="Paseo 0.13.0 or later" /></a>
  <a href="#scope-and-compatibility"><img src="https://img.shields.io/badge/platform-desktop%20%2F%20Web%20%2F%20mobile-2DA44E" alt="Desktop, Web, and mobile" /></a>
</p>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
  <a href="#get-started">Get started</a> ·
  <a href="#add-agents-and-resources">Add resources</a> ·
  <a href="#drag-tabs">Drag Tabs</a> ·
  <a href="#arrange-your-splits">Layouts</a> ·
  <a href="#use-workspace-actions">Workspace actions</a> ·
  <a href="#develop-and-verify">Development</a> ·
  <a href="https://github.com/MinLeeV5/paseo-deck">GitHub</a> ·
  <a href="https://github.com/MinLeeV5/paseo-deck/issues">Issues</a>
</p>

- **Work across workspaces**: Bring existing Agents, terminals, and files into the same view on one host.
- **Keep native conversations**: Use Paseo's conversation UI, composer, and file panels inside each split.
- **Follow native Agent status**: Tabs show running, unread, input / approval requests, and failures, with Paseo's existing read behavior.
- **Share Agent drafts**: Unsent text stays in sync between Deck and the Agent's original workspace on the same client.
- **Drag Tabs into place**: Reorder Tabs, move them between splits, or drop at an edge to create a new split.
- **Arrange your work**: Give each split its own Tabs, resize panes, and choose common layouts.
- **Follow the current workspace**: Run its scripts, open its files in an editor, and use its plugin buttons.
- **Remember your setup**: Restore layouts and choose which plugin buttons stay in the Tab bar.

![Paseo Deck with native conversation and file panels from two workspaces](assets/workspace.png)

_Screenshots show the current Paseo Deck interface in isolated demo workspaces._

## Get started

Requires **Paseo daemon and client 0.13.0+**, with Git available on the daemon host. The mobile view uses newer plugin settings and UI capabilities.

In **Settings → Plugins**, enable plugins on the target daemon. Paste the following into **Plugin source**, then select **Install plugin**:

```text
git:MinLeeV5/paseo-deck:plugin
```

Or install from a terminal on the daemon host:

```bash
paseo plugin install git:MinLeeV5/paseo-deck:plugin
```

The `:plugin` suffix selects the plugin directory inside the repository. Paseo downloads the source; no manual clone or dependency installation is needed.

Releases use Semantic Versioning and matching Git tags. To select **v1.9.0** for the initial installation:

```bash
paseo plugin install git:MinLeeV5/paseo-deck:plugin --ref v1.9.0
```

Open **Paseo Deck** in the sidebar, or search for **Paseo Deck** in the Command Center (`⌘K` / `Ctrl+K`). Plugin ID: `paseo-deck`. Current plugin menu labels are in Simplified Chinese.

To update an installation made from this GitHub source, run:

```bash
paseo plugin update paseo-deck
```

Paseo shows the latest revision from the repository's default branch and asks for confirmation before updating.

## Add Agents and resources

Click a split's **`＋`** and select a workspace in the **Project → Workspace** tree. The resource list shows that workspace's Agents, terminals, or files. Select a conversation and click **添加已有 Agent** (Add existing Agent). Use the status groups and filters to find Agents that need attention, are unread, or are running. Paseo 0.16 also shows background task counts.

A project's **`＋`** creates a workspace and opens a new Agent draft in the selected split. Git projects support isolated worktrees and the original directory. Use **基础分支** (Base branch) to search local or remote branches, or choose **自动选择** (Automatic) to use the project's settings. The client remembers the last choice for each host and project.

![Choose the base branch for a new worktree](plugin/assets/workspace-creation.png)

In the selected workspace, **新建 Agent** (New Agent) opens a draft. Send the first message to start the conversation. The **终端** (Terminal) and **文件** (File) tabs can also create or add resources. Browse files by directory or add them by relative path. New files are created inside existing directories and opened in Deck.

On Paseo Desktop builds that support the in-app browser, choose **浏览器** (Browser) in the add panel. **新建浏览器** (New Browser) opens a blank tab in the selected split. Search by title or URL to add a page already open in that workspace. Pages opened in Paseo from a Deck conversation appear in its split, with background opens preserving the conversation's focus. Closing a browser tab in Deck leaves the page available in its original workspace.

Right-click a browser, shared link, or file preview Tab and choose **使用默认浏览器打开** (Open in default browser) to open the page in your system browser and keep the Deck Tab open. The option is disabled for blank pages and pages without a valid HTTP(S) address.

On desktop, click a workspace file link or file card in a Deck conversation to open a Deck Tab in the same split. The conversation stays open. HTML, images, PDF and media preview in a browser Tab; text, Markdown and other files open in a file Tab, with line-numbered links jumping to that line. Clicking the same file again returns to its existing Tab.

You can also right-click a workspace HTML file Tab and choose **在浏览器中打开** (Open in browser). The preview loads saved files and relative assets such as CSS, JavaScript, and images from the workspace, up to 32 MB per file. Each device resolves the preview address when it opens the shared Tab.

Double-click an existing resource to open it in the selected split. A resource already in Deck opens its existing Tab. Workspace rows use Paseo's animated ring for running and dots for unread, waiting for input, and failed states. A collapsed project shows the highest-priority status among its workspaces.

Hover over a project or workspace row to reveal its actions. The **`···`** button, right-click, and **Shift+F10** open the same menu. After a workspace is archived, Deck removes its binding and all its Tabs across splits. Other workspaces keep their Tabs, and empty splits follow your layout preference. On hosts that support archive lookup, Deck also checks for missed archives when reconnecting.

Agent Tabs overlay Paseo's native status on the workspace icon: a running spinner, a green unread dot, a yellow input / approval alert, or a red failure dot. Background Tabs update before their conversation is opened, and tooltips include the status. Read behavior comes from the native conversation; focusing a pending question or approval does not dismiss its alert.

The Paseo Deck sidebar entry summarizes Tabs added to the board, with an icon and count for input / approval requests, failures, running, and unread. Zero counts disappear. Counts stay current away from Deck and after restoring a layout; hover for the full status summary.

The add panel starts with the current split selected and remembers your last split choice on this client. Its footer also includes a one-click button to add all running Agents not yet in Deck according to the selected destination (`Auto`, current split, or new split). Agents already on the board show their location, such as `Deck 1`, beside the Deck icon in the add panel. Within each activity group, they appear in Deck number order before Agents not yet on the board; Agents in the same Deck keep their activity order. The label and order follow Tab moves, with activity status still visible. Adding an Agent or terminal that is already on the board focuses its existing Tab.

Clicking a subagent in a Deck conversation opens it as a Tab in that conversation's split, including provider subagents and children in another workspace on the same host. The parent stays open. If the child is already in another split, its Tab moves into the source split.

![Project and workspace tree alongside the selected workspace's Agents](assets/add-tab.png)

## Follow an entire workspace in one split

Hover over a workspace in Paseo’s left sidebar and click the small **Deck icon** to the left of Archive. Once the workspace is added, Deck opens at its split with the selected Tab in focus. For an empty workspace, focus moves to the split’s **＋** button. The action disappears once the workspace is bound. Its split number, such as `Deck 1`, stays below the workspace name. To add just one conversation, use **加入 Deck** on the Agent page.

Deck combines the open main-area Tabs from all panes of that workspace. When an existing split contains only its Tabs, Deck reuses the split and preserves the selection. When the split also contains Tabs from other workspaces, only the selected workspace’s Tabs move into an empty or new split. If all eight slots are occupied and there is no suitable split, the layout stays unchanged.

The sidebar action uses the host’s row menu integration, verified on Paseo 0.23.0 Web. If the icon is unavailable, open Command Center in that workspace and choose **将当前工作区加入 Deck**.

- The workspace name appears in the split’s **···** menu under **在原工作区打开**. Select it to return to the original workspace. If syncing fails, the same menu offers **重试工作区同步**.
- New Tabs appear at the end and preserve your selection and ordering. The bound split’s **＋** is scoped to that workspace. Use **··· → 添加到自由分屏** to add resources from another workspace.
- Closing a followed Tab hides it in Deck. Restore it from **分屏操作 → 显示隐藏标签**. Closing and reopening it in the source workspace also brings it back. Drag a Tab into a free split to keep it as a manual Tab.
- Select **×** or **··· → 从 Deck 移除工作区** to remove the binding and every Tab in that split, including manually added Tabs. Other splits keep their Tabs. The original workspace, Agents and terminals stay open. Use **继续编辑** to resume unsaved edits locally. Save before refreshing or quitting.
- The device that added the workspace follows its Tabs. With sharing on, other devices use the last synced layout. An offline or loading source keeps its last snapshot until it can retry. Draft contents, unsaved edits and browser sessions stay on the device. Other devices may show a placeholder or a link back to the workspace.
- Starting a binding requires a readable workspace layout, change subscriptions and cross-window locks. Individual resources can still be added without these capabilities. Mobile clients can view and manage existing bindings. To change the source, remove the binding and add it again on the new device.

## Mobile Deck

Open **Paseo Deck** from the sidebar on iOS, Android, or a compact touch browser. The overview follows desktop split and Tab order. A green line marks each split’s active Tab. Tap **Deck** to locate a split on the layout map or tap a split name to collapse it. Collapsing, searching, and filtering only affect this view.

**待处理** lists Agents waiting for input or approval and failed runs. Tap **逐个处理** to open each conversation in turn. Resolving a request advances to the next one. Tap **下一项** to skip a request and leave it pending. **运行中** shows Agents that are starting up or running.

Search across Deck or filter by split, project, and resource type. Tap **＋** beside a split to add an existing resource there. Choose **关闭当前 Tab** or **在 Deck 隐藏** from a card’s **⋯** menu. If the original split still exists, you can undo the removal for a few seconds.

From the overview or a split, tap **＋ → Agent → 新建 Agent**. Choose a destination split, an existing workspace, and a model. The name is optional. Tap **创建并打开** to add the new Agent to that split and open the conversation in Deck. No prompt is sent until you send the first message.

Open **⋯** at the top right of the overview, a conversation, or a resource. From the overview, tap the title in the menu to choose a split. A card’s own **⋯** targets that Tab directly. **移动** lets you reorder Tabs, split in any of four directions, or move to another split. **排版** updates the desktop layout on the same host.

The menu also includes workspace scripts, external links, plugins, and Deck settings. Start a configured script to view its terminal in Deck. Mobile Web supports plugin buttons exposed by the host. Native clients can open the original workspace from the plugin menu. External targets depend on the device. Desktop editors require a compatible desktop client.

**关闭当前 Tab** and **关闭所有 Tab** remove Deck views immediately. Closing all Tabs affects all splits and keeps workspace bindings, conversations and terminals. Unsaved file edits remain available locally.

Tap an Agent card to continue the same conversation in a drawer. With the `AgentChat` export in Paseo 0.20 and later, Deck uses the original conversation's draft, full composer, attachments, and permission prompts. Compatible older mobile Web builds can load the existing Web conversation panel. Other clients can read recent messages, send text, and receive replies through the Paseo SDK. Reopening the drawer restores the Deck draft from the current client session. The conversation header’s **⋯** menu includes **在原 workspace 打开** (Open in original workspace).

Swipe left in a conversation for the next Agent or right for the previous one. Deck follows split and Tab order, skips other resources, and stops at either end. Scroll vertically to read messages and reach the top to load older history.

Tap the title to pick an Agent by split. Choose **⋯ → Deck 资源** to open a file or terminal. The back arrow on a resource returns to the conversation. Tap the project icon in the conversation to return to the overview. Mobile resource icons show the workspace initial at the top left, the provider or resource type at the bottom left, and Agent activity at the bottom right.

Terminal cards send input to the existing session and refresh its output. File cards can edit and save UTF-8 text up to 1 MB, with version checks on save.

On the same LAN as the host, open a synced preview under **浏览器** or a file card, then tap **在浏览器中打开**. Embedded previews listen on loopback. Opening a preview in the device browser starts a separate LAN listener with a random token. It closes after 15 minutes of inactivity. Anyone with the link can read supported static files in that workspace. Use a trusted network and keep the link private.

To share a desktop browser page, choose **同步此网页链接** in its Deck Tab menu, or add its HTTP(S) URL in the mobile picker. The link opens in the device browser.

## Add from native Paseo pages

The Agent composer shows an **加入 Deck** (Add to Deck) pill on desktop and mobile (mobile requires Paseo **0.20.0+**); it stays hidden for Agents already in Deck. Tapping it adds the current conversation to Deck and follows your setting to switch to the new Tab (on mobile, opening that Agent's Deck drawer) or stay on the page silently.

On Paseo **0.16.0+**, use **将当前 Agent 加入 Deck** (Add the current Agent to Deck) in Command Center to add just that session using your split and navigation preferences.

The native **New workspace** page has a **Deck** option, off by default. Choose a destination to add just its first Agent, or select **整个工作区（独立分屏）** to bind the workspace as soon as it is created. Its first Agent then follows automatically. The workspace sidebar's **Deck badge** shows its split numbers (for example, `Deck 3` or `Deck 1, 3`) and follows dragged Tabs immediately. The layout is saved even before Deck is opened.

Leave a new workspace's name empty to use its first Agent's conversation title once the first message is sent. Existing unnamed workspaces in Deck also recover automatically. Generated title changes stay in sync until you rename the workspace yourself.

## Drag Tabs

Drag a Tab by its title, watch the insertion marker or area preview, then release it at the destination:

| Drop target | Result |
| --- | --- |
| Its current Tab bar | Reorder the Tab at the insertion marker |
| Another split's Tab bar | Move the Tab to the indicated position in that split |
| The center of another split's content area | Move the Tab into that split's existing group |
| The left, right, top, or bottom edge of a content area | Create a new split in that direction and move the Tab into it |

![Dragging Frontend README to the bottom edge highlights the new split](assets/tab-drag-preview.png)

_While dragging, the highlighted lower half previews where the new split will appear._

Dragging preserves the conversation, terminal, or file view, including unsent drafts and unsaved edits. Dropping at an edge divides the target area, so you can extend an existing layout one split at a time.

For example, start with two columns and at least two Tabs on the left. Drag one of the left Tabs to the bottom edge of the right pane: the left pane remains, and the right pane becomes two stacked panes.

Whenever the split count changes, the remaining rows and columns automatically share the available space equally. This includes adding a split, closing a split, or moving its last Tab elsewhere. Three columns each receive one third of the available width; closing one returns to two equal columns. Manual sizes stay in place while the split count is unchanged.

![Three panes after dropping the Tab, with the draft on the left and two README views stacked on the right](assets/tab-drag-three-panes.png)

_After dropping, the draft stays on the left; Backend README and Frontend README sit above and below on the right._

Press `Esc` or release outside the board to cancel. Moving a split's last Tab out removes the empty split; to increase the total split count, drag from a split that contains at least two Tabs.

## Arrange your splits

Resize splits using the divider grips, or maximize a split temporarily.

Use **`··· → 排版`** for presets:

| Layout         | Arrangement   |
| -------------- | ------------- |
| 两分屏         | Two columns   |
| 三分屏（横向） | Three columns |
| 四分屏（横向） | Four columns  |
| 四宫格         | A 2 × 2 grid  |

Presets redistribute Tabs in free splits and keep bound splits intact. A preset with insufficient slots leaves the layout unchanged. Empty bindings still occupy a slot. At eight splits, free a slot before adding another workspace. Vertical stacking and equal sizing are also available.

Closing Tabs skips confirmation and keeps Agents and terminals running, even if older settings specified archiving or termination. **关闭所有 Tab** applies to the whole board. The context menu actions to close left, right or other Tabs apply only to the current split. To stop a task, explicitly select **归档 Agent** or **关闭终端**.

## Use workspace actions

The right side of a Tab bar follows the **active Tab's source workspace**, even when a group contains Tabs from several workspaces.

- **启动脚本**: Start, stop, restart, or view a workspace script. Its native terminal opens in the same split.
- **外部打开**: Open the workspace or current file using a target available through Paseo, such as an editor or file manager.
- **插件**: Use registered workspace buttons and open their panels inside the board. GitLens uses a Tab; conversation bookmarks can sit beside their source conversation.

These actions remain available in **`···`** when narrow splits hide their toolbar shortcuts. Menus share the same row style and open to the left when there is insufficient room on the right; compact layouts use native sheets.

![Workspace actions with the external editor submenu opening to the left](assets/workspace-actions.png)

## Choose your toolbar buttons

Open **`··· → 插件 → 按钮显示设置`** to choose which plugin buttons stay outside the menu. Defaults use the current workspace's first three available buttons. Selected buttons move into the menu when space is limited; unavailable workspace contributions are labeled.

Clients connected to the same Paseo host share their Deck layout. The host saves the splits, sizes, Tab order, and active Tab in each split, and pushes changes to connected clients. On upgrade, existing mobile cards and the first saved desktop layout are imported into the shared board. Toolbar preferences, draft content, and browser sessions stay on each device. Older hosts without plugin settings keep desktop layouts on the current client.

![Plugin button preferences in Paseo Deck](assets/button-settings.png)

## Automatic Agent titles

On Paseo 0.21+, automatic Agent titles are enabled by default for each host. To turn them off, disable **根据会话自动修正 Agent 标题** under **Plugins → Paseo Deck → 工作区与外观**. After a top-level Deck Agent successfully completes a turn, Deck sends its current title and excerpts of recent user messages and the latest reply to the host’s Paseo metadata generation model. This uses additional model calls and updates the original conversation title across clients.

Deck only revises blank titles, titles derived from the first prompt and titles it generated itself. Rename an Agent manually, remove it from Deck or turn the setting off to stop updates. Devices with an independent layout register only the Agent IDs with the host while connected.

## Keyboard shortcuts

Shortcuts act on the focused split and follow Paseo's configured bindings. These are desktop defaults on macOS:

| Shortcut                      | Action                                             |
| ----------------------------- | -------------------------------------------------- |
| `⌘T` / `⌘W`                   | Add / close a Tab                                  |
| `Ctrl+Tab` / `Ctrl+Shift+Tab`    | Next / previous Tab                                |
| `⌘⇧]` / `⌘⇧[` (Paseo 0.16+) | Next / previous Tab using native desktop bindings |
| `⌘⌥1` … `⌘⌥8`                 | Select a Tab by its position                       |
| `⌘⇧A` / `⌘⇧T`                 | New Agent / terminal in the current workspace      |
| `⌘\` / `⌘⇧\`                  | Add a split with horizontal / vertical arrangement |
| `⌘L`                          | Focus the Agent composer                           |
| `Shift+F10`                   | Open the focused Tab's context menu                |
| `Esc`                         | Dismiss a menu or cancel a drag                    |

On Paseo 0.20 and later, you can customize the two Deck tab shortcuts under **Settings → Shortcuts → Paseo Deck**. Outside Deck, the desktop app uses `Ctrl+Tab` and `Ctrl+Shift+Tab` to switch workspaces. On Windows/Linux, creation, closing, and composer focus use Paseo's `Ctrl` bindings. Web closing defaults to `Alt+Shift+W` to avoid the browser's reserved shortcut. Dialogs and the add panel suspend board shortcuts.

## Scope and compatibility

Workspace bindings use Board v3. Tabs from older layouts migrate as manual Tabs. Shared and independent layouts are stored separately. Upgrade clients on the same host together. Older writes are rejected. See the [workspace verification notes](docs/superpowers/plans/2026-12-30-workspace-deck-results.md).

- One selected host, up to **8 splits**, with no limit on resource Tabs. The add panel reads up to 200 Agents and 200 workspaces.
- Desktop splits were tested with matching daemon/client builds of **0.13.0, 0.14.0, and 0.15.4**, including the 0.15.4 Electron app on macOS.
- **0.16.0**: full bridge resolution, plugin compilation, Web native Agent panels, and menu shortcut blocking verified. See the [compatibility review](COMPATIBILITY-0.16.md) for changes, proposed additions, and test boundaries.
- **0.20.2**: tested splits, shortcuts, agents, files, and terminals on macOS Desktop. In the phone-sized Web layout, tested `AgentChat` sending and receiving messages and sharing a draft with the original conversation.
- **0.22.0**: adapted to the workspace context, retained panels, and modified Tab state, fixing the native panel `Invariant failed` error. Older builds fall back to the existing panel context.
- **0.23.0** uses the workspace model for native panes and script actions. Deck detects the available APIs and keeps the existing integration for older clients. We verified the native conversation pane, title setting and title updates with the packaged Web clients and matching daemons on **0.22.1** and **0.23.0**, using Paseo’s mock provider. File editing, split shortcuts, Agent drafts, plugin Tab state, and script controls were also tested.
- This experimental plugin reuses **private Paseo UI components** without modifying application files. Future app builds may require a compatibility update; an unsupported build displays an error.
- Third-party panels keep their own behavior and requirements. GitLens, conversation bookmarks, and Keep awake were exercised; this does not establish compatibility with every plugin.

## Develop and verify

For local development, clone the repository and install the development dependencies. Requires **Node.js 24+**:

```bash
git clone https://github.com/MinLeeV5/paseo-deck.git
cd paseo-deck
npm run setup
npm run typecheck
npm test
npm run install:plugin
```

After source changes, run the checks and `npm run reload:plugin`. Reload the plugin to apply code changes.

| Command                 | Purpose                                                           |
| ----------------------- | ----------------------------------------------------------------- |
| `npm run setup`         | Install development dependencies for the repository and plugin    |
| `npm run typecheck`     | Check TypeScript                                                  |
| `npm test`              | Run model, layout, shortcut, menu-placement, and clean-build tests |
| `npm run reload:plugin` | Reload `paseo-deck` on the selected local daemon                  |
| `npm run demo`          | Open the installed Paseo Web UI through a temporary local harness |

The clean-build test copies the plugin without `node_modules` and compiles both entries with the installed Paseo compiler. It defaults to `/Applications/Paseo.app/Contents/Resources`; override with `PASEO_DECK_APP_RESOURCES` and use `PASEO_DECK_NODE` to select the Electron executable. Keep SDK data types derived from `@getpaseo/plugin/client`, so Git installs need no development dependencies.

The demo prints an authenticated loopback URL. On macOS it reads `/Applications/Paseo.app/Contents/Resources/app-dist`; override with `PASEO_DECK_APP_DIST` and change the port with `PASEO_DECK_DEMO_PORT`. `PASEO_DECK_HOME` selects an isolated daemon. On newer local daemons the preview uses the owner socket reported by the CLI. See [the harness](tools/demo.mjs) for all options.

Verification: [Tabs](TABS-RESULTS.md), [native Tab status](TAB-STATUS-RESULTS.md), [sidebar status counts](SIDEBAR-STATUS-RESULTS.md), [dragging to split](SPLIT-DRAG-RESULTS.md), [workspace actions and menus](ACTIONS-RESULTS.md), [Tab context menus](TAB-CONTEXT-RESULTS.md), and [Agent draft sync](DRAFT-SYNC-RESULTS.md). Measurements and test boundaries are in the [performance report](PERFORMANCE.md); see the [interaction design](design/INTERACTION-DESIGN.md) and [initial feasibility research](RESEARCH.md) for background.
