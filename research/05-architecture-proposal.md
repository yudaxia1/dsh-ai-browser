# 技术架构建议

日期：2026-10-30。状态：待原型验证的设计，以下 BrowserAdapter、事件名和请求字段均为本项目拟议协议，不代表 DSH 当前已有接口。

## 从现有能力出发

本地 DSH 0.2.1-rc.3 已有官方 Browser 侧栏：Desktop 使用 webview，Web 使用 iframe。浏览器展示与 AI 操作服务没有因此自动贯通。`browserUse` 负责单一具名 provider 注册，不提供统一的打开、快照或页面列表方法。详见 [宿主研究](02-dsh-platform-and-compatibility.md)。

因此不能把 `ctx.browserUse.open()` 一类不存在的方法写进实现，也不能假设调用官方 Browser 标签就能被 Playwright 操作。普通 Web iframe 受站点嵌入策略限制，适合允许嵌入的页面与本地预览；通用站点由真实浏览器运行时渲染，再显示受认证的画面流。

## 建议选择

首个可运行基线使用固定版本的现成 DSH Ego Browser 集成，在隔离 profile 内完成安装、启动、侧栏、接管和停止验证。先确定源码许可、运行时来源与修改成本，再决定维护 fork 或编写独立插件；现阶段不把任一选择伪装成已经完成。

新工作台与执行底座分层。DSH 原生右侧栏优先承载工作台；运行时仍负责页面渲染与执行。如果宿主没有所需侧栏能力，展示明确的兼容状态，最多保留一个经过验证的回退，不叠加多套隐式 fallback。

| 层 | 职责 | 禁止依赖的假设 |
| --- | --- | --- |
| DSH Host 适配 | 工具注册、会话事件、宿主权限、客户端模块与路由 | 某版本目录名意味着当前安装版本；包可安装意味着已兼容 |
| 任务协调器 | 任务归属、控制租约、串行输入、取消、恢复与预算 | 一个全局 currentPage 能安全支持多会话 |
| BrowserAdapter | 把本项目请求转换成所选运行时能力 | 所有 CDP / Ego / Playwright 行为相同 |
| 浏览器运行时 | 实际页面、账号 profile、弹窗、下载、快照、截图 | 隔离标签必然隔离 cookies；画面流代表语义快照 |
| 工作台 Client | 观察画面、交接、任务时间线、证据与诊断 | UI 禁用按钮足以阻止服务端越权 |
| 证据存储 | 脱敏元数据与截图/文本文件、引用和保留策略 | 把完整网页、cookie 或浏览器 profile 塞进 DSH 对话日志 |

部署关系：DSH 会话 → Host 适配 → 任务协调器 → 单个选定 BrowserAdapter → 浏览器运行时；工作台通过宿主认证通道订阅任务状态/画面并提交用户操作。模型可见结果通过宿主正常工具输出与日志进入对话；大文件以宿主支持的附件或产物引用返回。

## Provider 与多底座

在遵循宿主 browserUse 机制的方案中，一个部署配置只选一个顶层 provider。未来若支持多个底座，由该 provider 的协调器按配置分派，不能靠同时加载两个互斥 provider 实现。首版只实现一种底座。

只做观察 UI 的伴随插件可以不注册 provider，但必须有来自执行方的正式状态/画面协议；无法仅通过 providerName 得到浏览器实例。对不参加官方 registry 的社区工具，也需单独检查工具重名、资源 ownership 和配置冲突，不能假设它们会自动被互斥机制挡住。

## 拟议操作协议

每个操作携带 `requestId`、`workspaceId`、`sessionId`、`taskId`、`pageId`、`controlEpoch`、`deadline`。以页面引用操作时还需 `snapshotId` 与 `pageRevision`；所有跨进程输入经运行时校验。宿主认证先确认请求来自允许的客户端，协调器再按服务端创建的任务绑定验证 workspace/session/task/page 归属；不相信客户端自报的 sessionId，也不假设登录 cookie 自带业务会话 ACL。

结果返回 `status`、`observedRevision`、`startedAt`、`finishedAt`、`evidenceRefs` 和可诊断的错误码。建议错误码包括 STALE_SNAPSHOT、CONTROL_LOST、PAGE_CLOSED、RUNTIME_DISCONNECTED、ACTION_OUTCOME_UNKNOWN 和 CAPABILITY_UNAVAILABLE；自动恢复只针对明确可重试的操作。

`requestId` 防止本机桥接重复入队，但不能保证第三方网站 exactly-once。提交、删除等操作一旦结果不明确，核对页面/服务端回执或交给人，不能因为请求超时就重发。

适配器先声明能力，例如语义快照、页面截图、实时画面、输入、popup、上传、下载、持久 profile。缺失能力在操作前报错，不静默降级成不等价的行为。API 命名须与所选 DSH 版本工具系统核对后再确定。

## 控制权与恢复

每页同时只有一个有效输入租约；人工接管提高 controlEpoch，取消尚未执行的 AI 输入，并等待不能取消的动作收尾。实际输入执行前再核对租约。人工交还后先生成新快照，再允许 AI 操作。

页面导航、popup、reload 或可能使引用失效的变化提高 pageRevision。旧引用被拒绝；重新观察比尝试猜测旧引用对应元素更可靠。Web 观察窗口关闭、断流或切换不自动改变执行目标。

会话停止时，仅停止该会话的新任务、撤销它的租约、取消它的队列，等待或中止受支持的在途工作，再释放该会话拥有的页面、订阅及运行时引用。共享运行时按引用计数与配置决定是否退出，不能结束其他会话的任务。

插件卸载或宿主关闭时，才对其全部任务执行上述收尾、关闭自有运行时及子进程、最后释放全局 provider 注册。运行时启动、IPC 和子进程管理走所选宿主版本支持的扩展方式；不使用任意全局进程绕开生命周期。

重启只恢复任务索引与可确认的 profile 位置。截图与旧 pageId 不是活页面；需要重连、重新关联页面、重新授权控制、重新观察。登录态是否保留由 profile 策略决定，任务断点并不保证网站业务操作可恢复。

## 账号、通信与证据

默认独立浏览器 profile，由用户在其中登录。账号 profile 与 task/page 分别建模；共享 profile 的任务会共享 cookie 和站点存储，调度器应限制同账户冲突操作。首版不读取、复制用户日常浏览器资料或本地 cookie 文件。

复用宿主认证与权限系统；若增加本机桥接，只监听 loopback，使用随机短期令牌、Origin/Host 校验和会话级校验，默认不暴露无认证 CDP 地址。限制应落实在执行端，不能让模型通过另一条 evaluate/CDP 工具绕过。

证据记录包含来源 URL、采集时间、页面修订、动作结果、截图/文本引用及脱敏状态。浏览器资料与证据分开保存；敏感字段默认遮盖，保留期可配置。页面正文不具有批准操作、修改权限或切换控制者的权限。

关于 CDP、Chrome profile、Electron 原生窗口的外部依据，见 [技术资料](../sources/technical-reference-notes.md)。第一阶段的 Web 工作台无需自行分发 Electron；若未来增加独立窗口，再单独承担 Chromium 更新、签名与安装包维护。
