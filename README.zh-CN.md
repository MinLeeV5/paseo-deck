<p align="center"><img src="plugin/assets/icon.png" width="96" height="96" alt="Paseo Deck 图标" /></p>

<h1 align="center">Paseo Deck</h1>

<p align="center"><strong>在一个 Paseo 窗口中，并排使用不同工作区的 Agent、终端和文件。</strong></p>

<p align="center">
  <a href="https://github.com/MinLeeV5/paseo-deck/releases/tag/v1.3.1"><img src="https://img.shields.io/badge/version-v1.3.1-1f6feb" alt="版本 v1.3.1" /></a>
  <a href="plugin/paseo-plugin.json"><img src="https://img.shields.io/badge/Paseo-0.13.0%2B-0078D4" alt="Paseo 0.13.0 及以上" /></a>
  <a href="#支持范围与兼容性"><img src="https://img.shields.io/badge/platform-desktop%20%2F%20Web%20%2F%20mobile-2DA44E" alt="桌面、Web 与移动端" /></a>
</p>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#添加-agent-与资源">添加资源</a> ·
  <a href="#拖动-tab">拖动 Tab</a> ·
  <a href="#整理分屏">分屏排版</a> ·
  <a href="#使用工作区操作">工作区操作</a> ·
  <a href="#开发与验证">开发指南</a> ·
  <a href="https://github.com/MinLeeV5/paseo-deck">GitHub</a> ·
  <a href="https://github.com/MinLeeV5/paseo-deck/issues">问题反馈</a>
</p>

- **跨工作区使用**：将同一主机上不同工作区的已有 Agent、终端和文件放在一起。
- **原生对话体验**：在分屏中使用 Paseo 的原生会话、输入框与文件面板。
- **原生会话状态**：Tab 同步显示运行、未读、等待输入 / 审批和失败提示，沿用 Paseo 的已读规则。
- **共享 Agent 草稿**：同一客户端内，Deck 与 Agent 原工作区的未发送文字双向同步。
- **拖动 Tab**：调整标签顺序、跨分屏移动，或拖到边缘创建新分屏。
- **灵活整理布局**：每个分屏拥有独立 Tab，可自由缩放或选择常用排版。
- **跟随当前来源**：运行当前 Tab 所属工作区的脚本，打开编辑器，使用插件按钮。
- **记住使用习惯**：恢复布局，自选常驻 Tab 栏的插件按钮。

![Paseo Deck 中来自两个工作区的原生会话与文件](assets/workspace.png)

_截图使用独立示例工作区，展示当前 Paseo Deck 界面。_

## 快速开始

要求 **Paseo daemon 和客户端均为 0.13.0+**，且 daemon 所在主机已安装 Git。移动视图依赖较新版本的插件设置和界面能力。

在目标 daemon 的 **Settings → Plugins** 中启用插件，将以下来源粘贴到 **Plugin source**，点击 **Install plugin**：

```text
git:MinLeeV5/paseo-deck:plugin
```

也可以在 daemon 所在主机的终端执行：

```bash
paseo plugin install git:MinLeeV5/paseo-deck:plugin
```

末尾的 `:plugin` 指定仓库中的插件目录。Paseo 会自行下载源码，无需手动克隆仓库或安装依赖。

发布版本采用语义化版本号和对应的 Git 标签。首次安装时，可明确选择 **v1.3.1**：

```bash
paseo plugin install git:MinLeeV5/paseo-deck:plugin --ref v1.3.1
```

点击侧栏 **Paseo Deck**，或在 Command Center（`⌘K` / `Ctrl+K`）中搜索 **Paseo Deck**。插件 ID 为 `paseo-deck`，当前插件菜单使用简体中文。

通过上述 GitHub 来源安装后，可执行以下命令更新：

```bash
paseo plugin update paseo-deck
```

Paseo 会显示仓库默认分支的最新版本，确认后才会更新。

## 添加 Agent 与资源

