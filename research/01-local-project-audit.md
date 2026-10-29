# 本地 DSH 插件审计与 AI 浏览器复用评估

审计日期：2026-10-30（Asia/Shanghai）。范围：`D:\trae work\dsh plugins` 内的源码、清单、说明及测试定义。本报告为静态审计；没有启动 DSH、安装/升级插件、运行构建、调用模型或修改原项目。没有读取 `cookie.txt`、`.env`、浏览器登录资料或用户会话。

## 1. 结论

现有目录不是“全部过时”：旁聊插件主要围绕 `0.1.6-alpha.2`，水母背景已明确适配 `0.2.1-rc.2 / rc.3`。后续 AI 浏览器建议建立独立项目，复用官方窗口能力、现有插件的生命周期和设置模式，再单独增加 Agent 控制、证据回传与浏览器操作策略。

本地无版本名的 `deepseek-harness` 实际仍是 `0.1.6-alpha.2`，不能把它当成最新上游。本地较新的 `0.2.1-rc.3` 已含 Browser 侧栏，但其文档明确说不注册模型工具、prompt section 或 Session event；“已有浏览器窗口”和“AI 能控制该窗口”需要分别验证。

以下发现均区分：**已确认**（文件内容）、**风险**（代码路径支持、尚未运行复现）、**待验证**（必须通过真实安装/交互证明）。

## 2. 本地版本与组件清单

根路径均相对于 `D:\trae work\dsh plugins`。版本来自各目录 `package.json`，不代表本机正在运行的版本或 npm 当前最新版。

| 路径 | 实际包名 / 版本 | 观察与复用价值 |
| --- | --- | --- |
| `deepseek-harness` | `@deepseek-ai/dsh-root` / `0.1.6-alpha.2` | 旧源码基线；不要被目录名误导 |
| `deepseek-harness-dsh-v0.1.6-alpha.1` | 同上 / `0.1.6-alpha.1` | 更早快照，可作差异样本 |
| `deepseek-harness-v0.2.1-rc.3` | 同上 / `0.2.1-rc.3` | 本地较新的 API 参照；不是联网确认的最新版 |
| `work/side-chat-fork` | `dsh-side-chat-plus` / `1.0.0` | 独立会话、原生会话嵌入、右侧 tab、答案带回主会话 |
| `work/side-chat-dsh-plugin` | `side-chat-dsh-plugin` / `0.1.0` | 早期骨架；旧 handoff 标为废弃，非首选复用基线 |
| `work/dsh-background-style-plugin` | `dsh-background-style-plugin` / `0.1.4` | Canvas、主题服务、设置行、销毁恢复；声明 DSH `0.2.1-rc.3` |
| `work/dsh-jellyfish-background` | **同名包** / `0.1.5` | 上一项的后续版本；`engines.dsh` 明确为 `0.2.1-rc.2 || 0.2.1-rc.3` |
| `work/dsh-sidebar-file-menu` | `dsh-sidebar-file-menu` / `0.1.0` | Host/Client 双端、原生文件操作路由、请求校验与官方 tab 覆盖 |
| `work/one-dark-pro-dsh-plugin` | `one-dark-pro-dsh-plugin` / `0.1.0` | 官方主题 token、locale、设置行与 override disposer 模式 |
| `work/dsh-fs-relaxed-policy` | `dsh-fs-relaxed-policy` / `1.0.0` | 改变文件写入观测策略；与浏览器窗口无直接关系 |
| `dsh-stylevault` | `dsh-stylevault` / `0.3.0` | 配色、字号、导入导出体验参考；本地是预构建 JS，无 `src/` |
| `dsh-theme-colorizer` | `dsh-theme-colorizer` / `1.0.0` | 主题 override 叠加、设置 store、locale 模式 |
| `dsh-theme-plugin` | `dsh-theme-plugin` / `0.1.0` | 较早主题实现；peer 仍指向 `dsh-host-webserver ^0.1.0-rc.6` |
| `OneDark-Pro` | `material-theme` / `3.20.2` | VS Code 扩展资源仓库，不能按 DSH 插件安装；可参考配色并核对许可 |
| `awesome-dsh-plugin` | 社区索引 | 用于发现项目，不等于插件当前可用性证明 |

