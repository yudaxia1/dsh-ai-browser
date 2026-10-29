# ego-lite 与 DSH 浏览器插件调研

调研日期：2026-10-30（Asia/Shanghai）。结论基于固定 Git 提交的公开源码与文档；本轮没有安装、启动这些插件，也没有执行浏览器任务。以下“支持”表示作者声明或静态代码证据，不代表本机实测成功。

## 结论

值得做的是更可靠的 DSH 浏览器工作台。实时观察、直接鼠标输入、多标签、任务空间、登录态导入、人工接管、截图和下载卡片已经是现有竞品的能力，不能把它们作为独有卖点。应优先验证 Windows 长流程稳定性、按任务并发但不串号、明确的人机控制权、可恢复任务与结果证据，再做外观。

必须区分三个产品层次：官方 ego lite 浏览器、官方开源 ego-browser 连接层，以及 Fisfzy 的 DSH 集成插件。Fisfzy 当前默认使用自己的内置 JS/CDP 运行时，并非直接运行官方 Windows App；因此官方 App 的能力不能自动算作 DSH 插件能力。新项目宜把运行时做成可替换适配器。[固定提交的运行时选型说明](https://github.com/Fisfzy/dsh-ego-browser/blob/50d3d8782521904af12157a0399bf563a8130299/README.md#运行时选型内置运行时-vs-官方-ego-lite)

## 1. 当前版本基线

| 对象 | 本轮固定源码 | 版本事实 | 平台与发布说明 |
| --- | --- | --- | --- |
| citrolabs/ego-lite | `aecc5831fc5a9ea01a078b632185992a3a7ac448`；提交时间 2026-10-26 02:17:13 -04:00 | 仓库 GitHub latest release 页面指向 `v2.1.0`；`package/ego-browser/package.json` 的连接层包版本为 `0.1.0`，两者不可混为一个 App 版本 | 当前 README 明确 macOS、Windows；Linux 仍为 roadmap。没有下载 App 验证。[源码](https://github.com/citrolabs/ego-lite/tree/aecc5831fc5a9ea01a078b632185992a3a7ac448)、[release](https://github.com/citrolabs/ego-lite/releases/tag/v2.1.0) |
| Fisfzy/dsh-ego-browser | `50d3d8782521904af12157a0399bf563a8130299`；2026-10-29 23:03:48 +08:00 | 当前源码 package 与 README 都是 `0.9.7`；静态源码核对到 35 个不同 `ego_*` 工具名 | 声明 Node ≥22、DSH ≥0.1.2-rc.1；自带 `ego-linux` 运行时在 Windows 被作者标为实验性；官方 App 是另一条适配路线。[源码](https://github.com/Fisfzy/dsh-ego-browser/tree/50d3d8782521904af12157a0399bf563a8130299) |
| ParticleLight/dsh-browser-plus | `cd1342270e2f15ca0a9cd51a44e81d38c54ec3f7`；2026-10-22 10:29:23 +08:00 | package 为 `0.5.2`，optional Electron 固定 `44.9.3` | README 仍有“稳定基线 42.9.3”的陈旧文字，不能用它确认当前实际启动的 Electron；peer 声明支持 DSH 0.1/0.2 系列。Windows 运行未在本轮验证。[源码](https://github.com/ParticleLight/dsh-browser-plus/tree/cd1342270e2f15ca0a9cd51a44e81d38c54ec3f7) |
| wqty123/dsh-browser | `18504dc70f9af2961174721c4ec765017c81f411`；2026-10-25 02:39:38 +08:00 | package 名 `dsh-builtin-browser`，版本 `0.4.15` | 声明 Node ≥22.19、DSH ≥0.1.1-rc.2 且 <0.3.0；README 标明 Windows verified，这是作者证据。[源码](https://github.com/wqty123/dsh-browser/tree/18504dc70f9af2961174721c4ec765017c81f411) |

这些是“本轮读取到的仓库源码版本”，尚未核对 npm dist-tag、打包内容与正式发布的对应关系。抓取时间、完整 SHA、文件路径、原始来源 URL 见 `../sources/competitor-snapshot-manifest.json`。本轮已保存四个项目的 README、package、LICENSE，另存 Fisfzy 的第三方声明与工具注册源码、wqty 的限制文档、ParticleLight 的 NOTICE。

版本检索存在实际缓存偏差：web 返回的 Fisfzy README/package 曾为 0.9.6，ParticleLight package 曾为 0.4.1；直接 Git 快照分别为 0.9.7、0.5.2。Hub 的 0.8.0、GitHub latest release 的缓存页面也不足以代表当前源码。后续比较必须固定 commit，不能只依据搜索摘要。

## 2. 已经存在的产品能力

| 能力 | 官方 ego lite | Fisfzy 0.9.7 | ParticleLight 0.5.2 | wqty 0.4.15 |
| --- | --- | --- | --- | --- |
| 真实浏览器与可见操作 | 独立浏览器 App | 受管 Chrome + DSH 观察面板/弹出有头窗口 | Electron WebContentsView 真窗口 | 官方侧栏条件满足时借用；否则自托管，也可选择 Chrome/Edge |
| 多任务 | 作者声明隔离 Spaces、并行任务 | 默认 sessionScopedSpaces；不同会话/标签游标隔离，但全插件工具仍有全局串行锁 | 每个会话有独立任务视图、历史、任务切换 | 按任务/会话管理，作者记录过跨会话串扰修复 |
| 人工接管 | 可查看、停止或接管 agent Space | 观察面板直接点击、输入、滚动；wait_for_human | 显式接管与交还；任务状态/操作轨迹 | 用户与 agent 同页；接管事件能否回报取决于载体 |
| 登录态 | 作者声明首次迁移 Chrome 数据 | 按域扩展桥接；旧浏览器关闭后安全复制；ABE 新版不能走旧复制路线 | 有 browser_auth | 自有 profile、cookie 持久化；日常 Chrome 登录态不自动继承 |
| DSH UI | 通过 skill 接入，非 DSH 原生插件 | 原生右侧栏优先、better-sidebar 回退；TUI 文字面板 | 右侧栏入口与 /browser；窗口独立 | Web/desktop 独立安装；desktop bridge 有前置条件 |
| 快照/交互 | 作者声明内核增强 Snapshot；JS 批量调用 | 35 个结构化工具；JS/CLI/CDP 逃生口；内置运行时 CDP 重建快照 | snapshotId + 元素引用、真实 CDP 输入、PDF/高亮/诊断 | 34 个 dsh_browser_* 工具、无障碍树、表单、下载、限制 |
| 观察与交付 | 浏览器内 Space 可见 | CDP JPEG / FFmpeg 视频；截图/下载卡片 | 轨迹、缩略图、重建视图、回放 | 历史、截图、下载、诊断日志 |

能力表来自以上各仓库固定 README/package；并发锁另有源码证据。官方“快多少、token 少多少、最强 Snapshot”等为作者自评，未作独立复现；不应改写为本研究的客观排名。[官方 README](https://github.com/citrolabs/ego-lite/blob/aecc5831fc5a9ea01a078b632185992a3a7ac448/README.md)、[Fisfzy README](https://github.com/Fisfzy/dsh-ego-browser/blob/50d3d8782521904af12157a0399bf563a8130299/README.md)、[ParticleLight README](https://github.com/ParticleLight/dsh-browser-plus/blob/cd1342270e2f15ca0a9cd51a44e81d38c54ec3f7/README.md)、[wqty README](https://github.com/wqty123/dsh-browser/blob/18504dc70f9af2961174721c4ec765017c81f411/README.md)

## 3. 架构与可借鉴点

**官方 ego lite**：浏览器 App + agent skill + ego-browser 连接层。连接层让 agent 写 JS 完成多步工作，浏览器内 Space 管理人机分工。值得借鉴的是批量执行与任务归属，不是照搬几十个细碎工具。

**Fisfzy**：DSH tool → 参数生成脚本 → ctx.subprocess → ego-browser nodejs/可选常驻进程 → JS/CDP 宿主；另外有采集 worker、host 代理和 client 观察面板。好处是 DSH 集成完整且带环境诊断；代价是运行时、观看、输入、持久化有多条状态链。0.9.7 明确 `egoBin` 要求 Node 脚本，不能直接填 App 的 exe；新项目应先探测运行时能力并展示具体缺项，避免名为“ego”就假定 API 一致。

本轮在 `src/index.ts` 静态找到 35 个不同的 `name: 'ego_*'` 声明，并确认主要注册入口与 `withEgoLock`。第 267 行附近的模块级 Promise 链对工具执行串行化；第 3161 行附近 wait_for_human 同样经过该锁。由此可推断长人工等待有阻塞其他会话工具的可能，仍需实测验证，不应直接断言现有并发任务不可用。[源码锁](https://github.com/Fisfzy/dsh-ego-browser/blob/50d3d8782521904af12157a0399bf563a8130299/src/index.ts#L259)

**ParticleLight**：工具 → BrowserRuntime → Electron/CDP provider → loopback JSON-RPC → BrowserWindow/WebContentsView。显式交接、snapshotId、轨迹、视图重建已经成套存在，可作为交互和恢复的参照。README 与 package 的 Electron 版本不一致，说明新项目需要把“实际解析到的 runtime 版本与能力”直接展示在诊断结果，不能只写兼容口号。

**wqty**：Runtime/provider/tool 分层，按宿主选择侧栏、自托管或 Chrome/Edge；限制文档具体。其 desktop bridge 会写桌面安装目录，升级后要重新应用；本项目宜优先采用官方扩展接口，避免把修改宿主安装包作为默认安装步骤。

## 4. 有依据的改进机会

| 证据或待验证现象 | 可做的改进 | 不应做的过度承诺 |
| --- | --- | --- |
| Fisfzy 有全局工具锁，人工等待也加锁；sessionScopedSpaces 不等于并行执行 | 每任务单写者锁 + 跨任务并发调度；人工接管释放执行资源；跨空间共享动作另设全局锁 | 改锁之前不能保证所有 runtime 对象并发安全 |
| Fisfzy 作者明确内置 Windows runtime 实验性，且官方 App 桥接需手写 | Windows Chrome/Edge 默认后端；官方 ego 可选后端；冷启动/profile 锁/端口冲突诊断 | 不能宣称“官方 ego 不支持 Windows” |
| wqty 限制文档明确 cookie 往返丢 hostOnly/sameSite、默认磁盘明文、日常 Chrome profile 不继承 | 默认独立任务 profile；按域显式授权共享；凭据引用与系统加密；验证 cookie 属性完整性 | 跨浏览器复制不等于所有 SSO 自动可用 |
| wqty 模型可修改的 restrict 被作者称为软护栏；同源设置端点并非凭据系统 | 宿主拥有、模型不可更改的动作策略；JS/CDP/HTTP 出口使用同一策略；必要时禁止 raw 逃生口 | 不能只挡 click 工具却让 evaluate 任意绕过 |
| ParticleLight 已有显式交接、snapshotId、恢复与轨迹；Fisfzy 已有截图下载卡片 | 增加持久化任务检查点、步骤前置条件、结果证据包与可核验恢复 | 有操作历史不代表恢复后可安全重放所有副作用 |
| wqty 记载 iframe 侧栏没有可驱动 webContents；desktop bridge 有宿主前置条件 | 对面板形态、CDP、浏览器路径、profile、扩展服务进行一次能力探测；给出明确降级结果 | 普通 iframe 无法当作任意站点的真实浏览器容器 |
| Fisfzy 内置 CDP 快照在 iframe/画布复杂页面可能降级 | AX/DOM/视觉分层，过期引用拒绝后重抓；收集 iframe/虚拟列表失败集 | 首版不能承诺达到官方内核级 Snapshot |

wqty 的这些限制为作者公开说明，不代表本轮发现了新漏洞，也不能据此推断其他项目同样存在。[固定限制文档](https://github.com/wqty123/dsh-browser/blob/18504dc70f9af2961174721c4ec765017c81f411/docs/limitations.md)

## 5. 怎样证明“更厉害”

下表是建议验收目标，尚未测得基线，不能当作已实现结果。所有对比使用相同模型、提示词预算、任务、网站初始状态与超时；先固定竞品 commit 与依赖，再记录实际能力降级。至少重复三轮，保留失败样例。

| 维度 | 建议任务与指标 |
| --- | --- |
| 任务完成 | 20 个固定任务（搜索提取、分页、表单、登录交接、下载、iframe、异常恢复）；记录全要求通过率，不只看页面是否打开 |
| Windows 可靠性 | 20 次冷启动成功率；缺浏览器/profile 占用/端口冲突的错误能否定位；跑 60 分钟后进程/内存是否回收 |
| 并发隔离 | 3 个会话各 2 个标签，故意交叉切换；跨会话误点击/关错页次数必须为 0；人工等待不能阻塞别的独立任务 |
| 交接 | 用户接管后停止派发新动作，已派发动作可见；交还时重抓页面再继续，防止基于旧快照操作 |
| 恢复 | 浏览器被回收、桥断开、宿主重启；恢复当前任务与最后确定完成步骤；涉及提交的动作不自动重复 |
| 结果证据 | 每项结论关联 URL、抓取时间、来源片段；下载关联原始页面与文件摘要；失败明确标识，不能出具“完成” |
| 成本/体验 | 成功任务的 token、工具回合、耗时 P50/P95；面板隐藏时资源消耗；诊断/安装步骤数 |
| 策略一致性 | 禁止的动作经结构化工具、JS、CDP、HTTP 四条入口都不能绕过；模型不能修改宿主策略 |

第一轮产品竞争重点建议选“Windows + DSH 原生集成 + 可恢复研究任务”；浏览器内核和任意网站全自动任务暂不宜作为首版承诺。

## 6. 许可与来源边界

四个仓库的当前 package/许可证都表明开源部分采用 MIT；保留原版权和许可声明。ParticleLight 的 NOTICE 说明部分代码来自 wqty 的 dsh-browser，派生时两层署名都需保留。官方 ego-lite README 明确仓库内容 MIT，而浏览器是另行免费下载：不能把这句话扩张为“整个 App/Chromium 修改都已按 MIT 开源”，也不能只凭该仓库许可决定 App 二进制再分发。

Fisfzy 的 THIRD_PARTY_NOTICES 说明内置 ego-browser/ego-linux/skill 为 MIT；可选 FFmpeg 构建的许可涉及 GPL-3.0-or-later。首版可只用 CDP 截图/预览，确有视频需求时再核对选定二进制构建的再分发条件。[官方许可说明](https://github.com/citrolabs/ego-lite/blob/aecc5831fc5a9ea01a078b632185992a3a7ac448/README.md#license)、[Fisfzy 第三方声明](https://github.com/Fisfzy/dsh-ego-browser/blob/50d3d8782521904af12157a0399bf563a8130299/THIRD_PARTY_NOTICES.md)、[ParticleLight NOTICE](https://github.com/ParticleLight/dsh-browser-plus/blob/cd1342270e2f15ca0a9cd51a44e81d38c54ec3f7/NOTICE.md)

## 7. 本轮验证与未验证

已做：公开主源检索、固定 Git HEAD 读取、README/package/许可保存、四个 package 版本解析、Fisfzy 35 工具名静态计数、锁路径阅读、来源元数据记录。未做：安装、编译、单元测试、Windows UI 操作、真实网站 benchmark、凭据迁移、npm 发布物核对、浏览器 App 安装包检查。已有插件与本机个人浏览器数据均未变更；未读取工作目录中的 cookie.txt 或任何凭据文件。
