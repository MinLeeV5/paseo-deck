# Paseo Deck · 工作区独立分屏 Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 保留单 Agent 一键加入，让一个工作区的所有已打开主区标签在一个独立 Deck 分屏中持续跟随。

**Architecture:** 来源适配器只读宿主快照，纯函数将绑定、标签变化和用户操作归并到 Board v3，桌面与移动端共享同一套规则。每个绑定只允许一个来源窗口提交跟随变化，复用现有版本冲突重放。面板仍引用原资源，未保存编辑由设备本地保护。

**Tech Stack:** TypeScript、React Native / Web、Paseo 插件 SDK 0.16.0 与可选宿主能力、Zod、Node.js 24+ 自带测试器。

---

[已确认需求及 A1–A13](../specs/2026-12-30-workspace-deck-design.md) · 代码基线 `ef3a4fc`。实施记录见[验收结果与待验证项](2026-12-30-workspace-deck-results.md)。下文保留实施前的任务拆分与建议步骤，实际执行范围以验收记录为准。命令从仓库根目录执行，行号以基线为准，改动后按函数名定位。

## 执行顺序与文件分工

**关键路径**　来源能力与模型 → 绑定和退出规则 → 写入权、同步与编辑保护 → 入口和展示 → 多端验收。每个阶段完成后再接入下一阶段。功能入口最后开放，避免在关闭保护和版本校验就绪之前产生真实绑定。保持一个交付单元，分阶段提交，不独立发布中间版本。

| 边界 | 新增文件 | 现有接入点 |
| --- | --- | --- |
| 可选宿主接口、原始标签转换 | `plugin/client/workspace-layout-source.ts`、`plugin/client/workspace-target.ts` | `plugin/client/browser-tabs.ts`、`plugin/client/native-types.ts`、`plugin/shared/bridge.ts` |
| 持久化与数据迁移 | `plugin/shared/workspace-schema.ts`、`plugin/client/board-cache.ts` | `plugin/shared/model.ts`、`plugin/shared/board-sync.ts`、`plugin/server/board-sync.ts` |
| 分屏、归属与标签操作 | `plugin/shared/workspace-binding.ts`、`plugin/shared/workspace-reconcile.ts`、`plugin/shared/workspace-actions.ts`、`plugin/shared/workspace-strip.ts` | `plugin/shared/layout.ts`、`plugin/client/split-menu.ts`、`plugin/client/deck-entry.ts` |
| 订阅与回放 | `plugin/client/workspace-writer.ts`、`plugin/client/workspace-follow.ts` | `plugin/client/board-state.ts`、`plugin/client/board-sync.ts`、`plugin/index.client.tsx` |
| 编辑保护与视图 | `plugin/client/pending-edits.ts`、`plugin/client/pending-edits-view.tsx`、`plugin/client/workspace-join.ts`、`plugin/client/workspace-join-ui.tsx`、`plugin/client/workspace-strip.tsx` | `plugin/client/board.tsx`、`plugin/client/pane-frame.tsx`、`plugin/client/native-entry.tsx`、`plugin/client/mobile/screen.tsx` |

**工作方式**　按 @superpowers:test-driven-development 执行。每个用例先写断言、确认断言失败或新导出缺失、实现最小变化、再跑同一命令。每条勾选只处理一个动作。标有多个输入的用例用 `test` 表驱动逐个跑通。提交前执行 `npm run typecheck` 和 `git diff --cached --check`，预期都退出 0。只暂存当步列出的文件，避开用户的无关改动。现有文件保持目录内的导入习惯，Node 测试可达的 TS 相对路径带扩展名。新纯函数不依赖 React、DOM 或宿主运行时。测试代码块使用 `node:test` 和 `node:assert/strict`。

## Chunk 1: 只读来源、Board v3 和兼容边界

产物为可单测的适配器与新旧布局读写契约。暂不注册加入工作区的动作。

### T01 · 建立可重复的验证基线

**读取**　`package.json`、`plugin/package.json`、`plugin/tsconfig.json`、`tools/plugin-build.test.mjs:11–67`、`tools/bridge.test.mjs:120–173`。本步不修改代码。

- [ ] 记录 `git status --short --branch` 和 `git rev-parse HEAD`。当前工作树已独立，无需重建。
- [ ] 用 `node -v` 确认主版本 ≥ 24。本机默认 v22，可先运行 `export PATH="/opt/homebrew/bin:$PATH"`，再确认 `node -v`。
- [ ] 在没有依赖的工作树按锁文件安装，保留已有可用的依赖目录。

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm --prefix plugin ci --ignore-scripts --no-audit --no-fund
```

- [ ] 运行 `npm run typecheck && npm test`。基线隔离副本已验证 239 项通过，包含本机 0.23.0 的桥接与干净构建。新测试会增加数量，不硬编码总数。非默认安装用 `PASEO_DECK_APP_RESOURCES`、`PASEO_DECK_APP_DIST` 和 `PASEO_DECK_NODE` 指定配套客户端。记录环境失败，不能用跳过构建冒充通过。

### T02 · 区分未就绪、空布局和主区标签（A4、A8、A9）

**新增**　`plugin/client/workspace-layout-source.ts`、`tools/workspace-layout-source.test.mjs`。**核对**　`plugin/client/browser-tabs.ts:13–105`、`plugin/shared/bridge.ts:65–105`。

- [ ] 先写纯输入测试。以下是可单独运行的首例。后续同文件复用相同导入。

```js
import test from "node:test"
import assert from "node:assert/strict"
import { readMainTabs } from "../plugin/client/workspace-layout-source.ts"