特别注意：两个水母目录的 npm 包名相同，因此是同一插件的不同版本，不能把目录名不同当成两个可并行安装的插件。`work/dsh-local-run-*`、`dsh-package-0.1.5-stage`、`.dsh-plugin-test-home` 属历史运行/打包环境，本次没有据此判定当前用户安装状态。

## 3. 旁聊插件：可以复用什么，先补什么

### 已确认的实现

- [README](<D:/trae work/dsh plugins/work/side-chat-fork/README.md>) 要求 DSH `>=0.1.6-alpha.2`；[源码](<D:/trae work/dsh plugins/work/side-chat-fork/src/client.js:369>) 已通过 `SessionProvider session={reference}` 和 `conversation.content` 的 `embedded` 变体渲染独立旁聊，当前不是旧 handoff 所说的自绘 transcript。
- [Host 模板](<D:/trae work/dsh plugins/work/side-chat-fork/src/host.template.js:165>) 创建/恢复真实 Session，通过 `parentSession` 关联主会话，并调用 `side_chat_context` 按需读取主会话事件。
- [只读设置](<D:/trae work/dsh plugins/work/side-chat-fork/src/host.template.js:68>) 写入 `sandbox/mode` 和 `approval/policy`；返回 `pin` 与 `effective`，具有核对实际权限的设计基础。
- [正式构建](<D:/trae work/dsh plugins/work/side-chat-fork/build.mjs>) 的末尾调用 `build-formal.mjs`，再产出 package exports 指向的 `formal-host.mjs / formal-client.cjs`。不能仅看前半段就认定正式产物不会更新。
- [路由适配器](<D:/trae work/dsh plugins/work/side-chat-fork/dev/build-dev.mjs:132>) 复用 `connection.requestRejection(req)`，并校验方法、Content-Type、请求体、端点与 RPC method。新项目可参考结构，不宜继续复制整套动态插件兼容模板。

### 迁移风险与改进优先级

1. **补齐服务等待（高优先级，待复现）**。[client apply](<D:/trae work/dsh plugins/work/side-chat-fork/src/client.js:511>) 只声明 `slots/timer/sessions/conversation`，但立即 `ctx.get()` 读取 `sidebarRight/sidebarRightTabs/uiWorkspace/workspaces`。`ctx.get()` 可以返回尚未提供的服务，`tabs?.register?.()` 又会跳过注册；这存在初始化时序风险。使用明确 `inject` 或局部 `ctx.inject` 等待必需服务，并为缺能力显示可诊断错误。
2. **“带到主会话”应保留已有草稿（已确认代码行为）**。[promoteToMain](<D:/trae work/dsh plugins/work/side-chat-fork/src/client.js:252>) 使用 `input.setDraft(quoteBlock(body))`，会用引用块替换当前草稿。新浏览器引用功能应追加或给出合并选择，并带页面 URL、时间与来源定位。
3. **读取历史窗口不能当完整会话（已确认范围，后果待验证）**。[findAssistantMessageText](<D:/trae work/dsh plugins/work/side-chat-fork/src/client.js:232>) 扫描 Client 已加载事件窗口；旧答案可能不在窗口。新引用应通过稳定消息标识和正式查询接口读取，空结果应反馈原因。
4. **不要把文档最低版本声明等同于兼容证明**。`>=0.1.6-alpha.2` 范围很宽，而 manifest 没有 `engines.dsh`。需要为已验证版本列清单，检查原生输入、模型选择、关闭/恢复、历史分页与权限固定。
5. **清理陈旧客户端包名（已确认，但不是已复现故障）**。[manifest](<D:/trae work/dsh plugins/work/side-chat-fork/package.json>) 以及 `dsh-theme-colorizer` 仍声明 `@deepseek-ai/dsh-client-runtime`；两份被检查的 alpha.2/rc.3 源码 package 清单均没有此包。rc.3 [模块加载器](<D:/trae work/dsh plugins/deepseek-harness-v0.2.1-rc.3/packages/client/modules/src/client/system.ts:273>) 会跳过不在图中的 inject 行，所以不能据此断言启动失败。更应按当前包清单更新加载元数据，并通过服务级 inject 控制激活。
6. **旧备忘需要降级为历史材料**。[side-chat-handoff.md](<D:/trae work/dsh plugins/work/side-chat-handoff.md>) 记载 2026-09-16 的自绘方案与旧验证，当前源码已继续迭代。其旧截图、23/23 结果和“上游最新 v1.2.0”不能作为本次测试或当前上游状态引用。
7. **网页只读需要独立定义**。文件沙箱的 `read-only` 不会自动禁止网页表单、点击提交、发消息或账号操作。AI 浏览器应单独区分只观察、可编辑表单、可提交等操作权限；UI badge 必须反映浏览器实际执行策略。

