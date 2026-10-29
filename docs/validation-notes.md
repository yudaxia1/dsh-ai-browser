# 首版验证记录

## 汇总更新

首版实现后完整执行 `npm test`：**18/18 通过，0 失败、0 跳过**。包含8项协调器测试、9项真实Chrome/HTTP统计测试，以及1项从界面创建任务、观察页面、保存证据、下载报告的流程测试。界面测试还覆盖480px侧栏无横向溢出，以及慢导航期间仍可请求停止。

按用户澄清，UI已去掉独立平台导航，采用同一紧凑插件面板；修改后单独补跑该界面流程，1/1通过。`artifacts/studio-*.png` 是测试截图，不是生成式图片，也不证明完整DSH已装载。

另执行 `npm run check:dsh-api`，使用真实 `@deepseek-ai/dsh-tools@0.2.1-rc.5` 和 `Session.create` 检查10个工具schema、必填参数、模型会话绑定、呈现、预取消和截图数据剥离。可选检查依赖安装在被忽略的 `.verification/dsh-api`，不计入发布包。

```powershell
npm install --prefix .verification/dsh-api --ignore-scripts --no-audit --no-fund @deepseek-ai/dsh-tools@0.2.1-rc.5 @deepseek-ai/dsh-session@0.2.1-rc.5 @deepseek-ai/cordis@4.0.5
npm run check:dsh-api
```

下文保留独立QA执行记录；完整DSH宿主检查另行追加，不能由上述结果推导。

日期：2026-10-30（Asia/Shanghai）。验证对象：本项目独立任务核心、真实浏览器执行及本地 HTTP 传输；没有启动或修改用户现有 DSH，也没有连接个人浏览器资料。

## 已执行与结果

命令：

```powershell
node --test test/e2e-workbench.test.mjs test/e2e-http.test.mjs
```

结果：**9 个测试通过，0 失败，0 跳过**。约 2.4 秒。这里的 9 包含 Node 测试器统计的子测试，实际场景见下表。

| 验证面 | 实际操作与判据 |
| --- | --- |
| 浏览器真实执行 | 系统 Chrome 无头启动，访问本机临时 fixture；提取实际正文/元素，并取得 PNG 页面截图 |
| 来源证据 | 拒绝页面不存在的引文；保存实际原文、来源 URL 与时间；导出 Markdown 包含该来源和引文 |
| 任务隔离 | 另一会话无法读取已知任务 ID；列表不泄露；新任务 context 不继承另一任务的测试 cookie |
| 人机交接 | 交还 AI 后旧观察不能直接用于点击；重新观察后可操作；人工接管后旧 AI 租约被拒绝 |
| 元素引用 | 页面跳转后旧 snapshot/element 引用被拒绝 |
| 表单 | 填写本地虚构研究员和备注，提交后核对站点接收数据，提交计数为 1 |
| 停止与重启 | 停止后 context 数为 0、观察被拒绝；重开数据目录保留证据，不将历史页面伪装为活页面 |
| 在途操作 | 可控慢导航期间接管，撤销另一条排队导航；撤销的请求未到达站点。慢导航期间停止，最终状态保持 stopped 且 page.live=false |
| HTTP 边界 | 错误 CSRF、Origin、Host 均被拒绝；请求体大小有上限；未知 action 被拒绝；404/409 核心错误状态正确 |
| 调用身份 | 独立预览忽略客户端伪造的 actor/session/workspace；DSH 人工调用由真实活动 Session 派生工作区，拒绝不一致工作区 |

## 环境

- Node.js：22.22.3，Windows。
- 实际执行浏览器：`C:\Program Files\Google\Chrome\Application\chrome.exe`，文件版本 `156.0.8078.73`。
- 另检测到 Edge `156.0.4314.50`，本轮没有重复执行 Edge 流程。
- 页面均来自 `test/fixtures/site.mjs` 启动的随机 loopback 端口，使用虚构数据；没有访问账号或外部业务站点。
- 每次测试使用独立临时任务目录；浏览器使用全新 context，结束后关闭并清理测试目录。

普通受限执行首次在临时目录原子 rename 时收到 EPERM，浏览器尚未启动。按相同命令使用窄范围提权后完成上述验证。该环境限制没有通过修改持久化实现来绕开，也不作为产品测试失败隐藏。

## 验证过程中修正的事项

发现停止与在途导航的状态覆盖风险：在途导航完成可能将 stopped 改回 running。核心收尾现已重新固定最终 stopped 状态，并由真实慢导航测试覆盖。停止后的观察统一返回 TASK_STOPPED；HTTP 传输保留核心 statusCode。