test("not ready cannot be mistaken for a confirmed empty pane", () => {
  const empty = { panes: [], tabs: [], focusedTabId: null }
  assert.deepEqual(readMainTabs(empty, false), { status: "pending" })
  const pane = { id: "p", kind: "main", tabIds: [], activeTabId: null }
  assert.deepEqual(readMainTabs({ ...empty, panes: [pane] }, true),
    { status: "ready", tabs: [], focusedTabId: null })
})
```

- [ ] 运行 `node --test tools/workspace-layout-source.test.mjs`，预期缺少 `readMainTabs`。追加主区顺序与 tabs 数组相反、侧栏、悬浮层、缺失 ID、重复 ID、非主区焦点用例。
- [ ] 实现以下读取逻辑。适配器在调用前把未知对象解析为只含所需字段的结构，格式异常返回 `invalid`。布局不存在、工作区未确认或没有主区证据时返回 `pending`。

```ts
type RawTab = { id: string, panelId: string, params?: unknown, title?: string }
type Snapshot = {
  panes: { id: string, kind: string, tabIds: string[] }[]
  tabs: RawTab[]
  focusedTabId: string | null
}
export function readMainTabs(s: Snapshot, ready: boolean) {
  const main = s.panes.filter(p => p.kind === "main")
  if (!ready || !main.length) return { status: "pending" } as const
  const byId = new Map(s.tabs.map(t => [t.id, t]))
  const ids = main.flatMap(p => p.tabIds)
  if (byId.size !== s.tabs.length || new Set(ids).size !== ids.length ||
      ids.some(id => !byId.has(id))) return { status: "invalid" } as const
  return {
    status: "ready",
    tabs: ids.map(id => byId.get(id)!),
    focusedTabId: ids.includes(s.focusedTabId ?? "") ? s.focusedTabId : null,
  } as const
}
```

- [ ] 在同一适配器增加 `openSource(hostId, workspaceId)` 的端口注入。优先检测运行时 `client.workspaceLayout(workspaceId)` 的 `get/subscribe`，通过窄结构类型访问，不升级 SDK。按返回的 `panes[].{id,kind,tabIds}` 与 `tabs[].{id,paneId,panelId,params,title}` 关联，每个引用须反指所属 main pane，过滤 sheet 和 explorer。取 `focusedTabId`，不依赖全局 tabs 顺序。
- [ ] 在每次读取前后校验活动会话未更换、主机已连接、工作区句柄 ID 相同、该主机下该工作区查询已成功、主区至少存在一个有效 pane。宿主在尚未加载时返回零个 panes，不能把它解释为零个标签。退回可选桥接时还需 `useWorkspaceLayoutStore.persist.hasHydrated()` 为真且 `layoutByWorkspace[buildWorkspaceTabPersistenceKey({serverId:hostId,workspaceId})]` 存在，能区分主区和侧栏。`collectAllTabs` 单独存在时不足以证明主区归属。无法判定时返回 `unsupported`，不可拿目录列表补齐。
- [ ] 对同一个主区空列表分别注入加载中、在线且已就绪、连接中断，预期为 pending、ready 空组、离线保留旧值。额外模拟查询返回后切换主机，旧响应被忽略。
- [ ] 用假源验证先订阅后读取、通知重读、抛错保留前值、释放后不再回调。运行 `node --test tools/workspace-layout-source.test.mjs tools/bridge.test.mjs`，预期全部通过。
- [ ] `git add plugin/client/workspace-layout-source.ts tools/workspace-layout-source.test.mjs && git commit -m "feat: read confirmed main workspace tabs"`

### T03 · 转换目标与稳定去重（A2、A9、A12）

**新增**　`plugin/client/workspace-target.ts`、`tools/workspace-target.test.mjs`。**修改**　`plugin/client/browser-tabs.ts:36–105`、`plugin/client/native-types.ts` 的可选桥接段。另改 `plugin/shared/model.ts:208–212`，复用同文件的目标定义。

- [ ] 构造真实接口形状的脱敏样本，`paseo/agent + {agentId:"a"}` 应得到 `{kind:"agent",agentId:"a"}`。缺参数、未知插件、同标题不同源 ID 必须各自占位。不同路径范围、预览标志及差异焦点不得去重。
- [ ] 运行 `node --test tools/workspace-target.test.mjs`，预期适配器尚未导出。逐项核对本机面板清单。新 ID 先增加脱敏输入，再加入映射。
- [ ] 实现 `describeWorkspaceTab`，输出 `open(target)`、`placeholder(reason)` 或 `skip`。本机 0.23.0 的 `paseo/` 面板按以下字段白名单转换。agent 取 agentId，terminal 取 terminalId，browser 取 browserId，subagent 取 parentAgentId 和 subagentId 并转 provider_subagent，file 取相对 path 和可选 lineStart、lineEnd，files 转 files，diff 转 working_diff。插件只接受已注册且无需额外私有参数的目标。
- [ ] 仅跳过空白新建页和非主区项。设备草稿、预览、差异焦点或浏览器缺少可靠参数时，限同主机、工作区、来源 Tab ID 从现有可选 bridge 补充。缺少能力仍显示占位。禁止展开任意 params。保留现有 Electron 浏览器创建条件。
- [ ] 从 `targetSchema.parse` 的有序字段构造匹配键。设备草稿只用 draftId 识别，setup 是私有配置。键仅作内存索引，不把含路径或 URL 的序列化字符串当来源记录 ID。

```ts
export function workspaceResourceKey(pane: Pane, deviceId: string) {
  const parsed = targetSchema.parse(pane.target)
  const target = parsed.kind === "draft"
    ? { kind: "draft" as const, draftId: parsed.draftId } : parsed
  const owner = target.kind === "draft" || target.kind === "browser"
    ? pane.deviceId ?? deviceId : null
  return JSON.stringify([owner, resourceKey({ ...pane, target })])
}
```

- [ ] 将此纯函数单独放在 `plugin/shared/model.ts` 的 `resourceKey` 后，供共享层与客户端复用。对相同资源的不同原生 Tab 保留全部来源 ID，首次出现决定顺序，最后一个来源消失才移除。
- [ ] 运行 `node --test tools/workspace-target.test.mjs tools/browser-tabs.test.mjs tools/model.test.mjs`。确认同 ID 不同设备浏览器分离、普通 Agent 跨设备匹配，旧浏览器用例全部通过。
- [ ] `git add plugin/shared/model.ts plugin/client/workspace-target.ts plugin/client/browser-tabs.ts plugin/client/native-types.ts tools/workspace-target.test.mjs && git commit -m "feat: normalize workspace resources and private placeholders"`

### T04 · 兼容 Board v1、v2 并校验 v3（A1、A3、A6）

**新增**　`plugin/shared/workspace-schema.ts`、`tools/workspace-model.test.mjs`。**修改**　`plugin/shared/model.ts:63–140,183–207`、`tools/model.test.mjs:272–280`、`tools/mobile-home.test.mjs:55`、`tools/subagent-navigation.test.mjs:76,147`。

- [ ] 保留独立 v2 固定输入，两组、非默认宽度、有活动 Tab 和 pane.state。验证 `restoreBoard(v2)` 得到 `{...v2,version:3}`，再次恢复完全相同。新增 v1、空绑定、重复绑定、跨工作区混入、孤儿 follow、活动项指向虚拟条目、负代次及未知版本用例。
- [ ] 运行 `node --test tools/workspace-model.test.mjs`，预期 v2 没有迁移。旧版固定输入仍写 1 或 2，仅更新代表当前版的测试数据与 v1 升级断言。
- [ ] 新增下列存储契约的 Zod schema。`workspace-schema.ts` 不反向导入 model 的运行时值，目标解析通过 schema 工厂参数传入。旧数据无 `followedBy` 一律是手动项。

```ts
type SourceEntry = {
  id: string
  sourceIds: string[]
  target?: Target
  paneId?: string
  beforeId?: string
  hidden: boolean
  reason?: "device" | "unsupported"
}
type WorkspaceBinding = {
  id: string
  workspaceId: string
  name: string
  deviceId: string
  epoch: number
  entries: SourceEntry[]
}
```

- [ ] `Group.binding?` 记录上面的绑定，`Pane.followedBy?` 仅记录所属绑定 ID。`sourceIds` 为同一打开周期内的稳定不透明 ID，设备私有 ID 映射留在本机。目标或占位原因至少具备其一。`paneId` 引用外组即定位项，`beforeId` 表示插在该真实 Tab 前，缺省排末尾。隐藏项不占真实位置。
- [ ] 在原 `superRefine` 之外检查主机内 workspaceId 唯一、绑定 ID 唯一、epoch 为正整数、组内同工作区、条目 ID 和来源不重复、锚点及引用有效。真实 Pane 只归一个组。给 `emptyBoard` 和严格写入 schema 用 `version:3`。仅迁移函数接受旧版本，v1 先走原来的一资源一组逻辑，迁移后再跑完整校验。未知或损坏版本返回错误，不回写空板。
- [ ] 运行 `node --test tools/workspace-model.test.mjs tools/model.test.mjs tools/mobile-home.test.mjs tools/subagent-navigation.test.mjs tools/board-sync.test.mjs`，预期全部通过。
- [ ] `git add plugin/shared/model.ts plugin/shared/workspace-schema.ts tools/workspace-model.test.mjs tools/model.test.mjs tools/mobile-home.test.mjs tools/subagent-navigation.test.mjs && git commit -m "feat: migrate Deck layouts to validated board v3"`

### T05 · 分离本地缓存与主机迁移，封住旧版写入（A1、A8、A9）

**新增**　`plugin/client/board-cache.ts`、`tools/board-cache.test.mjs`、`tools/workspace-settings.test.mjs`。**修改**　`plugin/shared/board-sync.ts:16–70,113–154`、`plugin/server/board-sync.ts:10–44`、`plugin/client/board-state.ts:66–86,112–125,235–306`、`plugin/client/board-sync.ts:41–78,120–176,222–252`、`tools/board-sync.test.mjs`。

- [ ] 按 T18 的设置存储测试主体先写 `tools/workspace-settings.test.mjs`。运行 `node --test tools/workspace-settings.test.mjs`，在原始 v1.7.0 上预期 v3 保存失败。在 T04 之后预期旧设置仍会接受空对象或缺字段写入，触发拒写断言失败。
- [ ] 在现有模拟主机中验证设置版本 1 → 2 与 Board 版本 2 → 3 分开迁移。写入契约拒绝 v2，绝不能把旧请求当存储迁移。添加本地和共享交替切换、旧手机先上线、单个空绑定不会被桌面 seed 覆盖、损坏缓存零写入用例。
- [ ] 运行 `node --test tools/board-sync.test.mjs tools/board-cache.test.mjs`，预期原版本、缓存覆盖或丢失保护断言失败。
- [ ] 分出读快照、严格保存、初次加载三个契约。读端允许空值以承接旧手机卡片。保存端使用 `z.strictObject({sequence:z.number().int().nonnegative(),board:boardSchema.transform(shareBoard),desktopLayout:z.boolean()})`，三个字段必填。旧存储只经设置版本 2 的 `migrate` 迁移，保留 sequence、desktopLayout。先注册旧手机设置并发起读取，再注册 Board。旧 board 为 null 时用预读卡片与主机作用域占位 ID 走 `initialDeckBoard`，客户端按现有 localizeBoard 替换主机别名。迁移回调中禁止再发起排在自身之后的 settings.read，避免阻塞串行队列。旧卡片读取失败时终止该次迁移。
- [ ] 在 `registerDeckBoard` 为每个安装单独创建设置定义。宿主 0.23 的读取和自动写 RPC 均调用同一 schema。注册后立即串行读取，读到已有布局或首次校验有效的完整写入后关闭空值初始化通道。只有尚无持久布局时允许精确空对象作为缺省读取输入，返回初始化空快照。禁止非空对象缺字段走初始化逻辑。首次读取异常则锁定写入并报告。保留自动 RPC，不重复注册，不能只改客户端输入。用实际设置存储验证首次读取两次、首次保存、重启、迁移后再读。若宿主无法保证该顺序，禁用该版本的绑定迁移。
- [ ] 已绑定的模拟主机依次以有效 revision 提交 v2、`board:null`、缺 board、空对象。断言全部拒绝，原绑定、revision 和通知次数不变。旧格式返回带升级提示的 invalid，未升级客户端能否呈现提示在 T18 实测。新版客户端遇到旧主机或永久版本错误时停止 v3 写入重试，保留可用的本地单项加入。暂时断网仍复用原排队恢复。
- [ ] 本地存储采用独立的 `paseo-deck:v3:local:<hostId>` 和 `paseo-deck:v3:shared:<hostId>`。仅首次迁移读旧 key，先校验再另存，保留旧值。遇到坏数据将该源标为只读错误，手动重试成功前禁写。切换共享模式先释放旧会话，禁止用本地独立布局回填共享板。任一绑定视为有效桌面布局，禁止重新 seed。
- [ ] 在 `shareBoard` 对 Pane 与 entries 同步做白名单序列化，过滤 state、setup、未经核准的面板参数、临时预览链接和私有标题。设备专属跟随项只保留占位、归属及稳定引用，源设备按 ID 恢复本机实际内容。保留旧版手动浏览器和草稿的必要不透明 ID 与显式分享链接。`localizeBoard` 比较新增归属字段，避免手动提升被引用复用吞掉。
- [ ] 测试向私有字段放入 `PRIVATE_TEST_MARKER`，断言 `assert.equal(JSON.stringify(shareBoard(board)).includes("PRIVATE_TEST_MARKER"), false)`、二次过滤结果相同、另一端通过 v3 校验、本机内容仍能恢复。运行 `node --test tools/board-sync.test.mjs tools/board-cache.test.mjs tools/agent-auto-title.test.mjs tools/file-preview.test.mjs` 和 `npm test`，预期全部通过。
- [ ] `git add plugin/client/board-cache.ts plugin/client/board-state.ts plugin/client/board-sync.ts plugin/shared/board-sync.ts plugin/server/board-sync.ts tools/board-cache.test.mjs tools/board-sync.test.mjs tools/workspace-settings.test.mjs && git commit -m "feat: separate v3 cache migration from host writes"`


## Chunk 2: 绑定、跟随和用户操作

依赖 T02–T05。先完成纯 Board 操作，再接入多窗口和共享同步。每个操作接收最新 Board 和不可变意图。新 ID 在进入 `editBoard` 前一次分配，重放时只查表，不读时钟、不调用宿主、不弹确认框。无需重绘或持久化时返回原对象。

### T06 · 预览与原子绑定（A2、A3、A4、A6）

**新增**　`plugin/shared/workspace-binding.ts`、`tools/workspace-binding.test.mjs`、`tools/workspace-fixture.mjs`。**复用**　`plugin/shared/model.ts:155–163,208–265`、`plugin/shared/layout.ts:123–163`。

- [ ] 在 fixture 导出下列确定性测试数据。测试文件导入 `node:test`、`node:assert/strict`、`addPane/emptyBoard/boardSchema` 和本任务新增函数。其余任务直接导入 fixture，避免另造一套模型。

```js
export const pane = (id, workspaceId = "w") => ({
  id, serverId: "host", workspaceId, workspaceName: workspaceId, title: id,
  target: { kind: "agent", agentId: id }
})
export const join = {
  workspaceId: "w", name: "订单", deviceId: "desk", bindingId: "bind-1",
  groupId: "right", focus: "group-main", moveExisting: false,
  entries: ["a","b","c","d"].map(id => ({
    id: "entry-" + id, sourceIds: ["source-" + id], pane: pane(id)
  })),
  focusedEntry: "entry-b"
}
```

- [ ] 先写以下断言，再运行 `node --test tools/workspace-binding.test.mjs`，预期缺少绑定函数。

```js
test("join once, reuse the existing agent, keep the free split", () => {
  const initial = addPane(emptyBoard, pane("a"))
  const next = bindWorkspace(initial, join)
  assert.deepEqual(next.groups.map(g => g.tabIds), [["a"], ["b","c","d"]])
  assert.equal(next.groups[1].activeTabId, "b")
  assert.equal(next.groups[1].binding.entries[0].paneId, "a")
  assert.equal(bindWorkspace(next, join), next)
  assert.equal(boardSchema.safeParse(next).success, true)
})
```

- [ ] 实现 `previewWorkspace(board, intent)`，先查已绑定，再找当前空自由组、视觉顺序首个空自由组，否则在末尾创建独立组。无空位且达到 `MAX_SPLITS` 时返回 blocked。返回目标组、将新增、将定位、占位、可移入的真实 ID 和快照签名。签名包含工作区、目标位置、有序目标及移动项身份。
- [ ] 实现 `bindWorkspace(board, intent)`。命中已有绑定直接返回。确认过的签名或候选集合变化时返回可区分的预览过期错误，不做部分移动。归拢仅限真实命中且已确认的独立项，保留 ID、state、手动归属和已有 opener 关系。不允许把未确认的 inspector 连带迁移，无法成对移动时留在原处并标注原因。
- [ ] 一次构建目标组并填充 entries。没有对应 Pane 的支持项创建 `followedBy=binding.id`，已有项默认仅引用。虚拟项挂到下一个真实项前。初始焦点优先来源活动项，其次首个真实项，再次 null。调用既有布局协调与自动均分逻辑。重复加入在 UI 中定位，不写第二份绑定。
- [ ] 补测全空、8 屏有／无可用空位、同名不同 ID、两个来源同时提交、归拢后状态不变、取消预览、过期目标。运行 `node --test tools/workspace-binding.test.mjs tools/deck-entry.test.mjs tools/empty-group.test.mjs`，预期通过。
- [ ] `git add plugin/shared/workspace-binding.ts tools/workspace-binding.test.mjs tools/workspace-fixture.mjs && git commit -m "feat: preview and bind a workspace to one split"`

### T07 · 收敛来源快照与目标变化（A5、A8、A12）

**新增**　`plugin/shared/workspace-reconcile.ts`、`tools/workspace-reconcile.test.mjs`。**复用**　T03 的资源键和 T06 的 fixture。

- [ ] 在已绑定布局上发送以下序列。先让用户把 d 移到 b 前并激活 c，再收到来源顺序变化和新 e。预期真实顺序 `d,b,c,e`、焦点 c。再关闭 c 选 e，关闭 e 选 b。两次传入同一快照，第二次必须 `assert.strictEqual(after, before)`。
- [ ] 运行 `node --test tools/workspace-reconcile.test.mjs`，预期缺少 `reconcileWorkspace`。
- [ ] 给每次已确认快照生成带来源身份的不可变事件。用下列条件在纯函数入口拒绝旧事件。后续处理只针对命中的组。

```ts
type Stamp = { bindingId: string, deviceId: string, epoch: number }
export function currentSource(board: Board, stamp: Stamp) {
  return board.groups.find(({ binding: b }) =>
    b?.id === stamp.bindingId && b.deviceId === stamp.deviceId &&
    b.epoch === stamp.epoch)
}
```

- [ ] 对同一规范目标汇总来源 ID。用目标和来源连续性判断同一次打开。保留旧隐藏标记和存活标签相对顺序，最后一个来源消失才删除关联。新开周期清除旧隐藏记录，新项按批次顺序追加。未确认及无变化的快照不提交。
- [ ] 删除只作用于该绑定的跟随 Pane。手动项保留，活动项消失选右邻再左邻。无真实项保留绑定和 null 焦点。原组没有真实项时，收到首批可用标签选中其中第一项。分别从空组、只有定位入口、只有占位的组追加两个真实项，逐次断言焦点和 v3 校验有效。每次校正定位入口及锚点，避免已删除 ID 被引用。更新名称时不丢失原 Pane 的设备状态。
- [ ] 导出统一 `retargetWorkspacePane`。同一来源 ID 换目标按一次移除和新增处理。可关联的草稿转 Agent 沿用原 Pane ID、手动优先。若 Agent 已存在，将条目改指已有 Pane，只移除多余跟随视图。旧草稿与新目标须分开判断未保存内容。为原生事件先到和 Deck 回调先到各写一例。
- [ ] 回归重复来源只关一个、同文件不同行号、隐藏目标替换、仅切焦点、失效来源代次。运行 `node --test tools/workspace-reconcile.test.mjs tools/workspace-binding.test.mjs tools/model.test.mjs`，预期通过。
- [ ] `git add plugin/shared/workspace-reconcile.ts tools/workspace-reconcile.test.mjs && git commit -m "feat: reconcile workspace tabs without stealing focus"`

### T08 · 隐藏、恢复、关闭与解绑（A5、A7、A10）

**新增**　`plugin/shared/workspace-actions.ts`、`plugin/shared/workspace-strip.ts`、`tools/workspace-actions.test.mjs`。**修改**　`plugin/shared/model.ts:266–334`、`plugin/client/split-menu.ts:127–143`。

- [ ] 构造 `[定位 a, 真实 b, 占位 x, 真实 c]`。关闭 b 左侧只能隐藏定位入口，a 仍在原分屏。关闭所有后，绑定仍在，旧来源快照不能重新打开 b 和 c。恢复 b 后仍是跟随项。执行 `node --test tools/workspace-actions.test.mjs`，预期缺导出。
- [ ] 从 `group.tabIds` 按锚点插入虚拟项，得到 `tab | locate | placeholder` 的显示列表。仅真实 tab 参与 activeTabId、数字键、面板挂载和状态计数。关闭左右、其他从显示列表计算范围，返回两组 ID，即本组真实 Pane 与虚拟 entry。定位项永不向外组转发关闭。
- [ ] 实现 `hideEntry`、`restoreEntry` 和 `closeSelection`。跟随项先隐藏条目再释放视图。手动项仅移除视图时也隐藏仍在来源的关联，避免自动回弹。主动恢复在最新 Board 上重新去重，跨组已有时转定位。批量意图只包含确认过的 ID 和目标身份，不影响确认后新到的标签。
- [ ] 实现 `detachWorkspace`。解绑按 bindingId 找组，清理跟随项，组内手动项就地转自由组。按设置折叠空组，确保保留至少一个有效组。独立处理确凿的工作区删除或归档，清除对应主机下的所有引用。手动解绑不调用归档、结束终端或原工作区关闭接口。
- [ ] 在 `removeEmptyGroup`、`closeBoardTabs`、`closeConfirmedTabs` 排除空绑定组。只在无绑定且无真实标签时才执行原有的重置单屏分支。测试带手动项解绑、空组解绑、全关期间并发新增、已隐藏源重新打开、失效锚点。运行 `node --test tools/workspace-actions.test.mjs tools/empty-group.test.mjs tools/split-menu.test.mjs tools/workspace-reconcile.test.mjs`，预期通过。
- [ ] `git add plugin/shared/workspace-actions.ts plugin/shared/workspace-strip.ts plugin/shared/model.ts plugin/client/split-menu.ts tools/workspace-actions.test.mjs && git commit -m "feat: separate hiding a tab from detaching a workspace"`

### T09 · 统一单项加入、拖动和预设排版（A1、A6）

**修改**　`plugin/shared/model.ts:223–265,335–392`、`plugin/shared/layout.ts:283–350,411–692`、`plugin/client/deck-entry.ts:45–126`、`plugin/client/subagent-navigation.ts:45–116`、`plugin/client/split-menu.ts:43–125`。**新增**　`tools/workspace-layout.test.mjs`。

- [ ] 写入场景「空绑定组 + 已使用自由组」，单项自动加入必须跳过空绑定组。再测第 8 屏时从绑定组拖出最后一项不得创建第 9 屏。运行 `node --test tools/workspace-layout.test.mjs`，预期原逻辑错误使用空绑定或错误计算数量。
- [ ] 在 `resolveDeckDestination` 增加明确意图 `free | bound`。默认 free，先全局去重，再按当前、最近聚焦、首个自由组寻找可用位置。保留自动／当前／新分屏偏好，无自由组且容量允许才创建。单独记录最后聚焦自由组，不用绑定组覆盖。批量、子 Agent 相邻打开及原生加入复用同一判定。
- [ ] 在 `addPane`、`moveTab` 校验目标工作区。跨工作区禁止落入绑定组。人工拖出转手动并保留原处定位，拖入限同工作区，组内重排保持归属。原始布局操作和上层意图分开，避免内部 move 调用 removeTab 时触发隐藏。拖放、菜单和实际执行使用同一容量判定。
- [ ] 修改 `canSplitTab/splitTab`。保留原组的条件含绑定、配置保留空组或移出后仍有其他标签。保留原组时新格净增 1，否则为 0。边缘创建的是自由组。组内最后一个绑定标签允许向自身边缘拆分，原绑定仍在。
- [ ] 预设先为每个绑定组分配完整的一格，按视觉顺序保留 ID 和内部 Tab 顺序。在余下格子上复用现有自由项分配，保留 inspector 与 opener 成对。禁用条件用下列函数，UI 和执行时都检查。

```ts
export function minimumSlots(board: Board) {
  const bound = board.groups.filter(g => g.binding).length
  const free = board.groups.some(g => !g.binding && g.tabIds.length > 0)
  return Math.max(1, bound + Number(free))
}
```

- [ ] 覆盖 8 屏、全绑定、多个空组、跨工作区子 Agent、预设不足与 inspector。运行 `node --test tools/workspace-layout.test.mjs tools/deck-entry.test.mjs tools/layout.test.mjs tools/layout-change.test.mjs tools/subagent-navigation.test.mjs tools/split-drag.test.mjs tools/split-menu.test.mjs`，预期通过。
- [ ] `git add plugin/shared/model.ts plugin/shared/layout.ts plugin/client/deck-entry.ts plugin/client/subagent-navigation.ts plugin/client/split-menu.ts tools/workspace-layout.test.mjs && git commit -m "feat: reserve bound splits during placement and reflow"`

### T10 · 单窗口来源写入权（A3、A8、A11）

**新增**　`plugin/client/workspace-writer.ts`、`tools/workspace-writer.test.mjs`。**修改**　`plugin/client/web.ts` 的平台适配区。**核对**　`plugin/client/board-state.ts:50–64`。

- [ ] 用两个共用 deviceId 的假窗口和可控制释放的锁测试。首窗口得到写入权，第二窗口不能提交空快照。释放后第二窗口须等来源就绪并完成 epoch 变更才可提交。运行 `node --test tools/workspace-writer.test.mjs`，预期缺实现。
- [ ] Web 端只在平台检查后读取可选 `navigator.locks.request`，通过结构类型注入，不全局启用 DOM 类型。锁名称包含插件、主机、local/shared 作用域和 workspaceId。新绑定前先取锁，持有到解绑、模式切换、退出或卸载。排队等待可取消。不可用时禁用新绑定，已有分屏保留快照并显示重试，禁止仅凭 localStorage 认领。
- [ ] 第一个绑定的 epoch 为 1。接替者通过下列比较更新，条件失配则重新读取。仅收到本次版本成功保存的确认后才能推送快照。本地模式在锁内重读本地版本并保存。异步调用返回时检查窗口仍持锁，失效即丢弃。

```ts
export function advanceEpoch(board: Board, stamp: Stamp): Board {
  const owner = currentSource(board, stamp)
  if (!owner?.binding) return board
  const binding = { ...owner.binding, epoch: stamp.epoch + 1 }
  return { ...board, groups: board.groups.map(g =>
    g === owner ? { ...g, binding } : g) }
}
```

- [ ] 测试锁缺失、持有者退出、取消等待、旧代次延迟到达、其他设备即使可获得本地锁也不成为来源。运行 `node --test tools/workspace-writer.test.mjs tools/workspace-reconcile.test.mjs`，预期只有获准窗口产生自动写入。
- [ ] `git add plugin/client/workspace-writer.ts plugin/client/web.ts tools/workspace-writer.test.mjs && git commit -m "feat: serialize workspace following across windows"`

### T11 · 订阅、版本冲突与生命周期（A3、A5、A8、A11）

**新增**　`plugin/client/workspace-follow.ts`、`tools/workspace-follow.test.mjs`。**修改**　`plugin/index.client.tsx:38–66,118–131`、`plugin/client/board-state.ts:174–323`、`plugin/client/board-sync.ts:106–275`、`tools/board-sync.test.mjs`。

- [ ] 基于原模拟主机制造两客户端同时绑定、断网后用户拖出、绑定已解除时旧事件重放。预期一个绑定、零复活、手动标签保留。运行 `node --test tools/workspace-follow.test.mjs tools/board-sync.test.mjs`，确认原实现缺少代次和确认通道。
- [ ] 让同步队列支持跟随事件的有效性检查及提交回执。普通 `editBoard` 的同步返回值不变。为认领写入和绑定确认提供独立的带回执入口，按本轮实际写入批次确认，区分 saved、stale、rejected、disposed。在冲突重读后对最新板重算，不把乐观发布或任意一次 ready 当提交成功。断线时只合并相邻且同一来源、同一打开周期的冗余快照，用户操作、来源关闭再打开、目标替换均分隔批次。保持各批次的原始顺序。
- [ ] 补测离线队列收到来源新增 b、用户将 b 拖到自由分屏、来源关闭 b、恢复连接时又遇到版本冲突。断言前三项按原顺序重放，b 留在自由组且没有 `followedBy`，绑定组没有 b 的失效入口。
- [ ] 每次排队、重放、发出写入前检查活动作用域、锁、bindingId、deviceId、epoch。原生快照只能通过 T07 更新已有组。旧事件失效只撤销对应乐观效果，其他用户操作继续。新建冲突由 T06 根据最新工作区 ID 决定定位或要求重确认。
- [ ] 用 `installDeckBoardSync` 的连接生命周期管理每个主机和绑定的订阅，首次挂载侧栏、原生入口或主屏仅连接一次。先订阅后读取，序号较小的异步结果忽略。重复来源变更合并，离开主屏仍工作。主机变化、切换模式、解除、卸载时注销订阅、计时器、锁和未完成回执。
- [ ] 对独立布局在跨窗口本地写入时使用主机级短临界区，重新读取持久版本、重放当前意图并发布。跟随长锁与保存短锁使用不同名称，顺序固定为先跟随后保存，不在临界区内等待 UI。验证两个本地窗口同时写手动项和来源项不会用旧缓存覆盖。
- [ ] 模拟手机无布局权限、断线时收到空快照、连续订阅关闭、两来源切换和重试。确认解绑后事件计数归零。同一数据第二次通知时写次数不变。运行 `node --test tools/workspace-follow.test.mjs tools/workspace-writer.test.mjs tools/board-sync.test.mjs tools/board-cache.test.mjs` 与 `npm test`，预期通过。
- [ ] `git add plugin/index.client.tsx plugin/client/board-state.ts plugin/client/board-sync.ts plugin/client/workspace-follow.ts tools/workspace-follow.test.mjs tools/board-sync.test.mjs && git commit -m "feat: replay workspace events against the latest Deck revision"`

### T12 · 本地保留未保存内容（A7、A13）

**新增**　`plugin/client/pending-edits.ts`、`plugin/client/pending-edits-view.tsx`、`tools/pending-edits.test.mjs`。**修改**　`plugin/client/board.tsx:186–194,1434–1494,2362–2391`、`plugin/client/pane-frame.tsx:646–791`、`plugin/client/board-state.ts:112–147`。移动端接入见 T16。

- [ ] 用 mock 属性读取器构造远端解绑删除编辑中文件、目标原地替换、干净面板、未知草稿和主动关闭取消。运行 `node --test tools/pending-edits.test.mjs`，预期缺本地保留逻辑。
- [ ] 在发布新板之前向本机已挂载的面板注册表送出 old/new 差异。删除或换目标时以原生 tabId 查询 `getPanelInstanceAttributes`。对 modified、未完成草稿或状态未判明的已访问编辑器先保留。主动操作走运行中与未保存确认，确认放弃的精确版本免留存。任何取消都恢复暂停保存回调，零部分关闭。
- [ ] 临时视图存在客户端内存，不入 Board、不占分屏。将同一父节点下的渲染列表改为「正常面板 + 待处理面板」，保持原 React key、nativeTabId、编辑器和工作区上下文不变。若同 ID 已换成新目标，给新实例分配新的挂载标识。避免先卸载再试图从 Pane.state 还原正文。
- [ ] 按主机、Pane ID 和挂载实例标识分派 `onState`、`onClose`、`onRetarget` 与异步保存回调。旧实例只能改自己的本地记录，释放标识后忽略所有迟到回调。测试同 ID 的旧编辑器先后发出上述事件，断言新目标及整个共享 Board 不变。
- [ ] 接入「有未保存内容 · 继续编辑」常驻入口。恢复编辑时仍在原实例上操作，保存成功或用户明确放弃才释放。保存失败或原工作区不可用时保留可恢复内容和复制入口，不触发自动回写或自动丢弃。
- [ ] 验证满 8 屏、保存失败、重试成功、同 ID 换目标和远端解绑后再次收到同一布局。运行 `node --test tools/pending-edits.test.mjs tools/workspace-actions.test.mjs tools/composer-draft-sync.test.mjs`，预期原板不增加任何临时项。真实组件是否保留由 T18 双端复验。
- [ ] `git add plugin/client/pending-edits.ts plugin/client/pending-edits-view.tsx plugin/client/board.tsx plugin/client/pane-frame.tsx plugin/client/board-state.ts tools/pending-edits.test.mjs && git commit -m "feat: keep unsaved Deck views alive after external removal"`

## Chunk 3: 桌面与移动端接入、联调和交付

依赖 T06–T12。T13 创建可注入的加入控制器，T14–T16 先接入绑定组的展示与操作保护，T17 才开放新增入口。在 T18 验证实际宿主、版本迁移和多端行为。以下每个 UI 任务先在纯函数层锁定行为，再验证真实手势和宿主回调。

### T13 · 统一加入请求与新建工作区意图（A1、A2、A3、A4）

**新增**　`plugin/client/workspace-join.ts`、`tools/workspace-join.test.mjs`。**修改**　`plugin/client/native-entry-state.ts:1–80`、`plugin/client/deck-entry.ts:18–43`、`tools/native-entry.test.mjs`、`tools/deck-entry.test.mjs`。

- [ ] 复用 native-entry 的测试数据，保留原有三参数调用。增加第四个回调，验证无需等到首个 Agent。

```js
for (const first of ["agent", "workspace"]) {
  test("workspace intent is consumed once, first " + first, () => {
    const selected = { clientId: "this-device", requestId: "w1", destination: "workspace" }
    const w = workspace({ metadata: { [NATIVE_DECK_JOIN]: selected } })
    const ids = []
    const input = createNativeWorkspaceJoins("this-device", assert.fail, assert.fail,
      ws => { ids.push(ws.id) })
    if (first === "agent") input.agent(agent())
    input.workspace(w)
    assert.deepEqual(ids, ["workspace"])
    input.agent(agent())
    input.workspace(w)
    assert.deepEqual(ids, ["workspace"])
  })
}
```

- [ ] 运行 `node --test tools/native-entry.test.mjs`，预期新增用例没有消费意图。再加外部 clientId、旧 syncSeq、后台工作区、自动绑定异步失败只提示一次的用例。
- [ ] 保持 `NATIVE_DECK_JOIN` 键不变。仅把创建意图的 destination 扩为 `DeckDestination | "workspace"`。原首个 Agent 回调继续只接受 `DeckDestination`。验证工作区可用与 requestId 后，workspace 分支先消费、后调用，再直接返回。同步异常及 Promise 拒绝均交给 reportError，不自动循环重试。
- [ ] 在 deck-entry 中增加 `workspaceMembership(board, serverId, workspaceId)`，返回 `{ groups: number[], bound?: number }`。仅从已定位到该主机的 Board 读取，groups 排除已绑定的编号。加用例验证空绑定可定位、同名工作区不串联、分屏重排后编号更新。保留旧 `workspaceDeckGroups` 的调用契约。
- [ ] 在新测试中注入假源、假锁、内存 Board、提交回执和导航记录。覆盖已绑定直接定位不读源、能力不足、已满、用户取消、提交前位置或可移动资源变化、锁竞争、保存失败。运行 `node --test tools/workspace-join.test.mjs`，预期控制器缺失。
- [ ] 加入控制器以主机及布局作用域隔离。`prepare` 先查绑定，命中只定位。新绑定须通过能力与容量校验，再读取 T02、T03 的就绪结果，返回 T06 预览和一次性请求 ID。未就绪显示等待和重试。仅在内存保存意图，预览期间不占用写锁。
- [ ] `confirm` 先监听已提交的 Board，再立即复查绑定并申请 T10 可取消的锁。等待期间其他窗口已完成绑定就终止排队、消费本次请求并定位该组，不等待持有者退出。若同时获得锁，以请求是否已消费及最新已提交版本为准，失效者立即释放。独立布局用同源存储变更通知并在锁内复读。所有返回路径都移除临时监听，不用本窗口未提交的乐观状态判定成功。
- [ ] 获得锁后重读最新 Board 与源。已有绑定则只定位。签名变化时释放锁、重画预览，明确要求重新确认。提交使用 T11 回执，saved 后把锁移交订阅并定位目标。冲突、取消、异常、切主机时丢弃请求并释放临时资源，不能遗留空组。并发点击共享同一提交结果。
- [ ] 补测两窗均完成预览，首窗绑定成功且持续持锁，次窗确认后无需等待释放即可定位。分别覆盖次窗在首窗提交前后开始申请锁，断言解绑时两个队列都无待提交意图，来源不会被重建。对锁暂停、主机断开提供取消和显式重试。
- [ ] `automatic` 复用同一校验，不移入独立项、不弹预览、不强制跳转。工作区 ID 已可用就开始等待就绪，确认空主区也能绑定。失败保留新工作区并提供手动重试。后续首个 Agent 只由来源通知创建一次。
- [ ] 运行 `node --test tools/native-entry.test.mjs tools/deck-entry.test.mjs tools/workspace-join.test.mjs tools/workspace-creation.test.mjs`，预期原有单项和新增整组用例全部通过。
- [ ] `git add plugin/client/workspace-join.ts plugin/client/native-entry-state.ts plugin/client/deck-entry.ts tools/native-entry.test.mjs tools/deck-entry.test.mjs tools/workspace-join.test.mjs && git commit -m "feat: coordinate workspace binding and native creation intents"`

### T14 · 桌面 Tab 栏与限定工作区的资源选择（A2、A4、A5、A6）

**新增**　`plugin/client/workspace-strip.tsx`、`tools/workspace-strip.test.mjs`。**修改**　`plugin/shared/workspace-strip.ts`、`plugin/client/pane-frame.tsx:42–250`、`plugin/client/board.tsx:165–256,650–722,1986–2126,2163–2391,2503–2535`、`plugin/client/resource-picker.tsx:237–264,440–501,564–604`、`plugin/client/workspace-actions.tsx:55–232`、`plugin/client/sidebar-item.tsx`。

- [ ] 从 T06 示例构造两个组，在第二组追加不支持面板。断言显示顺序为 `locate(a), tab(b), tab(c), tab(d), placeholder`，实际挂载候选为 b、c、d，侧栏中 a 仅计一次。重排分屏后定位文案更新。执行 `node --test tools/workspace-strip.test.mjs`，预期缺少展示字段。
- [ ] 扩展 T08 的纯展示函数。给每项分配 `tab/<paneId>` 或 `entry/<bindingId>/<entryId>` 的稳定键。定位时从最新 groups 求目的组和编号，失效入口刷新或禁用。只对真实项建立拖动锚点、数字快捷键和运行状态。隐藏项仅出现在恢复菜单。
- [ ] 在既有 TabStrip 起始位置显示项目图标、工作区名和绑定标识。窄栏省略名称，保留 tooltip 和 accessibilityLabel。定位按钮聚焦已有面板，切换放大组时也能到达。占位说明原因并提供「在原工作区打开」。沿用首次访问挂载规则，不能为虚拟条目分配原生 tabId。
- [ ] 空绑定组保留名称、＋、新建 Agent、终端、文件和重试动作。分屏菜单使用绑定的 workspaceId 获取脚本、外部打开和插件操作，Agent 专属动作仅在存在当前 Agent 时显示。来源异常仍可操作原有标签，显示「无法更新 · 重试」。
- [ ] 给 `WorkspaceResourcePicker` 增加显式的绑定作用域。按 workspaceId 限定浏览、搜索、选择、创建和 `openAllRunningAgents`。在 `chooseTarget/chooseTargets` 提交时再次校验最新绑定 ID 和工作区，目标已变时停止。手动选择本组跟随项提升为手动，命中别组项仅定位。
- [ ] 在绑定组菜单提供「添加到自由分屏」，即使全部组都绑定也能进入跨工作区选择。按 T09 投递，无可用位置提示「请先腾出一个自由分屏」。容量不足时在创建真实资源之前拦截。空绑定不能当自由位置。
- [ ] 验证限定搜索、批量、跨组定位、隐藏恢复、无活动项和全绑定情况。运行 `node --test tools/workspace-strip.test.mjs tools/workspace-actions.test.mjs tools/workspace-layout.test.mjs tools/agent-picker.test.mjs tools/project-picker.test.mjs tools/workspace-scripts.test.mjs tools/toolbar.test.mjs`，预期通过。
- [ ] `git add plugin/client/workspace-strip.tsx plugin/shared/workspace-strip.ts plugin/client/pane-frame.tsx plugin/client/board.tsx plugin/client/resource-picker.tsx plugin/client/workspace-actions.tsx plugin/client/sidebar-item.tsx tools/workspace-strip.test.mjs && git commit -m "feat: render bound workspace tabs and scope the resource picker"`

### T15 · 桌面关闭、解绑、拖动与资源事件（A5、A6、A7、A10、A12、A13）

**新增**　`plugin/client/workspace-close.ts`、`tools/workspace-close.test.mjs`。**修改**　`plugin/client/board.tsx:358–404,750–821,952–1179,1189–1389,1434–1760`、`plugin/client/tab-context-menu.tsx:167–258`、`plugin/client/pane-frame.tsx` 的 Tab 操作、`plugin/client/tab-drag-layer.tsx`、`plugin/client/web.ts:823–1117`、`plugin/client/native-entry.tsx:170–279`。**复用**　`plugin/client/split-menu.ts` 的布局判定。

- [ ] 在关闭测试中使用 T06 的 pane。验证单项、批量和移除视图三种范围，跟随项即使配置为归档 Agent 或结束终端也不调用底层 API。执行 `node --test tools/workspace-close.test.mjs`，预期缺少决策函数。

```js
test("a followed tab cannot inherit destructive close preferences", () => {
  const agent = { ...pane("a"), followedBy: "bind-1" }
  const terminal = { ...agent, target: { kind: "terminal", terminalId: "t" } }
  assert.equal(closeIntent(agent, "single", "archive"), "hide")
  assert.equal(closeIntent(terminal, "single", "kill"), "hide")
  assert.equal(closeIntent(pane("a"), "all", "archive"), "remove")
  assert.equal(closeIntent(pane("a"), "single", "archive"), "archive")
})
```

- [ ] 在任何 archive、kill 或 removeTab 调用之前执行下列判断。导出同一函数供 T16 使用，调用方按目标类型传入偏好。

```ts
export function closeIntent(pane: Pane,
  scope: "single" | "all" | "related" | "removeOnly",
  preferred: "archive" | "kill" | "remove") {
  if (pane.followedBy) return "hide"
  if (scope !== "single") return "remove"
  if (pane.target.kind === "agent" && preferred === "archive") return "archive"
  if (pane.target.kind === "terminal" && preferred === "kill") return "kill"
  return "remove"
}
```

- [ ] 将关闭按钮、快捷键、右键和批量入口汇入 T08 的同一选择集合。右键菜单的左右范围按显示列表计算。空绑定组按关闭键只聚焦＋。全关即使仅有虚拟项也可用。先确认所有运行中任务和脏编辑器，再提交一次。取消及提交失败时恢复暂停的保存。确认窗口打开期间新到项保留，已变更目标不可套用旧确认。
- [ ] 绑定组菜单增加「显示隐藏标签」。将「关闭分屏」替换为「从 Deck 移除工作区」。确认中列出删除的跟随项及保留的手动项。复核绑定与清单后调用 T08，清单变化则重确认。回到真实标签或空组的＋。保留均分、放大，显示预设不可用的原因。
- [ ] 让 `dropOnTarget`、边缘预览、右键移动和快捷拆分复用 T09 的可行性判断，放下时再算一次。拖动索引按目标前方真实 Tab 数转换，排除虚拟项和正在拖动项。非法落点不显示有效高亮、不更新 Board。不同工作区的子 Agent 及插件目标走自由分屏。
- [ ] `observeBrowserTabs` 对已绑定工作区停止自动追加和推断关闭，改由 T11 单路接收。保留原手动浏览器生命周期。Deck 的 `retarget`、草稿转正式 Agent、原生打开回调走 T07，换目标前走 T12。核对 inspector 与 opener 同步移动和关闭行为。
- [ ] 将明确的工作区删除、归档、Agent 归档、终端结束与普通目录缺项分开。`workspace_update/remove` 需要核对事件契约，可能仅退出查询结果时先刷新工作区，只有确证失效才清理。收到改名按 ID 更新。对外部事件先触发 T12，不绕过待编辑保护。
- [ ] 用 spy 确认跟随、批量和解绑调用 archive/kill 均为 0，手动单项仍遵循偏好。运行 `node --test tools/workspace-close.test.mjs tools/workspace-actions.test.mjs tools/pending-edits.test.mjs tools/browser-tabs.test.mjs tools/split-drag.test.mjs tools/subagent-navigation.test.mjs tools/workspace-reconcile.test.mjs`，预期通过。
- [ ] `git add plugin/client/workspace-close.ts plugin/client/board.tsx plugin/client/tab-context-menu.tsx plugin/client/pane-frame.tsx plugin/client/tab-drag-layer.tsx plugin/client/web.ts plugin/client/native-entry.tsx tools/workspace-close.test.mjs && git commit -m "feat: protect bound tabs across desktop actions and lifecycle events"`

### T16 · 移动端卡片、抽屉和未保存文件（A4、A6、A7、A8、A9、A10、A13）

**修改**　`plugin/client/mobile/home-model.ts:37–114,130–160`、`plugin/client/mobile/home.tsx:239–391,635–697`、`plugin/client/mobile/screen.tsx:142–200,286–369,440–635,867–905`、`plugin/client/mobile/more.tsx:116–199,241–295`、`plugin/client/mobile/picker.tsx:132–318,387–496`、`plugin/client/mobile/panels.tsx` 的 FileDraft 处理、`plugin/client/mobile/workspace-menu.tsx`、`tools/mobile-home.test.mjs`、`tools/mobile-deck.test.mjs`。**核对**　`plugin/client/mobile/agent-navigation.ts`、`plugin/client/mobile/new-agent.ts`。

- [ ] 在 mobile-home 测试导入 `emptyBoard`、T06 的 `bindWorkspace` 与 `join`，加入下例。运行 `node --test tools/mobile-home.test.mjs`，预期单个空绑定被过滤。

```js
test("an empty binding keeps its own mobile section without fake cards", () => {
  const board = bindWorkspace(emptyBoard, { ...join, entries: [], focusedEntry: null })
  const { sections, counts } = homeSections(board, new Map(), defaultHome)
  assert.equal(sections.length, 1)
  assert.equal(sections[0].binding.name, "订单")
  assert.equal(sections[0].count, 0)
  assert.equal(counts.all, 0)
})
```

- [ ] 在 `homeSections` 将原来的多组空态条件改为 `(board.groups.length > 1 || !!group.binding)`，保留原有搜索与筛选条件。section 输出绑定信息，名称和编号在卡片、抽屉和分屏菜单一致。虚拟项在独立操作行显示，不能进入状态计数、待处理列表或上下 Agent 切换序列。
- [ ] `addCards` 和选择器沿用 T14 限定范围。未选中真实项时从 binding 取 workspaceId。原目标失效禁止回退到第一个绑定组。打开、移动、排版和脚本操作遵循 T09。无移动端渲染能力的标签提供原工作区入口，不写空来源快照。
- [ ] 先替换 `more.tsx` 里 ask、submit 的直接归档和结束判断，再接入 `screen.tsx` 的 removeCard、closeTabs、removeFromHome 和解绑。共用 T15，跟随项显示「在 Deck 隐藏」。全关覆盖虚拟项。确认前后复核归属，菜单打开后发生变化时不执行旧的破坏性请求。
- [ ] 撤销记录保留绑定 ID、条目 ID、打开周期及目标。跟随项用 restoreEntry，手动项按原位置恢复并清除对应隐藏。跨端解绑、同名重绑、来源重开与资源已存在时不回放旧快照。补测普通分屏撤销和全绑定时的移动。
- [ ] `FileDraft` 由本机挂载实例持有，远端删除时转入 T12 的恢复入口，关闭抽屉不丢弃内容。验证保存异常、确认放弃和稍后重试。不向其他设备传入未保存正文。缺乏可靠来源能力的客户端只读跟随结果，手动操作按现有可编辑状态执行。
- [ ] 运行 `node --test tools/mobile-home.test.mjs tools/mobile-deck.test.mjs tools/mobile-agent-navigation.test.mjs tools/mobile-new-agent.test.mjs tools/workspace-close.test.mjs tools/pending-edits.test.mjs tools/workspace-follow.test.mjs` 和 `npm test`。预期通过后才允许 T17 开放新增入口。
- [ ] `git add plugin/client/mobile/home-model.ts plugin/client/mobile/home.tsx plugin/client/mobile/screen.tsx plugin/client/mobile/more.tsx plugin/client/mobile/picker.tsx plugin/client/mobile/panels.tsx plugin/client/mobile/workspace-menu.tsx tools/mobile-home.test.mjs tools/mobile-deck.test.mjs && git commit -m "feat: keep workspace bindings safe in mobile Deck"`

### T17 · 开放加入入口和预览确认（A1、A2、A3、A4、A9）

**新增**　`plugin/client/workspace-join-ui.tsx`。**修改**　`plugin/client/workspace-join.ts`、`plugin/client/native-entry.tsx:42–171,281–406`、`plugin/client/resource-picker.tsx:503–532`、`plugin/client/board.tsx` 和 `plugin/client/mobile/screen.tsx` 的屏幕请求处理、`plugin/index.client.tsx:38–131`、`tools/workspace-join.test.mjs`。**复用**　`plugin/client/resource-picker-tree.tsx:361–453` 的 WorkspaceRow、`plugin/client/picker-row-menu.tsx:248–322`、`plugin/client/web.ts:1196–1215`。

- [ ] 在加入控制器测试中分别模拟原生按钮、命令中心、选择器和新建标记。同一请求两次送达只触发一次。对已有单项、已绑定空组、预览取消、无锁、无订阅和满 8 屏分别断言可见动作与反馈。运行 `node --test tools/workspace-join.test.mjs`，预期缺少入口分发与预览模型。
- [ ] 在插件安装时创建 T13 控制器。原生入口在内存登记 hostId、workspaceId、操作位置及一次性请求。向 `client.openScreen({screenId:"main",params:{workspaceJoin:requestId}})` 仅传令牌。主屏核对主机、作用域和待处理请求后消费，组件重挂不重复执行。失效请求、取消和卸载均释放记录。已绑定时直接聚焦目标组，空组也能定位。
- [ ] 保留原有 `join-deck` 按钮、`add-agent-to-deck` 命令、跳转和分屏设置。新增独立的工作区按钮注册与清理，不能依赖单项按钮的 visible。命令中心增加 `context: "workspace"` 的「将当前工作区加入 Deck」，使用 `workspace.hostId` 和 `workspace.id`。缺少按钮能力仍保留命令。绑定能力不足明确提示可单独添加，已有绑定仍能定位。
- [ ] 在 `workspaceActions(id)` 加入「将整个工作区加入 Deck」或「定位到 Deck N」。复用行尾菜单、右键和 Shift+F10，点击工作区行仍选目录。选择器直接调用同一控制器并传入当前操作组，不经全局上次焦点兜底。关闭预览后还原触发控件焦点。
- [ ] 预览使用宿主现有弹层与移动端抽屉，展示名称、目标编号、去重后总数、新增、已有位置、占位原因及不可移动项。仅存在可移动项时展示默认不勾选的归拢开关。切换后即时重算统计。提交期间防双击，过期回执回到新预览。不支持的资源可返回原工作区，绝不显示私有参数。
- [ ] `NewWorkspaceDeck` 增加「整个工作区（独立分屏）」。禁用不支持的新增选项并标明原因。旧「不添加」与首个 Agent 三个位置不变。用 T13 第四回调接入自动绑定。`DeckBadge` 同时显示「Deck 1」和「已绑定 Deck 2」等实际位置。空绑定参与工作区名称更新，遵循原有标题和已读偏好。
- [ ] 使用注入的宿主计数器验证加入动作不调用发消息、启动任务、创建终端或归档接口。运行 `node --test tools/workspace-join.test.mjs tools/native-entry.test.mjs tools/deck-entry.test.mjs tools/workspace-auto-title.test.mjs tools/agent-auto-title.test.mjs tools/menu-placement.test.mjs tools/settings.test.mjs` 与 `npm run typecheck && npm test`，预期通过。
- [ ] `git add plugin/client/workspace-join-ui.tsx plugin/client/workspace-join.ts plugin/client/native-entry.tsx plugin/client/resource-picker.tsx plugin/client/board.tsx plugin/client/mobile/screen.tsx plugin/index.client.tsx tools/workspace-join.test.mjs && git commit -m "feat: offer workspace preview alongside one-click Agent joins"`

### T18 · 真实设置存储、多端验收与使用说明（A1–A13）

**新增**　`docs/superpowers/plans/2026-12-30-workspace-deck-results.md`。**复验**　T05 的 `tools/workspace-settings.test.mjs`。**修改**　`README.zh-CN.md:73–137,164–193,231–267`、`README.md:73–137,164–193,225–261`。**复用**　`tools/plugin-build.test.mjs:11–60` 的宿主运行环境和 `tools/demo.mjs:12–29,108–118`。验收记录在实际测试时新建。

- [ ] 在 T05 开发时先运行本任务的设置契约用例，初始用例对旧实现必须失败，随后随迁移修正并一起提交。T18 最终验收再跑一次。复用 plugin-build 的 resources、executable、execFile 和超时。用 `ELECTRON_RUN_AS_NODE=1`、`--input-type=module -e` 在仓库根目录运行以下测试主体，参数依次为 resources 和每个测试独占的临时目录。用 `t.after` 只清理本次目录。本机 0.23.0 已验证能直接加载下列 TS 入口并读取旧版初始状态。

```js
import assert from "node:assert/strict"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerDeckBoard } from "./plugin/server/board-sync.ts"
import { emptyBoard } from "./plugin/shared/model.ts"
const [resources, directory] = process.argv.slice(1)
const path = join(resources, "app.asar/node_modules/@getpaseo/server/dist/server/server/plugins/settings/index.js")
const { PluginSettingsStore } = await import(pathToFileURL(path).href)
function boot() {
  const store = new PluginSettingsStore(directory, () => {})
  const records = new Map()
  const read = registerDeckBoard({
    registerSettings(def) {
      const record = store.register(def)
      records.set(def.id, record)
      return record.settings
    },
    handle() {}
  })
  return { read, write: records.get("board").write.handle }
}
const host = boot()
const initial = await host.read()
assert.equal(initial.status, "ready")
assert.deepEqual(await host.read(), initial)
const binding = { id: "bind-1", workspaceId: "w", name: "订单", deviceId: "desk", epoch: 1, entries: [] }
const board = { ...emptyBoard, version: 3, groups: [{ ...emptyBoard.groups[0], binding }] }
const values = { sequence: 1, board, desktopLayout: true }
const saved = await host.write({ revision: initial.revision, values })
assert.equal(saved.status, "saved")
const restarted = boot()
const baseline = await restarted.read()
assert.equal(baseline.values.board.groups[0].binding.workspaceId, "w")
for (const bad of [{}, { sequence: 2 }, { ...values, board: null },
  { ...values, board: { ...emptyBoard, version: 2 } }]) {
  assert.equal((await restarted.write({ revision: baseline.revision, values: bad })).status, "invalid")
  assert.deepEqual(await restarted.read(), baseline)
}
```

- [ ] T05 一并创建 settings v1 固定样本，包含 Board v2、仅旧移动卡片、损坏数据三组。验证首次迁移、重启再次读取、旧客户端带最新 revision 写入被拒及原始损坏数据未变化。再测首次读取尚未完成就收到空对象写入。运行 `node --test tools/workspace-settings.test.mjs tools/board-sync.test.mjs`。测试暴露缺陷时回到 T05 修正，不能降低断言。
- [ ] 运行 `npm run typecheck && npm test` 和 `node --test tools/plugin-build.test.mjs tools/bridge.test.mjs`。要求无失败、无未说明的跳过，干净安装可编译客户端和服务端。记录提交、宿主与 CLI 版本、端类型和未覆盖场景。
- [ ] 使用空闲端口与独立配置启动一次性联调环境。本机默认 CLI 0.15.4 与桌面 0.23.0 不同，明确使用桌面配套 CLI。改用其他端口时同步修改 listen 和上游。每条命令成功后再继续，第一次连接前检查 status 的 home 和 listen，禁止指向用户的常用主机。

```bash
export PASEO_DECK_CLI="/Applications/Paseo.app/Contents/Resources/bin/paseo"
export PASEO_DECK_HOME="$(mktemp -d)"
export PASEO_DECK_DEMO_PORT=4189
unset PASEO_DECK_UPSTREAM  # 由 CLI 选择隔离 daemon，支持 0.23 的 owner socket
"$PASEO_DECK_CLI" --version
"$PASEO_DECK_CLI" daemon config set daemon.listen 127.0.0.1:16819 --string --home "$PASEO_DECK_HOME"
"$PASEO_DECK_CLI" daemon config set daemon.relay.enabled false --home "$PASEO_DECK_HOME"
"$PASEO_DECK_CLI" daemon config set pluginsEnabled true --home "$PASEO_DECK_HOME"
"$PASEO_DECK_CLI" daemon start --home "$PASEO_DECK_HOME"
"$PASEO_DECK_CLI" daemon status --home "$PASEO_DECK_HOME"
"$PASEO_DECK_CLI" plugin install "$PWD/plugin" --home "$PASEO_DECK_HOME"
"$PASEO_DECK_CLI" plugin ls --home "$PASEO_DECK_HOME"
npm run demo
```

- [ ] 在临时测试项目中建立左右两主区，使用两个测试 Agent、一个可丢弃的终端和一份临时文件。先把其中一个 Agent 加入自由组。用两个同源窗口测 A11，用独立浏览器配置测跨设备冲突。桌面真实客户端和已获授权的独立配对测试设备分别复验。回环地址只供本机使用，真机环境不可用时标记阻塞并给出缺少的条件。缩窄页面仅验证响应式布局。
- [ ] 在隔离副本先用基线 `ef3a4fc` 的旧插件打开客户端并保留其会话。升级测试主机插件、迁移数据并从新版客户端建立绑定，确认旧端仍运行原版本后尝试读取及更改布局。记录旧端实际显示的升级提示、拒写结果及新版重读的绑定、revision 是否保持不变。若热更新强制替换旧端，改用可固定旧插件包的隔离测试客户端。缺少旧端标记 A9 阻塞。若旧端只显示通用错误，记录兼容差距，不能把服务端拒写当作已展示提示。
- [ ] 按下表逐项记录实测结果、实际设备、证据和未通过原因。只记录脱敏信息，禁止提交临时登录 URL、凭据、原始会话或私人文件正文。

| 验收 | 关联任务 | 最小复验动作和预期 |
| --- | --- | --- |
| A1 | T04、T05、T09、T17 | 导入旧布局并单击加入 Agent，原尺寸、ID、位置和跳转行为保留。 |
| A2 | T02、T03、T06、T14、T17 | 两个原生分屏的四项合到一组，默认三项加一个定位。重置样本并勾选归拢，四项真实且旧 ID 不变。 |
| A3 | T06、T10、T11、T13 | 连点、两端同加和同名异 ID，最终每个工作区各一组。 |
| A4 | T02、T13、T14、T16、T17 | 空组可用，两种新建通知顺序都只有一个首个 Agent，旧选项仍有效。 |
| A5 | T07、T08、T11、T14 | 隐藏、重启、改名、手动重排、来源关闭再开，隐藏与焦点按约定变化。 |
| A6 | T06、T09、T15、T16 | 拖出后手动保留，跨工作区拖入、格数不足和 8 屏满载均无覆盖。 |
| A7 | T08、T12、T15、T16 | 运行中与未保存场景逐项取消、全关、解绑和明确归档。验证原资源、手动项及临时视图。 |
| A8 | T02、T10、T11、T16 | 离线重连、手机空快照、退出 Deck、切主机与共享开关、解绑迟到通知均不误删或复活。 |
| A9 | T02–T05、T17、T18 | 不支持绑定时仍可单项加入。旧客户端收到升级提示，旧写入被拒，原绑定不变，共享板与日志无私有标记。 |
| A10 | T08、T15、T16 | 关闭左、右、其他仅影响本组。关闭绑定组需确认，空组关闭键聚焦＋。 |
| A11 | T10、T11 | 同源双窗第二窗不抢写，原窗退出后就绪窗口接替，旧代次写入无效。 |
| A12 | T03、T07、T15 | 文件不同行号可并存，同 ID 换目标不继承隐藏，草稿与正式 Agent 乱序只留一份。 |
| A13 | T12、T15、T16 | 满 8 屏时另一端解绑，本机可恢复并保存未保存文件，另一端保持解绑。 |

- [ ] 结束 demo 后运行 `"$PASEO_DECK_CLI" daemon stop --home "$PASEO_DECK_HOME"`，核对隔离进程已停止。只清理本次生成的临时配置及对应演示会话文件。
- [ ] 在两份 README 写清两个加入入口、来源设备、绑定与单项差别、隐藏恢复、解绑、未保存保护、兼容能力和限制。按 @superpowers:verification-before-completion 核对 A1–A13。未实际验证的端明确标记，关键用例未通过或被阻塞时不标记可发布。
- [ ] 回退演练只在隔离环境做。迁移前保留旧共享设置与两份本地缓存快照。出现覆盖、重复归档或编辑丢失风险时停止来源写入，保留当前 v3 数据并优先修复。验证旧版时仅在副本恢复迁移前快照，避免旧版客户端接管 v3 数据。此计划不含生产安装、发布或推送。
- [ ] `git add README.md README.zh-CN.md docs/superpowers/plans/2026-12-30-workspace-deck-results.md && git commit -m "docs: explain workspace binding and record compatibility checks"`