### 本地 rc.3 中仍可找到的相关接口

| 旁聊使用的能力 | rc.3 证据 | 判断 |
| --- | --- | --- |
| `SessionProvider.session` | `packages/client/ui-slots/src/index.ts:349` | 显式会话绑定仍存在 |
| `sessions.retain/release` | `packages/api/session-controller/src/client/contract/sessions.ts:25` | 引用生命周期仍存在，需关注 `ready` 与错误态 |
| `conversation.content` | `packages/client/ui-conversation/src/client/contract/slots.ts:305` | 工厂槽仍存在；`variant/phase/hero` 参数仍可找到 |
| `sidebarRightTabs.register` | `packages/client/ui-sidebar-right/src/client/tab-registry.ts:94` | tab 类型扩展仍存在 |
| `sessionQuery.readSession` | `packages/session-query/session-query/src/index.ts:184` | 正式完整事件查询仍存在 |
| `connection.requestRejection` | `packages/client/connection/src/rpc-host.ts:123` | 路由信任校验仍存在 |

以上仅证明接口在源码中存在，不证明旧 JS 在新版本真实运行兼容。

## 4. 主题、背景、文件菜单的复用边界

**首选参考：水母 0.1.5 与 One Dark 插件。** 水母使用 `ctx.theme.register`、`settings.general.item`、locale、store、`ctx.effect`、`storage` 跨页同步；关闭和卸载时恢复主题并销毁动画。[源码](<D:/trae work/dsh plugins/work/dsh-jellyfish-background/src/client/index.ts>) 与 [版本范围](<D:/trae work/dsh plugins/work/dsh-jellyfish-background/package.json:34>) 比早期主题脚本更适合作为新窗口的集成样例。AI 浏览器默认应跟随宿主主题，动效仅作可选项，避免占用浏览器自动化的 CPU/GPU 预算。

**减少全局样式覆盖。** StyleVault 的 [预构建代码](<D:/trae work/dsh plugins/dsh-stylevault/lib/client.js:1020>) 大量使用 `!important` 以及宿主 class 特征匹配；UI 结构变化时较易受影响。它的颜色与导入/导出体验可参考，宿主选择器不宜复制为新窗口基础。其 `build/typecheck` 目前是 placeholder 命令，不能把脚本返回成功当成真正类型检查。

**避免多个插件争夺主题所有权。** 水母在 `theme/change` 后恢复自己的主题，One Dark 与 StyleVault 也会主动维持外观。它们同时启用时是否竞争或闪烁需实际验证；AI 浏览器自身应消费语义 token，窗口组件样式限制在插件根节点内。