点击分屏 Tab 栏中的 **`＋`**，在左侧 **Project → Workspace** 树中选择工作区。右侧显示该工作区的 Agent、终端和文件。选中会话后点击 **添加已有 Agent**；需要处理、未读及正在运行的会话有独立分组和快捷筛选，Paseo 0.16 也会显示后台任务。

Project 行尾的 **`＋`** 用于新建 Workspace，成功后在所选分屏直接打开新 Agent 草稿。Git 项目可创建独立 worktree 或使用原目录。**基础分支** 支持搜索本地和远程分支，**自动选择** 沿用项目设置，客户端会按主机和项目记住上次选择。

![为新 worktree 选择基础分支](plugin/assets/workspace-creation.png)

在选定的 Workspace 中，**新建 Agent** 打开草稿，发送首条消息开始对话。**终端** 和 **文件** 页也可以新建或添加已有资源。文件可逐层浏览，也可用相对路径添加。新建文件会在现有目录下创建并打开文件。

在支持内置浏览器的 Paseo 桌面端，选择 **添加到 Deck → 浏览器**。**新建浏览器**会在所选分屏打开空白页，也可以搜索当前 Workspace 中已打开的页面并点击**添加浏览器**。Deck 中的会话在 Paseo 打开页面时，浏览器 Tab 会出现在对应分屏。Agent 在后台打开的页面会保留当前会话焦点。关闭 Deck 中的浏览器 Tab 后，仍可从原 Workspace 重新添加该页面。

右键网页、共享链接或文件预览 Tab，选择 **使用默认浏览器打开**，即可在系统默认浏览器中打开该页面并保留原 Tab。空白页和没有可用 HTTP(S) 地址的网页会禁用此选项。

在桌面 Deck 的 Agent 对话里，点击工作区内的 HTML 文件链接或文件卡片，即可在当前分屏新建浏览器 Tab，原会话会保留。再次点击同一文件会切回已有预览。带行号的链接会定位到源码。

也可以右键工作区中的 HTML 文件 Tab，选择 **在浏览器中打开**。预览读取已保存的文件，支持工作区内的相对路径、样式、脚本和图片，单个文件上限为 32 MB。预览 Tab 随布局同步，重新打开时会向主机获取新地址。

双击已有资源可直接添加到所选分屏。已在 Deck 中的资源会打开原有 Tab。Workspace 行沿用 Paseo 的动画圆环显示运行中状态，未读、待处理和失败用圆点表示。折叠的 Project 会汇总优先级最高的状态。

悬停到 Project 或 Workspace 的行上可显示操作按钮。**`···`**、右键和 **Shift+F10** 打开同一套菜单。归档 Workspace 后会关闭该工作区的 Tab，并自动收起因此变空的 Deck 分屏。

Agent Tab 在工作区图标上叠加 Paseo 原生状态：运行时转圈、新回复显示绿色未读点、等待回答或审批显示黄色提示、失败显示红点。状态实时更新，即使尚未打开该 Tab；悬停提示也包含状态说明。已读处理沿用原生会话行为，等待回答或审批不会因切换或聚焦而消失。

侧栏的 Paseo Deck 入口汇总已加入工作台的 Tab：等待输入 / 审批、失败、正在运行和未读各显示图标与数量，为 0 的状态自动隐藏。离开 Deck 或恢复布局后也会继续更新；悬停可查看完整状态说明。

首次打开添加面板时选中当前分屏，之后会在当前客户端沿用上次选择的分屏选项。弹窗左下角也支持按当前所选目标（自动 / 当前分屏 / 新分屏）一键加入所有尚未在 Deck 中打开、正在运行的 Agent。已加入工作台的 Agent 会在添加面板中显示 Deck 图标及所在位置，例如 `Deck 1`。同一状态分组内按 Deck 编号升序排列，尚未加入的排在后面；同一 Deck 内保留活动时间顺序。拖动 Tab 后编号与排序会随之更新，运行等状态继续同时展示。重复添加已在工作台中的 Agent 或终端时，会切换到已有 Tab。