第一次导出断言因 Markdown 正确转义句点而失败，测试改为检查正文片段，同时仍精确核对持久化证据的原始 quote；没有为了测试删除 Markdown 转义。

## 证据边界与待完成项

上述结果不代表完整 DSH 插件装载、真实模型调用、Windows Desktop 侧栏或正式安装包端到端通过。DSH Session 映射已做代码级验证，真实宿主生命周期与客户端槽位仍需要单独的安装验证。

本轮没有执行外部站点 benchmark，没有比较 ego-lite 或其他竞品的速度、成功率、token 成本，也没有验证所有账号登录/SSO。第一版不导入个人登录态；网页 popup、下载、上传和 iframe 内引用操作不在当前已验证流程中。

当前观察为手动刷新的截图与结构化正文，不是实时视频。引文从当前实际页面重新观察确认，不应理解成网站内容真实性的独立证明。Markdown 是来源笔记，不是已核实的 AI 分析结论；磁盘截图归档保存在产品数据目录，不随单个 Markdown 下载自动打包。

测试结果仅针对此刻代码。后续修改如影响核心、传输或页面操作，应补跑相应场景；不应把这份记录当成未来所有版本的兼容承诺。

## 补充：真实 DSH Web 宿主与 tgz 发布物验证

2026-10-30（北京时间）补充完成上文待验证项中的 Web 宿主装载。使用项目内独立的 `.verification/dsh-cli` 安装官方 `@deepseek-ai/dsh@0.2.1-rc.5`，`DSH_HOME` 指向本项目 `.verification/dsh-home`，另设独立 `DSH_AGENTS_HOME` 并关闭遥测。没有读取或更改用户的 `~/.dsh`，没有填写模型密钥或发送模型请求。

先通过正常 CLI 验证本地目录 link 安装，随后停止该实例，改用最终 `release/dsh-browser-studio-0.1.0.tgz` 安装并重新启动。实际包安装命令为 `dsh plugin --profile web add <本地 tgz 绝对路径>`；启动命令为 `dsh web --no-open --host 127.0.0.1 --port 4320`。本机测试使用隔离目录里的 CLI 可执行文件；用户常规安装应使用自己 DSH 环境的 `dsh` 命令。

| 验证项 | 实际结果 |
| --- | --- |
| CLI 与发布物 | CLI `--version` 返回 `0.2.1-rc.5`；官方插件管理命令安装 tgz 成功，profile bundle 中包含 `dsh-browser-studio` |
| Host 插件 | 真实 DSH 成功启动，无 Host 装载错误；插件诊断 API 返回 HTTP 200 |
| 实际工具注册 | 诊断从正在运行的 `ctx.tools.get()` 查询到全部 10 个 `studio_*`，并非用固定工具数代替验证 |
| Client 与原生侧栏 | 真实 DSH 右侧栏 guide 展示“航迹”；点击后挂载同源 `/browser-studio/` iframe，显示紧凑插件工具栏和“已连接 DSH” |
| UI → API → 持久化 | 在真实侧栏通过“新建浏览任务”表单创建任务；任务标题在 UI 可见，当前会话的 list API 返回 200 且包含该任务 |
| 浏览器错误 | 最终 tgz 流程的 `pageerror` 为 0，HTTP 错误响应为 0 |
| 包大小与内容 | 最终 tgz 含 8 个发布文件，约 34.8KB；SHA-1 为 `d72f460e6fb4128d216332ec11a0375fcd1820f7` |

实际注册名为：`studio_tasks`、`studio_task_create`、`studio_task_get`、`studio_browser_open`、`studio_browser_observe`、`studio_browser_click`、`studio_browser_fill`、`studio_evidence_capture`、`studio_report`、`studio_diagnostics`。

本机验证产物为 `artifacts/dsh-plugin-in-host.png` 和 `artifacts/dsh-host-validation.json`，不随插件包发布；未在这些产物或本说明中保存登录令牌。该截图展示真实 DSH 会话界面与其原生航迹侧栏，不是独立预览站点。

受限执行中的 Windows 浏览器管道权限和跨执行环境 loopback 可达性曾妨碍 UI 自动化；最终在宿主权限下运行同一个隔离 DSH 实例与全新临时浏览器 context 后完成验证，没有修改产品代码绕过该限制。首次引导弹窗仅关闭，未配置账号。

本补充验证了真实 Web 宿主、最终 tgz、10 个工具注册和人工任务创建；没有验证真实模型调用，也没有把无密钥条件下的任务创建等同于完整 AI 浏览器流程。前文真实浏览器/证据/交接测试仍是独立的核心与传输验证，Windows Desktop 和模型驱动流程仍需后续验证。
