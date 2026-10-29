# 航迹 · DSH AI 浏览器插件

**这是 DeepSeek Harness 插件。** 安装后在 DSH 原生右侧栏打开浏览器任务面板，模型通过 studio_* 工具操作同一任务的页面；继续使用 DSH 的对话、模型配置与会话体系。

版本：0.1.0 开发首版。目标宿主：DSH 0.2.1-rc.5。仓库：[yudaxia1/dsh-ai-browser](https://github.com/yudaxia1/dsh-ai-browser)。产品暂名“航迹”，包名为 dsh-browser-studio。

![真实 DSH Web 中的航迹原生侧栏](docs/images/dsh-plugin.png)

## 首版功能

- 在原生右侧栏打开紧凑浏览器面板，选择当前 DSH 会话内的浏览任务。
- Chrome/Edge 真实页面执行；每任务使用独立临时浏览器 Context。
- 观察页面截图与正文，按页面元素点击、填写表单；页面变化后拒绝旧引用。
- 人工接管、交还 AI、停止；接管撤销排队中的旧 AI 输入，已经执行的动作先收尾。
- 保存实际网页原文、网址、采集时间、备注及截图，导出 Markdown 来源笔记。
- 任务资料持久化；应用重启保留资料，明确标记历史页面已断开。

这是独立实现的 DSH 插件，浏览器执行依赖 Playwright，未 fork 或复制竞品实现。它不注册或替换官方 browserUse provider；自有页面与工具由本插件管理。

## 构建与安装

需要 Node.js >=22.19，以及已安装的 Chrome 或 Edge。首版不会下载浏览器或读取个人浏览器资料。

```powershell
npm ci --omit=peer
npm run build
New-Item -ItemType Directory -Path release -Force | Out-Null
npm pack --ignore-scripts --pack-destination release
```

得到 release/dsh-browser-studio-0.1.0.tgz。然后在本项目根目录，通过 DSH 插件命令安装到选定的 profile：

```powershell
dsh plugin --profile web add ./release/dsh-browser-studio-0.1.0.tgz
```

本地目录链接和 tgz 安装已在隔离 DSH_HOME 的官方 CLI 中执行成功，推荐通过 tgz 安装。正常使用前重启对应 profile。第一次建议使用独立测试 profile；不要把开发验证目录当作个人 DSH 配置。插件包含 cordis.patch.yml、Host/Client 入口与静态资源；lib/ 随仓库提供，修改源码后应重新构建。

## 在 DSH 中使用

1. 安装并重启对应的 DSH profile。
2. 在对话头部点击“航迹”，或在右侧栏新标签页列表选择“航迹”。
3. 手动创建浏览任务，或在 DSH 对话里让 AI 使用航迹的工具创建并处理任务。
4. 需要人工处理时点击“我来操作”；完成后“交还 AI”，再在 DSH 对话里继续。交还控制权本身不会自动提交新模型请求。

示例对话：

> 使用航迹创建一个浏览任务，打开 https://example.com，保存其中一段原文并导出来源笔记。

| 模型工具 | 用途 |
| --- | --- |
| studio_tasks / studio_task_create / studio_task_get | 当前会话的任务列表、创建与状态 |
| studio_browser_open / studio_browser_observe | 打开真实网页，获取正文与新引用 |
| studio_browser_click / studio_browser_fill | 按当前控制权和快照引用操作页面 |
| studio_evidence_capture / studio_report | 核对并采集来源，导出笔记 |
| studio_diagnostics | 检查浏览器与运行时状态 |

## 插件配置

cordis.yml 中本插件的 config 支持：

| 字段 | 默认 | 含义 |
| --- | --- | --- |
| dataDirectory | 进程当前目录下 .browser-studio | 任务、截图与报告保存位置；可配置绝对路径 |
| browserPath | 自动寻找 Chrome/Edge | 浏览器可执行文件绝对路径 |
| headless | true | 是否无头执行；原生侧栏显示按需截图 |
| allowLocalhost | false | 是否允许导航到明确授权的本地/私网开发站点 |

allowLocalhost 是导航地址检查，不是完整的网络出口隔离。首版面向同一可信本机用户的 DSH；人工端点使用宿主认证并验证活动 Session，不宣称提供多租户账号 ACL。

## 开发预览

```powershell
npm run dev
```

打开终端打印的 http://127.0.0.1:4318/browser-studio/ 。这是同一插件面板的开发预览，方便不配置模型就检查界面与手动浏览，不提供独立 AI 服务。

开发环境可用 STUDIO_PORT、STUDIO_DATA_DIR、STUDIO_BROWSER_PATH 指定端口、数据目录和浏览器；STUDIO_ALLOW_LOCALHOST=1 允许测试本地站点，STUDIO_HEADLESS=0 显示自有浏览器窗口。开发预览的任务资料与 DSH 运行数据默认分开保存。

## 验证与当前限制

本地真实 Chrome/HTTP/界面流程及协调器测试合计 **18/18 通过，0 跳过**。精确版本的 DSH defineTool 与 Session.create API 检查通过。另已在真实 DSH Web 0.2.1-rc.5 中验证 tgz 安装、原生侧栏加载、任务创建与持久化，以及10个工具的实际注册；页面错误和HTTP错误均为0。详见 [验证记录](docs/validation-notes.md)。真实模型驱动流程与 Desktop 仍未验证。

```powershell
npm test
npm run check:dsh-api
```

check:dsh-api 需要在 .verification/dsh-api 安装精确版本官方 API 包，详见脚本说明。普通产品运行不需要此验证目录。

当前页面观察为手动刷新截图，支持主文档正文和元素引用；尚无实时视频、iframe 内元素操作、文件上传下载、popup、个人登录态导入或跨重启活页面恢复。来源笔记只整理已保存资料，不自动生成独立核实的研究结论。截图留在数据目录，单个 Markdown 下载不自动打包截图。

## 项目结构与研究资料

src/host/ 为 DSH Host/Client 适配；src/core/ 为任务、浏览器与来源存储；src/client/ 为插件面板；src/dev/ 仅为开发验证服务。test/ 保存可控站点与真实流程测试。

前期调研保留在 [结论](research/00-executive-summary.md)、[本地插件审阅](research/01-local-project-audit.md)、[宿主兼容性](research/02-dsh-platform-and-compatibility.md)、[竞品对比](research/03-ego-and-competitors.md) 和 sources/。其中 fork 方案及长线功能表为历史选型材料；当前实施选择为独立 DSH 插件，以上首版功能与验证记录代表实际进度。