在 Deck 会话中点击 subagent，会在该会话所在分屏中打开子 Agent Tab，并保留父会话；支持 provider subagent 和同一主机下其它工作区的子 Agent。子 Agent 已在其它分屏打开时，会将原 Tab 移入当前分屏。

![Project 和 Workspace 树及所选工作区的 Agent](assets/add-tab.png)

## 移动 Deck

在 iOS、Android 或窄屏触控浏览器的 Paseo 侧栏打开 **Paseo Deck**。缩略图和卡片分组跟随桌面分屏与 Tab 顺序。点 **添加** 可把不同 Workspace 的资源加入指定分屏，卡片菜单可移动或移除 Tab。卡片沿用 Paseo 项目图标，标题下显示 **Project / Workspace**。

点 Agent 卡片可在抽屉中继续同一会话。Paseo 0.20 起，Deck 直接使用客户端提供的 `AgentChat`，沿用原会话的草稿、完整输入框、附件和权限交互。兼容的旧版移动 Web 客户端可加载现有 Web 会话面板。其余客户端可通过 Paseo SDK 查看最近消息、发送文本和接收回复，重新打开抽屉时可恢复当前客户端里的 Deck 草稿。卡片的 **⋯** 菜单里可选择 **打开原会话**。

在会话内左滑切换到下一个 Agent，右滑返回上一个。顺序跟随 Deck 的分屏与 Tab，跳过其他资源，首尾不循环。上下滑动浏览消息，滚到顶部可加载更早的内容。

点击单行标题可按分屏选择 Agent。点 **⋯** 可添加资源、打开 Deck 中的文件或终端、移动或移除卡片。从会话打开资源后，点左上角返回会话。点会话左上角的项目图标回到总览。移动端的资源图标左上角显示 Workspace 标题首字，左下角显示 Provider 或资源类型，右下角显示运行、等待审批、后台任务或失败状态。

终端可向原会话输入并刷新输出。文件支持编辑不超过 1 MB 的 UTF-8 文本，保存时校验文件版本。

手机和主机连接同一局域网后，在 **浏览器** 分类选择已同步的预览，或打开文件卡片，点击 **在浏览器中打开**。桌面内置预览默认只监听主机回环地址。在设备浏览器中打开时，主机会临时提供带随机令牌的局域网地址，空闲 15 分钟后关闭。持有链接的人可读取该工作区中受支持的静态文件，请只在可信网络中使用，避免转发链接。

在桌面 Deck 的浏览器 Tab 菜单选择 **同步此网页链接**，也可以在移动端选定 Workspace 后输入已有网页的 HTTP(S) 地址。链接可在设备浏览器中打开。

## 从原生页面加入 Deck

在 Paseo **0.16.0+** 中，打开 Command Center 并选择 **将当前 Agent 加入 Deck**，即可将当前会话添加到当前分屏。

原生 **新建 workspace** 页面提供 **Deck** 选项。选择目标分屏后，首个 Agent 创建成功时会自动加入 Deck。工作区侧栏的 **Deck 标识**显示所在分屏编号，例如 `Deck 3` 或 `Deck 1, 3`，拖动 Tab 后立即更新。布局在 Deck 未打开时也会保存。

新 workspace 名称留空时，发送首条消息后会采用首个 Agent 的会话标题；已加入 Deck、仍保留默认名称的 workspace 也会自动补齐。生成的标题会继续同步，直到你手动重命名 workspace。

## 拖动 Tab

按住 Tab 标题开始拖动，观察插入线或区域预览，在目标位置松手：

| 放置位置 | 效果 |
| --- | --- |
| 当前 Tab 栏 | 按插入线的位置调整标签顺序 |
| 另一分屏的 Tab 栏 | 将 Tab 移到该分屏的指定位置 |
| 另一分屏内容区的中央 | 将 Tab 加入该分屏现有的标签组 |
| 内容区的左、右、上、下边缘 | 在对应方向创建新分屏，并将 Tab 移入其中 |

![将 Frontend README 拖到下边缘，预览区域高亮](assets/tab-drag-preview.png)

_拖动过程中，下半区域高亮预览新分屏的位置。_

