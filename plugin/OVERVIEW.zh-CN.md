# Paseo Deck

[English](OVERVIEW.md) · [简体中文](OVERVIEW.zh-CN.md)

**在一个 Paseo 窗口中，并排使用不同工作区的 Agent、终端和文件。**

![Paseo Deck 中来自两个工作区的原生会话与文件](https://raw.githubusercontent.com/MinLeeV5/paseo-deck/26ae82b6af241b3fdae6542288d87eb88d5b08b8/assets/workspace.png)

## 🧩 跨工作区，使用原生工具

从侧栏或 Command Center 打开 Paseo Deck，点击分屏中的 `＋` 选择 Workspace。在该工作区内新建 Agent、终端或文件，也可以双击添加已有资源。状态标识显示 Workspace 的活动，折叠的 Project 会汇总优先级最高的状态。Project 行的 `＋` 创建 Workspace 后，会在所选分屏打开一个新 Agent 草稿。归档 Workspace 会关闭相关 Tab，并收起因此变空的分屏。

- **原生对话**：在各分屏中使用 Paseo 的原生会话、输入框与文件面板。
- **共享草稿**：同一客户端内，Deck 与 Agent 原工作区的未发送文字双向同步。
- **选择基础分支**：新建 worktree 时可搜索本地和远程分支，也可沿用项目的自动选择。当前客户端会按主机和 project 分别记住上次选择。分支菜单根据空间自动上拉或下拉，紧凑表单将 workspace 名称和项目路径放在对应标签旁。
- **查看 Deck 归属**：已加入工作台的 Agent 会在添加面板中显示 Deck 图标及所在分屏编号，与运行等状态同时展示。同一状态分组内按 Deck 编号排列，未加入的排在后面，同一 Deck 内保留活动时间顺序；拖动 Tab 后位置与排序随之更新。
- **原生入口（0.16+）**：通过 Command Center 将当前 Agent 加入 Deck，或在新建 workspace 页选择 Deck 目标（支持自动分配、当前分屏或新分屏，自动模式优先归入同工作区分屏或横向扩展至最多 4 列）；首个 Agent 创建后自动加入当前客户端。工作区侧栏显示其 Tab 所在的 Deck 分屏编号，拖动后即时更新。未命名的 workspace 会跟随首个 Agent 的生成标题，直到你手动重命名 workspace。
- **根据会话自动修正 Agent 标题**（Paseo 0.21+）默认开启，可在 **Deck 设置 → 工作区与外观** 关闭。每轮对话成功完成后，Deck 会额外调用主机的元数据生成模型，根据近期消息更新原会话标题。手动改名后停止。
- **在当前分屏查看子 Agent**：普通与 provider subagent 会在父会话所在分屏中打开为 Tab，支持同一主机下其它工作区的子 Agent。子 Agent 已在其它分屏打开时，会将原 Tab 移入当前分屏。
- **一眼查看状态**：Tab 使用 Paseo 原生标识显示运行、未读、等待回答或审批、失败状态，沿用原生已读规则；侧栏入口实时汇总各状态的 Tab 数量，为 0 时隐藏。

默认关闭 Tab 只移除视图，不终止 Agent 或终端；批量关闭前会检查未保存内容。可在 **Deck 设置**（跟随所选主机跨设备同步，也支持按设备开启独立布局）中将关闭单个 Agent / 终端 Tab 配置为归档 Agent 或关闭终端，并配置确认策略；顶栏终端 Tab 右键菜单与添加面板终端列表均支持直接关闭终端，右键菜单同时保留互补操作。添加面板也支持选择 **自动 / 当前分屏 / 新分屏** 作为打开目标，并可一键加入所有尚未打开、正在运行的 Agent。

![选择基础分支创建 worktree](assets/workspace-creation.png)

## ↔️ 拖动 Tab，自由分屏

在同一 Tab 栏内拖动可调整顺序，拖到另一分屏的 Tab 栏或内容区中央可加入该组。拖到内容区的左、右、上、下边缘，即可在对应方向创建新分屏。

![将 Frontend README 拖到下边缘，预览新分屏的位置](https://raw.githubusercontent.com/MinLeeV5/paseo-deck/26ae82b6af241b3fdae6542288d87eb88d5b08b8/assets/tab-drag-preview.png)

_高亮区域会预览 Tab 的落点。_

![松手后的三分屏：左侧保留草稿，右侧上下显示两个文件](https://raw.githubusercontent.com/MinLeeV5/paseo-deck/26ae82b6af241b3fdae6542288d87eb88d5b08b8/assets/tab-drag-three-panes.png)

_两列变为三分屏，左侧草稿仍保留在原位。_

移动 Tab 会保留内容，包括未发送草稿与未保存的文件编辑。按 `Esc` 或拖到工作台外松手可取消；移走源分屏的最后一个 Tab 后，空分屏会自动收拢。

拖动分隔条可调整大小，也可临时放大一个分屏，或从排版菜单选择两列、三列、四列及四宫格。

## ⚡ 跟随当前工作区的操作

每条 Tab 栏的操作跟随活动 Tab 的来源工作区。在工作台内即可运行脚本、用外部编辑器打开文件，并使用已注册的插件按钮与面板。

![工作区操作与外部编辑器菜单](https://raw.githubusercontent.com/MinLeeV5/paseo-deck/26ae82b6af241b3fdae6542288d87eb88d5b08b8/assets/workspace-actions.png)

可以自选常驻 Tab 栏的插件按钮。窄分屏可从更多菜单访问相同操作。按钮偏好保存在当前设备。

## 移动端卡片与抽屉

缩略图和卡片分组跟随桌面分屏与 Tab 顺序。可以把已有的 Agent、终端、文件和浏览器链接加入指定分屏。打开抽屉后，可以继续原会话、操作已有终端，或编辑不超过 1 MB 的 UTF-8 文件。网页链接会在设备浏览器中打开。

在会话中左滑切到下一个 Agent，右滑返回上一个。点标题按分屏选择会话，点 **⋯** 打开 Deck 里的其他资源，点左上角项目图标返回总览。图标的三个角分别显示工作区首字、Provider 或资源类型、会话状态。滚到对话顶部时自动加载更早的消息。旧版客户端也可以在抽屉内发送文字和阅读近期回复。

## 要求与数据

桌面分屏要求 **Paseo daemon 和客户端均为 0.13.0+**。移动卡片视图使用宿主的插件设置接口。Agent 卡片支持在抽屉内续聊，提供 `AgentChat` 的客户端会加载 Paseo 的完整输入框。当前插件菜单使用简体中文。

同一工作台支持一个所选主机中的最多 **8 个分屏**，资源 Tab 数量不限。添加面板读取最多 200 个 Agent 和 200 个工作区。外部编辑器目标取决于 Paseo 桌面能力，第三方插件面板保留各自的要求。

所选主机保存 Deck 布局，并把变更推送到已连接的设备。升级时会导入已有移动卡片和首个已保存的桌面布局。草稿内容与浏览器会话保留在各自设备。消息、附件和工具结果使用 Paseo 现有的主机连接及模型提供商配置。脚本在所选主机的来源工作区执行。

目前为实验版本，使用 Paseo 私有 UI 组件。daemon 端组件读取已安装的 Paseo Web 构建来定位原生视图，客户端组件包装宿主输入框以同步草稿（并在本地或 Git 安装时补齐插件列表与详情页图标），不修改应用安装文件。已实测配套的 0.13.0、0.14.0、0.15.4、0.16.0、0.22 和 0.23.0 的 daemon 与客户端；后续构建可能需要适配，无法识别时会显示错误。已验证 GitLens、对话书签和保持唤醒，其它集成的行为可能有所不同。

源码、安装与开发指南：[MinLeeV5/paseo-deck](https://github.com/MinLeeV5/paseo-deck/blob/main/README.zh-CN.md)。问题反馈请使用 [GitHub Issues](https://github.com/MinLeeV5/paseo-deck/issues)。