**文件菜单适合参考 Host 路由。** [Host](<D:/trae work/dsh plugins/work/dsh-sidebar-file-menu/lib/index.js:31>) 明确等待 `webServer/connection/fs/sandboxPolicy/sessions`，校验请求并限制工作区路径；[Client](<D:/trae work/dsh plugins/work/dsh-sidebar-file-menu/lib/client.js:895>) 显式等待侧栏和 Remote 服务，注册公开 tab。它按 `files` kind 覆盖官方实现，新浏览器宜使用独立 `kind`，避免默认替换官方 Browser。

**FS relaxed policy 不作为浏览器基础依赖。** 该插件专门吞掉 `FS_NOT_OBSERVED` 后走无版本条件写入，改变的是文件观测策略。即使 rc.3 仍有对应 waterfall，也没有浏览器能力上的复用收益。

## 5. 官方 Browser 载体：能够直接借用的部分

[本地 rc.3 的 Browser 包说明](<D:/trae work/dsh plugins/deepseek-harness-v0.2.1-rc.3/packages/client/ui-sidebar-browser/README.zh.md>) 给出以下事实：

- Web profile 默认禁用该条目，Desktop 默认启用。
- Web 使用 iframe；Desktop 使用 Electron webview，具有原生导航 history 和页面保活。
- 公开入口为 `ctx.sidebarRight.openTab('browser', { params: { url } })`。
- Web 跨域 iframe 无法任意读取目标 DOM，目标站还可能拒绝 iframe 嵌入；不应承诺所有网站均可内嵌控制。
- 官方文档“模型体验”写明：该包不注册工具、prompt section 或 Session event。因此还需要连接真正浏览器控制服务、确认可操作 tab 与用户看到的 tab 是同一实例，并把执行结果持久化。

建议先做“宿主 tab + 浏览器后端适配 + 证据侧栏”三者贯通的最小验证，再决定是否新增外部扩展、CDP 或独立浏览器进程。对于 Desktop，优先验证已有 webview 是否具备可供第三方调用的控制能力；不能从“它能展示网页”直接推出“Agent 能可靠控制”。

## 6. 本轮验证范围与后续检查

本轮已执行：定向目录清单、读取 11 个用户插件 manifest、比较 3 份 DSH 根 manifest、检索 alpha.2/rc.3 包清单和关键类型/方法、读取旁聊与背景/菜单实现、检查旁聊测试定义与构建脚本。没有运行测试，历史 handoff 中的测试结果只视为历史记录。

下一阶段应在独立 `DSH_HOME` / profile 中进行，明确记录 DSH 版本、插件版本、后端版本与操作系统；避免把源码目录和正在运行的安装混为一谈。

| 检查 | 可验收结果 |
| --- | --- |
| 冷启动 / 插件卸载再加载 | 侧栏入口稳定出现，无依赖时序造成的静默失效，无重复注册 |
| 切会话 / 收起 / 浮动 / 关闭 | 浏览器与会话绑定符合产品定义，旧请求不能写回新会话 |
| 原生会话复用 | Composer、模型选择、附件、工具卡片绑定正确旁聊 Session |
| 网页与控制实例一致 | Agent 操作的 URL/tab ID 与用户窗口显示一致，可人工接管 |
| 网站不允许内嵌 | 清楚提示限制，并使用选定的外部浏览器后端继续，不伪装成功 |
| 引用回传 | 保留已有草稿，附 URL/时间/定位，能处理分页与已关闭 tab |
| 浏览器只读策略 | 只观察模式真实阻止提交与其他远端变更，不能只检查文件沙箱 |
| 主题共存 | 跟随宿主深浅模式，窗口卸载无残留 style/listener/动画 |
| 版本发布 | `engines.dsh` 与真实验证矩阵一致，pack 产物能在干净 profile 加载 |

本报告没有完成现有插件升级，也没有承诺它们已兼容联网最新 DSH。实施前需结合本项目其他调研报告锁定当前发布基线。