拖动会保留原来的会话、终端或文件视图，未发送草稿和未保存编辑也会保留。拖到边缘会拆分目标区域，可以在现有布局中逐步增加分屏。

例如，当前为左右两列，且左侧至少有两个 Tab：将左侧的一个 Tab 拖到右侧内容区的下边缘，左侧分屏保留，右侧变为上下两个分屏，即可从两屏变为三屏。

只要分屏数量发生变化，就会重新均分各行、各列的可用空间，包括新增分屏、关闭分屏，以及移走最后一个 Tab 导致分屏收起。例如，三列各占约三分之一宽度，关闭一列后恢复为等宽两列。分屏数量不变时，会保留手动调整的尺寸。

![松手后三分屏：左侧保留草稿，右侧上下显示两个 README](assets/tab-drag-three-panes.png)

_松手后，左侧草稿保留，右侧上方是 Backend README，下方是 Frontend README。_

按 `Esc` 或拖到工作台外松手可取消。移走分屏的最后一个 Tab 后，空分屏会自动收拢；要增加分屏总数，请从至少有两个 Tab 的分屏中拖出一个。

## 整理分屏

握住分隔条可调整大小，也可临时放大一个分屏。

在 **`··· → 排版`** 中选择预设：

| 排版           | 布局       |
| -------------- | ---------- |
| 两分屏         | 两列       |
| 三分屏（横向） | 三列       |
| 四分屏（横向） | 四列       |
| 四宫格         | 2 × 2 网格 |

自动排版会重新分配已有 Tab，保留内容实例，需要时创建空分屏。菜单还提供上下排列与均分。

关闭 Tab 只移除展示，保留 Agent 和终端。关闭运行中或启动中的 Agent Tab 时会二次确认，确认后 Agent 仍会继续运行。**关闭所有 Tab** 作用于整个工作台，先确认运行中的 Tab，再检查未保存内容；取消任意确认会保留整批 Tab。Tab 右键菜单按资源类型提供重命名、复制、重新加载、关闭左侧 / 右侧 / 其它标签等操作，其中批量关闭只作用于被右键 Tab 所在组。Agent Tab 还提供 **归档 Agent**：确认后归档该 Agent，并关闭它在工作台中的所有标签页；运行中的任务会停止。

## 使用工作区操作

Tab 栏右侧操作跟随**活动 Tab 的来源工作区**，同一组中混排不同工作区时也一样。

- **启动脚本**：启动、停止、重启或查看工作区脚本，原生终端在同一分屏打开。
- **外部打开**：通过 Paseo 提供的编辑器或文件管理器，打开工作区或当前文件。
- **插件**：使用工作区已注册的按钮，在分屏内打开对应面板。GitLens 使用 Tab，对话书签可与来源会话并排。

窄分屏收起栏上的快捷按钮后，仍可从 **`···`** 访问这些操作。菜单行样式一致，右侧空间不足时向左展开；窄屏使用原生底部面板。

![工作区操作与向左展开的外部编辑器菜单](assets/workspace-actions.png)

## 选择常驻按钮

打开 **`··· → 插件 → 按钮显示设置`**，选择要显示在 Tab 栏中的插件按钮。默认显示当前工作区的前三个可用按钮；空间不足时自动收进菜单，当前工作区未提供的按钮会注明。

连接同一 Paseo 主机的设备共享 Deck 布局。主机保存分屏、大小、Tab 顺序和各分屏的活动 Tab，并把变更推送给已连接的设备。升级时，已有移动卡片和首个已保存的桌面布局会导入共享 Deck。按钮偏好、草稿内容和浏览器会话保留在各自设备。缺少插件设置能力的旧主机仍使用客户端本地布局。

![Paseo Deck 的插件按钮设置](assets/button-settings.png)

## Deck 设置与终端右键关闭

在 Paseo **插件 → Paseo Deck** 中可集中调整工作台偏好，也可从分屏 **`··· → Deck 设置`** 或 Command Center（`⌘K` / `Ctrl+K`）搜索 **Paseo Deck 设置** 直达（不支持原生插件设置页的旧版客户端会弹出内置设置窗口）：

