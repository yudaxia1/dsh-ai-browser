# DSH 平台、浏览器能力与兼容性核查

调研日期：2026-10-30，Asia/Shanghai。本文区分本地静态源码、实时发布元数据、远程固定版本文档和设计建议；没有安装、启动或实测 DSH，也没有读取现有凭据、cookie.txt 或用户会话。既有项目保持原样。

## 1. 版本基线不能按目录名猜测

| 位置／渠道 | 本次实际核实的版本 | 证据与含义 |
|---|---|---|
| `D:\trae work\dsh plugins\deepseek-harness` | `0.1.6-alpha.2` | 根 `package.json:3`；Git HEAD `ddefc45fbc7f8e46dd73185e68295696d1297887`，提交时间 2026-09-17 21:19:19 +08:00。未带版本号的目录并不是最新源码。 |
| `D:\trae work\dsh plugins\deepseek-harness-dsh-v0.1.6-alpha.1` | `0.1.6-alpha.1` | 根 `package.json:3`。 |
| `D:\trae work\dsh plugins\deepseek-harness-v0.2.1-rc.3` | `0.2.1-rc.3` | 根 `package.json:3`；Git HEAD `1f81c047fc48fa190a683e469daa699857e9afe8`，提交时间 2026-10-23 11:29:36 +08:00。是本地最合适的详细源码参考，但不是当前 npm 最新版本。 |
| npm `latest`／`next` | `0.2.1-rc.5` | 直接查询官方 registry 完整包元数据；发布时间 UTC 2026-10-29 14:15:23.355，即北京时间 10-29 22:15:23。 |
| npm `alpha` | `0.2.2-alpha.2` | 发布时间 UTC 2026-10-27 19:10:28.529，即北京时间 10-28 03:10:28。官方 GitHub release 对应 `dsh-v0.2.2-alpha.2`，页面短 commit 为 `f3803c9`。 |

实时 npm 结果已保存到 [`host-upstream.json`](../sources/host-upstream.json)，`0.2.1-rc.5` CLI 和 Sidebar Browser 包元数据分别保存在 [`dsh-npm-latest.json`](../sources/dsh-npm-latest.json)、[`dsh-browser-npm-latest.json`](../sources/dsh-browser-npm-latest.json)。`latest` 只是 dist-tag 名称，当前指向 RC，不能称为稳定版。核查时 registry 的 `latest` 网页缓存曾返回旧的 `rc.2`；以直接请求的完整元数据为本次基线。

GitHub REST API 因共享出口 IP 限流未能取得默认分支精确 HEAD。对 `dsh-v0.2.1-rc.5` 的 release 页面和 raw 源码请求返回 404，不能由 npm 版本存在推导出同名 Git tag 存在。失败记录位于 `sources/dsh-v0.2.1-rc.5/snapshot-manifest.json`；这不是成功下载的源码快照。已成功取得 `dsh-v0.2.2-alpha.2` 的固定版本资料，见下方来源。

为补足 `rc.5` 实际发布接口证据，另从 npm 下载 `dsh-client-ui-sidebar-browser@0.2.1-rc.5` 与 `dsh-browser-use@0.2.1-rc.5` tarball，逐份核对 registry 的 SHA512 integrity，成功后只读取指定 README、LICENSE、package.json 与公开 `.d.ts` 成员，未运行任何包代码。保存于 [`npm-0.2.1-rc.5/snapshot-manifest.json`](../sources/npm-0.2.1-rc.5/snapshot-manifest.json)。包清单中没有所选 `src/index.ts` 等源文件；manifest 的 `./src/*` export 不等于发布包实际带源码。

