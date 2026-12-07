# Deck 移动端卡片与抽屉

**可以做。** 分类卡片和已有资源选择器可以由 Deck 在 Paseo 移动端提供。要在抽屉里继续使用原资源，Agent、终端、文件和浏览器需要分别接入宿主能力。

[打开交互原型](mobile-deck.html) · [查看三屏预览](mobile-deck-preview.png)

## 可行性

| 目标 | 现状与实现方式 |
| --- | --- |
| 添加已有资源、按类型分组 | Paseo 插件支持 React Native 页面。Deck 已有资源选择器和稳定的资源标识，可以沿用「主机 + Workspace + 类型 + 资源 ID／路径」。移动端用卡片呈现，每个卡片引用原资源。相同资源只添加一次。 |
| Agent 在抽屉内继续对话 | Deck 优先使用 Paseo 的 `AgentChat`，该组件提供原草稿、附件、流式回复和权限交互。0.19.2 尚未导出该组件。兼容的移动 Web 构建可加载现有会话面板，旧版原生客户端可通过 Paseo SDK 继续原会话的文字对话。 |
| 操作同一个终端、查看和编辑同一个文件 | Paseo 已有自带的终端和文件面板。公开 Workspace 布局接口可以打开这些面板，作用范围是宿主工作区。要让它们原样嵌入 Deck 抽屉，需要宿主提供可挂载的面板容器或组件。SDK 能识别原终端，也提供输入和截取输出的能力。要达到原生终端体验，还需要流式输出、重连、尺寸和控制键。 |
| 添加已有浏览器 | Deck 当前的浏览器桥接只在 Electron 中启用。手机拿到已有页面的 URL 后，可以用独立网页会话打开可达的页面。复用桌面原页面的标签历史、登录态和运行状态，需要宿主另行支持。桌面本机地址还需要手机端可访问的转发地址。 |

移动端使用独立的分类卡片和抽屉界面。实现使用 Paseo 的项目图标、资源身份和主机设置。卡片保存在所选主机，桌面分屏布局由各客户端保存。抽屉始终引用同一个 Agent。兼容对话读取近期历史并以相同会话发送文本，在 Deck 页面内保留输入草稿。文件使用 daemon 的版本校验，终端通过已有会话接收输入和读取输出。 [移动端实现](../plugin/client/mobile/screen.tsx) · [使用说明](../README.zh-CN.md#移动-deck)

宿主资料见 [Better Paseo 手机任务板](https://paseo.sh/plugins/roundreddot/better-paseo) · [AgentChat 契约](https://paseo.sh/docs/plugins/reference#agent-chat) · [0.19.2 的 UI 导出](https://github.com/getpaseo/paseo/blob/v0.19.2/packages/plugin/src/client/ui.ts) · [Workspace 布局](https://paseo.sh/docs/plugins/reference#workspace-layout) · [终端 SDK](https://paseo.sh/docs/sdk/reference#clientterminals)。

## 交互

沿用 Better Paseo 手机端的单列卡片和底部抽屉。Deck 按资源类型组织卡片，点开后直接操作所选资源。

1. **浏览。** 首页按 Agent、终端、文件、浏览器分组。卡片左侧沿用 Paseo 的项目图标，标题下显示来源，同一项目用 Workspace 名区分。比如 `paseo-deck / mobile-ui` 和 `paseo-deck / main` 共用项目图标，Workspace 名加重显示。没有自定义图标时沿用项目的默认图标。 [Deck 项目图标逻辑](../plugin/client/workspace-icon.tsx#L108)
2. **添加。** 选择器先列 Project，每个 Project 下按 Workspace 分组。支持按类型和 Workspace 筛选，也可以搜资源名、项目名和路径。选中多项后一次加入，已在 Deck 的资源会标记「已添加」。
3. **操作。** 点卡片，从底部拉起接近全屏的抽屉，标题栏显示同一个项目图标和来源。Agent 的时间线和输入框同屏，终端可在原会话输入，文件可读写，浏览器演示手机打开已有页面链接。
4. **返回。** 点收起按钮或下拖顶部把手，返回原分类和滚动位置。抽屉里的输入草稿、终端输出和文件编辑状态在再次打开时恢复。Agent 的文件链接可以在抽屉内打开，返回后继续对话。

原型使用示例数据。发送消息、运行终端命令、保存文件和网页跳转均在原型内模拟，状态在当前预览打开期间保留。

## 实装时优先验证

先在支持 `AgentChat` 的 iOS、Android 构建中打开两个不同 Workspace 的已有会话，验证发送与流式回复、附件、权限、弹出键盘、返回手势和草稿恢复。以同一抽屉容器验证终端的重连与控制键、文件的未保存编辑和写入冲突。浏览器单独验证手机能否访问选中的链接。