- **关闭与生命周期**：可分别设置关闭单个 Agent Tab（仅移除标签 / 归档 Agent）与关闭单个终端 Tab（仅移除标签 / 关闭并终止终端）的默认行为；可配置移除运行中 Agent Tab 是否确认，以及归档 Agent / 关闭终端的确认策略（仅运行中确认且终端每次确认 / 始终确认 / 不确认）。批量关闭始终仅移除视图；默认设为归档或终止时，右键菜单仍保留 **仅从 Deck 移除**。
- **终端右键关闭**：顶栏终端 Tab 右键菜单与「添加到 Deck」面板的终端列表右键 / `···` 菜单均支持 **关闭终端**，确认后终止后台终端进程并关闭关联标签页。
- **分屏与导航**：可选择分屏最后一个 Tab 关闭后自动收起或保留空分屏槽位、分屏数量变化时是否自动均分宽高、点击子 Agent 在当前分屏还是相邻分屏并排打开、从原生会话点「加入 Deck」后立即切换还是静默加入，以及是否自动在分屏打开工作区内置浏览器。
- **根据会话自动修正 Agent 标题**（Paseo 0.21+）默认开启，可在 **工作区与外观** 关闭。Deck 中的主 Agent 成功完成一轮对话后，Deck 会将当前标题、近期用户消息和最新回复的节选交给主机配置的 Paseo 元数据生成模型。这会额外调用模型。生成结果会更新原会话，所有客户端都能看到。只处理空标题、由首条消息截取的初始标题和 Deck 生成的标题。手动改名、移出 Deck 或关闭开关后停止更新。独立布局仅在设备连接时向主机登记 Agent ID。
- **工作区、外观与同步**：可开关未命名 Workspace 自动同步首个 Agent 标题、调整侧栏状态计数徽章范围（全部 / 仅待处理与失败 / 隐藏），并可针对当前设备独立开关跨设备共享 Deck 分屏布局、重置常驻插件按钮、清除记住的默认基础分支或恢复全部默认设置。

除设备独立布局开关及本地按钮/分支记录外，其余偏好设置跟随当前 Paseo 主机跨设备同步。

## 快捷键

快捷键作用于当前分屏，并沿用 Paseo 的绑定设置。以下为 macOS 桌面端默认值：