官方版本来源：[npm 完整元数据](https://registry.npmjs.org/@deepseek-ai%2fdsh)、[npm rc.5 元数据](https://registry.npmjs.org/@deepseek-ai%2fdsh/0.2.1-rc.5)、[官方 alpha 发布页](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.2-alpha.2)。

## 2. 官方已有两种不同的“浏览器”能力

### 用户打开的浏览器窗口

`@deepseek-ai/dsh-client-ui-sidebar-browser` 已提供地址栏、后退／前进、刷新、多标签页和右侧栏展示。`rc.3` 的 Desktop 使用 Electron `<webview>`；Web 使用 iframe。Web profile 默认不启用，Desktop 默认启用。旧 `alpha.2` 的 Desktop 仍然使用 iframe，因此照旧版本设计一个新窗口会重复已经实现的功能。

可复用的打开操作：

```ts
ctx.sidebarRight.openTab('browser', { params: { url } })
```

但该 UI 包的 Model Experience 明确为 None：不注册模型工具、不注入提示词，也不追加 Session 事件。因此“人能看到页面”与“模型能操作同一个页面”是两项独立工作。官方 Desktop Browser 桥只提供 `acquire(workspace)`、`release(lease)` 和 `onOpenRequested(lease, listener)`，没有第三方 AI 控制／DOM 快照／截图／CDP 连接能力。

静态证据（以下路径均相对本地 `deepseek-harness-v0.2.1-rc.3`）：

| 文件 | 位置 | 已确认内容 |
|---|---|---|
| `packages/client/ui-sidebar-browser/README.md` | 12、28、44、68、78、96、116 行附近 | Desktop/Web 载体、默认启用状态、打开 API、内部控制器、无模型影响、限制。 |
| `packages/client/ui-sidebar-browser/src/types.ts` | 21–28 行 | `DesktopBrowserBridge` 的有限操作，不包含模型控制桥。 |
| `packages/client/ui-sidebar-browser/src/client/index.ts` | 39–44、70–74、83–104 行 | 依赖服务、Desktop 协议版本检测、tab type／body／title 注册。 |
| `packages/client/ui-sidebar-browser/src/client/definition.tsx` | 完整文件 | 官方 Browser 的 tab definition，可参考注册机制。 |

远程固定版本文档：[alpha.2 Sidebar Browser README](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-alpha.2/packages/client/ui-sidebar-browser/README.md)，本地副本 [`dsh-alpha-sidebar-browser-README.md`](../sources/dsh-alpha-sidebar-browser-README.md) 仍描述 Web iframe 与 Desktop webview。不要以删除 iframe sandbox 的方式解决 `X-Frame-Options`／CSP 限制；README 明确这不能绕过站点嵌入政策。

### 模型执行的浏览器操作

`@deepseek-ai/dsh-browser-use` 是一个仅登记 provider 名称的服务。现有实验性 provider 包括 Playwright MCP、Chrome DevTools MCP 和 Stagehand native；需要显式挂载，起步支持 Chromium。浏览器操作与上游工具 schema 属于 provider，不属于共享 `browserUse` 服务。

`packages/browser-use/browser-use/src/index.ts:16–45` 只有 `providerName` 与 `register(name)`。第二次注册会直接报错，重复相同名称也不允许。因此不能把 Playwright、Stagehand 和 Ego provider 同时挂上后期待共享服务自动路由。需要在 profile／preset 中选定一个，或由一个自有 provider 内部实现明确的 adapter 选择；后者属于新功能。

`rc.5` 已发布声明 `sources/npm-0.2.1-rc.5/dsh-browser-use/lib/types/index.d.ts:17–25` 仍只有 `providerName` 和 `register`；同版 README:30–36 维持单 provider 规则。`dsh-client-ui-sidebar-browser/lib/types/types.d.ts:16–22` 仍只有 guest acquire／release／popup listener，没有 AI 控制桥。同版 Browser README:12、28、90–92 确认 webview／iframe 载体、启用状态及不注册模型能力。上述结论已覆盖当前 npm `latest` 的文档和公开类型，但不等于通过运行测试。

详细证据：`docs/subsystems/browser-use.md:9–37`、`packages/experimental/browser-use-playwright-mcp/src/index.ts:12–15,27–55`；该 Playwright provider 在本地 `rc.3` 固定依赖 `@playwright/mcp@0.0.80`（其 `package.json:33`），不能把 npm 上游最新版的全部能力视为 DSH 已经支持。

## 3. 可以只做工作台 UI，但要诚实定义能控制什么

仅注册右侧栏 tab／工具结果卡片、读取日志和显示任务状态，不调用 `browserUse.register()`，可以与一个既有官方 provider 共存。它也能调用 `openTab('browser', ...)` 打开参考页面。但这不构成模型到官方 Browser guest 的控制通路：`browserUse` 没有页面枚举或操作 API，官方 Browser UI 的 controller 是内部实现，`DesktopBrowserBridge` 也没有此能力。

若需要用户与模型始终操作同一页面，有两个可验证的方案：

1. **独立受控 runtime + 新右侧栏工作台**：唯一 provider 拥有浏览器，会话内串行执行操作，工作台通过自有且带会话授权的 transport 观看／接管这一 runtime。这需要实现 DOM/AX 快照、截图/画面、输入、页面 identity 与租约；不能只把目标 URL 再塞进 iframe，因为那会是另一个页面实例和登录环境。
2. **扩展官方 Desktop guest 控制能力**：为 Electron main/preload 增加有权限检查的控制 API，并向上游提交或维护明确的宿主补丁。这超出了普通第三方 Client 插件已有的公开接口；纯 npm 插件不能默认取得 Electron IPC 或调试端口。

建议首个可运行版本选择方案 1，把“是否使用 Ego runtime”作为 adapter 决策；先证明同页查看、登录接管和输入恢复，再扩大自动化能力。官方 Browser tab 可继续作普通浏览／文档参考，不冒充受控 runtime 的实时画面。

## 4. 右侧栏扩展点与输入生命周期

本地 `rc.3` 可核查的集成表面：

| 表面 | 精确位置 | 实施要求 |
|---|---|---|
| 类型注册 | `packages/client/ui-sidebar-right/src/client/tab-registry.ts:94–138,253` | `ctx.sidebarRightTabs.register(definition)`；独立 `id`，建议自有 `kind: 'ai-browser'`，`multiple: true` 允许多实例。 |
| 视图保持 | 同文件 105–108 行 | `keepMounted` 延迟保留已访问 body；隐藏、切换 Session、dock 时不必重建页面。保留 DOM 并不等于跨应用重启恢复浏览器。 |
| body/title slot | `packages/client/ui-sidebar-right/src/client/index.ts:219–220`、`contract/slots.ts:59–83` | `sidebar.right.pane.tab` 和 `sidebar.right.pane.tab.title`；按 provider definition **id** 分发。用 `ctx.slots.inject(...)` 等待 slot 声明后注册，而不是猜测加载顺序。 |
| 打开页面 | `packages/client/ui-sidebar-right/src/client/service.ts:174,216,332,358` | `openTab`／`openTabIn`；参数通过对应 kind 的类型扩展声明，不往 URL 里塞 session token。 |
| 标签输入与关闭 | `packages/client/ui-sidebar-right/src/client/contract/slots.ts:110–195` | `useTabInfo()` 提供 navigation/revision、`visible`、`signal`、actions；关闭／卸载应取消查看订阅及输入租约，不能因视图隐藏而误杀 Session runtime。 |
| 路由与静态资源 | `packages/host/webserver/src/index.ts:366,381` | 存在命名 HTTP route 和 upgrade route 注册；这是传输底层，不自动保证每个第三方路由拥有 Session 授权。应沿现有认证 API 接入。 |

同一个 `kind` 可由一个 extension 覆盖 builtin（`tab-registry.ts:19–23,243–261`），但会接管原 Browser 导航入口；初版使用自有 kind 更容易核对安装和卸载行为。tab type 注册返回 disposer，全部注册、事件订阅和资源应归 `ctx.effect()`／`ctx.on()` 管理。

Client 规则另见本地 `packages/client/AGENTS.md`：React 组件从框架 props／hook 获取实时状态，`ctx` 留在 apply 闭包；共享状态经声明的 store；文案通过 locale 字典；Client 的 `dsh.client.inject` 只是信息边，不负责运行顺序。浏览器端不能直接导入其他 feature 插件的运行时代码来获取其内部 controller。

## 5. 模型输入准备与 Session 所有权是核心约束

官方 provider 在未来 Agent 的串行 `agent/created` 事件内建立 MCP 并完成工具发现；创建／恢复完成后才执行排队输入。插件热加载不会接管已经活跃的 Session。已有外部浏览器被占用时，本次激活会跳过浏览器，而且以后轮次不自动重试。界面必须能显示“本会话尚未绑定浏览器”并引导重新激活，不能显示一个连接成功的假状态。

具体证据：`packages/experimental/browser-use-runtime/src/mcp.ts:102–181`（`register` 129 行、禁止重连 157 行、`agent/created` 181 行），以及其 README 的 Use this package 和 Known Limitations。

生命周期规则：

- launch 的资源属于精确 live Agent/Session，跨轮次复用；Session runtime dispose 才关闭。reload/fork 不恢复旧页面和登录状态。
- attach 的浏览器仍属外部 owner；只在当前 provider 实例中为一个 Session 预留，释放只断开，不关闭外部浏览器。其他 DSH 进程和用户仍可能改变同页，不能声称是全局互斥。
- 取消不能撤回已发出的点击／提交。接管按钮要先停止新动作、等待或明确展示在途动作结果，再交输入控制权；自动重试前必须判断上一步是否已经提交成功。
- 浏览器会话记录并不保存 cookie 或浏览器 profile。新项目若做登录持久化，必须自己声明 retention、scope 和清除策略。
- 截图通过 DSH attachment pipeline 持久化，模型路由需支持图片；仅文本路由不能因有截图工具就获得视觉理解。
- runtime 的 `dsh-scope`、`dsh-mcp-client` 等应按官方要求共享 peer 身份，重复打包 scope 会破坏 Agent 范围标记。不要复制整套 DSH 服务到插件内部。

以上均为本地静态源码/文档确认，尚未执行对应生命周期实验。

## 6. Windows 与新版本迁移影响

本地 `alpha.1`、`alpha.2`、`rc.3` 根 engines 都是 `^22.19.0 || >=24.0.0`，而已保存的固定发布 `0.2.2-alpha.2/package.json:9` 和当前远程 master 都要求 `>=24.9.0`。应在目标安装包和固定发布源码上再次核对 Node 约束，不能沿用旧 README；npm CLI `rc.5` 元数据没有 `engines`／`gitHead`，这不证明 Node 22 可用。不能把 alpha 的要求直接当作所有 RC 包的保证。

官方 Desktop Browser 的 main process 审批 lease 和 storage partition。Webview 保持 sandbox、contextIsolation、webSecurity，不注入 Node 或 guest preload。Windows 快捷键由 native adapter 截获并路由回可信 preload；自动化输入与人工输入必须遵守焦点、IME 和应用更新 overlay 的阻塞。第三方 npm 插件不能假设有任意 raw Electron IPC、系统 shell 或访问官方 guest 的权限。证据：本地 `apps/desktop/README.md:89,143–145`。

本地 `rc.3` 的 Browser 按 canonical workspace CWD 共享进程内 storage partition；无 workspace 的 Session 分别隔离；cookie/Web storage 不跨应用重启保留；下载、guest permissions 和 native popup 默认拒绝。这些是宿主政策，不能通过调 Client UI 启用开关就提升能力。

## 7. 开发前必须补齐的验证

| 项目 | 当前结果 | 下一步 |
|---|---|---|
| 当前发布版本 | npm 实时元数据已确认 | 实施时重新查询并锁定完整版本，不用浮动 latest 作开发依赖。 |
| API | 三份本地源码、固定alpha源码及rc.5发布README/公开类型已静态确认 | 以 `rc.5` 实际发布内容建立最小 Loader composition smoke；再单独跑 alpha 分支，不声明全版本兼容。 |
| 同页观察与控制 | 尚无 PoC | 一个受控 page id 同时贯穿导航、截图、人工输入、AI输入；不能复制 URL 冒充同页。 |
| Session 隔离与清理 | 官方语义已确认 | 测两会话并发、关闭tab、隐藏tab、Session结束、HMR、浏览器崩溃、DSH恢复。 |
| Windows 工作流 | 未运行 | Chrome/Edge 可执行路径、含空格路径、IME输入、DPI缩放、焦点、接管、快捷键。 |
| 登录态／浏览器恢复 | 官方不保证恢复 | 明确自有策略并测试重启、workspace切换、清除数据。 |
| 真实 UI 与模型工具 | 未做端到端 | 验证用户看见的页与工具操作页相同，结果进入日志且可从日志重建。 |

建议兼容标记分别使用“静态审计通过”“Loader启动通过”“真实浏览器通过”“真实模型流程通过”，当前仅完成第一项和发布信息查询。

## 8. 保存的来源与边界

- 本地源码均通过文件读取、`rg` 和只读 Git log 核查；路径在表中相对 `deepseek-harness-v0.2.1-rc.3`，旧版差异已单独标出。
- [`host-upstream.json`](../sources/host-upstream.json)：实时 dist-tags 与发布时间，包含 API 限流说明。
- [`dsh-browser-npm-latest.json`](../sources/dsh-browser-npm-latest.json)：npm `rc.5` Browser 包的 exports／peer／dsh 元数据。
- [`dsh-alpha-sidebar-browser-README.md`](../sources/dsh-alpha-sidebar-browser-README.md)：官方固定 `dsh-v0.2.2-alpha.2` README 原件。
- `sources/dsh-v0.2.2-alpha.2/`：少量官方固定标签源码及 snapshot manifest；成功与失败按清单记录。保留上游许可证，不执行下载内容。
- `sources/npm-0.2.1-rc.5/`：当前latest两份发布包、SHA512核验清单和选定的README／类型／许可证；不执行下载内容。
- [远程 master package.json](https://github.com/deepseek-ai/deepseek-harness/blob/master/package.json)：仅支持 Node engines 已变化的提示；后续会变化。

这些资料用于设计和后续验证，没有修改用户安装的 DSH、安装依赖、启动服务或完成任何“最新版已兼容”的运行承诺。