| 快捷键                        | 操作                            |
| ----------------------------- | ------------------------------- |
| `⌘T` / `⌘W`                   | 添加 / 关闭 Tab                 |
| `Ctrl+Tab` / `Ctrl+Shift+Tab`   | 下一个 / 上一个 Tab              |
| `⌘⇧]` / `⌘⇧[`（Paseo 0.16+） | 沿用原生桌面绑定切换下一个 / 上一个 Tab |
| `⌘⌥1` … `⌘⌥8`                 | 按位置选择 Tab                  |
| `⌘⇧A` / `⌘⇧T`                 | 在当前工作区新建 Agent / 终端   |
| `⌘\` / `⌘⇧\`                  | 添加分屏，按左右 / 上下方向排列 |
| `⌘L`                          | 聚焦 Agent 输入框               |
| `Shift+F10`                   | 打开已聚焦 Tab 的右键菜单       |
| `Esc`                         | 关闭菜单或取消拖动              |

Paseo 0.20 起，可在 **设置 → 快捷键 → Paseo Deck** 自定义这两个标签切换键。离开 Deck 后，桌面端使用 `Ctrl+Tab` 和 `Ctrl+Shift+Tab` 切换工作区。Windows / Linux 的创建、关闭和聚焦沿用 Paseo 的 `Ctrl` 绑定。Web 版关闭默认使用 `Alt+Shift+W`，避开浏览器保留快捷键。添加面板与弹窗打开时暂停工作台快捷键，未保存确认仍然生效。

## 支持范围与兼容性

- 同一所选主机内跨工作区，最多 **8 个分屏**，资源 Tab 数量不限。添加面板读取最多 200 个 Agent 和 200 个工作区。
- 桌面分屏已实测配套的 **0.13.0、0.14.0、0.15.4** daemon 与客户端，含 macOS 上的 0.15.4 Electron 应用。
- **0.16.0** 已通过完整桥接解析、插件编译、Web 原生 Agent 面板与菜单快捷键拦截验证；适配变化、可新增能力与验收边界见 [兼容评估](COMPATIBILITY-0.16.md)。
- **0.20.2** 已在 macOS 桌面客户端验证分屏、快捷键、Agent、文件和终端，并在手机尺寸的 Web 布局验证 `AgentChat` 收发消息及与原会话共享草稿。
- **0.22.0** 已适配 workspace 上下文、`RetainedPanel` 和 Tab 未保存状态，修复原生面板的 `Invariant failed` 报错；旧版本自动回退到原有面板上下文。
- **0.23.0** 的原生面板和脚本操作改由工作区模型管理。Deck 会根据客户端提供的接口自动选择适配方式，旧版继续使用原有接口。已用 **0.22.1** 和 **0.23.0** 各自的 Web 客户端、配套 daemon 和 Paseo 模拟模型验证原生会话面板、标题开关和标题写回。另已验证文件编辑、分屏快捷键、Agent 草稿、插件 Tab 状态和脚本操作。
- 目前为实验版本，通过 **Paseo 私有 UI 组件**复用原生体验，不修改应用安装文件。应用更新后可能需要适配；无法识别的构建会显示错误。
- 第三方插件保留各自的行为与要求。已验证 GitLens、对话书签和保持唤醒，不能据此保证所有插件的全部功能均兼容。

## 开发与验证

本地开发需要克隆仓库并安装开发依赖，要求 **Node.js 24+**：

```bash
git clone https://github.com/MinLeeV5/paseo-deck.git
cd paseo-deck
npm run setup
npm run typecheck
npm test
npm run install:plugin
```

修改源码后执行检查，再运行 `npm run reload:plugin` 热重载。

| 命令                    | 用途                                         |
| ----------------------- | -------------------------------------------- |
| `npm run setup`         | 安装仓库与插件的开发依赖                     |
| `npm run typecheck`     | 检查 TypeScript                              |
| `npm test`              | 运行资源模型、布局、快捷键、菜单定位与干净构建测试 |
| `npm run reload:plugin` | 在所选本地 daemon 热重载 `paseo-deck`        |
| `npm run demo`          | 通过临时本地服务打开已安装 Paseo 的 Web 界面 |

干净构建测试将插件复制到不含 `node_modules` 的目录，再用已安装的 Paseo 编译器构建两个入口。默认使用 `/Applications/Paseo.app/Contents/Resources`，可用 `PASEO_DECK_APP_RESOURCES` 指定资源目录、`PASEO_DECK_NODE` 指定 Electron 可执行文件。SDK 数据类型应从 `@getpaseo/plugin/client` 推导，让 Git 安装无需开发依赖。

预览命令会打印带临时认证的 loopback 链接。macOS 默认读取 `/Applications/Paseo.app/Contents/Resources/app-dist`；可用 `PASEO_DECK_APP_DIST` 指定构建目录、`PASEO_DECK_DEMO_PORT` 更改端口，或用 `PASEO_DECK_HOME` 选择隔离 daemon。完整选项见[预览脚本](tools/demo.mjs)。

验收记录：[Tab](TABS-RESULTS.md)、[Tab 原生状态](TAB-STATUS-RESULTS.md)、[侧栏状态计数](SIDEBAR-STATUS-RESULTS.md)、[拖动创建分屏](SPLIT-DRAG-RESULTS.md)、[工作区操作与菜单](ACTIONS-RESULTS.md)、[Tab 右键菜单](TAB-CONTEXT-RESULTS.md)、[Agent 草稿同步](DRAFT-SYNC-RESULTS.md)。实测数据与边界见[性能报告](PERFORMANCE.md)，设计背景见[交互方案](design/INTERACTION-DESIGN.md)与[初期可行性调研](RESEARCH.md)。
