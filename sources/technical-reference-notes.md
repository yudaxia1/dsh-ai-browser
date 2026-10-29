# 浏览器技术主源摘记

核查日期：2026-10-30（Asia/Shanghai）。本文件为研究者整理，链接是官方主源；以下是文档事实与工程判断，不是本机运行结果。网页文档会更新，实际开发仍需固定依赖版本。

| 编号 | 官方资料 | 已确认事实 | 对本项目的影响 |
| --- | --- | --- | --- |
| T01 | [Chrome 远程调试参数变更](https://developer.chrome.com/blog/remote-debugging-port) | Chrome 136 起，调试默认用户数据目录时不再接受 remote-debugging-port / remote-debugging-pipe；需要非默认 user-data-dir。 | 不能承诺启动一个端口即可接管用户日常 Chrome 登录态；默认使用独立资料目录，由用户在其中登录。 |
| T02 | [Playwright BrowserType / connectOverCDP](https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp) | CDP 连接面向 Chromium；官方提示它与 Playwright 原生协议连接相比功能完整性较低。 | 把 CDP 接入列为单独适配器，逐项验证 popup、下载、事件和恢复，不能把原生 Playwright 的测试结论直接迁移过去。 |
| T03 | [Electron WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view) | WebContentsView 可在原生窗口中显示网页内容，由主进程管理。 | 未来需要独立原生窗口时可采用这一方案；普通 DSH Web 插件不能直接在 HTML 内创建原生 View。 |
| T04 | [Electron Security](https://www.electronjs.org/docs/latest/tutorial/security) | 远程内容应禁用 nodeIntegration，启用 contextIsolation、沙箱，并限制网页权限和导航。 | 如果发布自带浏览器外壳，应将远程网页与本地应用能力隔离；不能为方便嵌入而关闭 webSecurity。 |
| T05 | [Electron session](https://www.electronjs.org/docs/latest/api/session#sessionfrompartitionpartition-options) | 同 partition 的页面共享 session；persist: 前缀创建持久化 session，否则为内存 session。 | 任务标签隔离与账户隔离是两件事。共享账号需要显式共享的账户 profile；独立标签本身不阻止 cookie、localStorage 相互影响。 |
| T06 | [Chrome Side Panel API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel) | 扩展可通过 sidePanel 权限在 Chrome 侧栏显示扩展页面，程序打开通常依赖用户手势。 | 这是未来伴随扩展路线，区别于 DSH 应用内侧栏。第一阶段无需同时开发两种侧栏。 |

## 工程推论

优先验证 DSH 应用内的浏览器工作台，浏览器执行仍交给受控运行时。Web 模式以画面流和输入中继展示，原生桌面视图另作适配；不要用移除站点 X-Frame-Options/CSP 的反向代理充当通用浏览器。该选择是项目设计建议，不是上面任何文档对 DSH 的承诺。

实时画面不代表语义理解：截图服务于观察与人工接管，页面结构化快照服务于模型定位。两条通道分别做预算、脱敏与授权。网络中断只恢复观察连接；恢复浏览器控制前须重新确认控制权和页面版本。

## 取证限制

通过联网阅读工具核对上述主源。本机普通 PowerShell 的一次公开网页请求被沙箱套接字策略拦截；这不代表目标网站不可访问，也不是 DSH 或浏览器项目缺陷。没有运行 CDP、Electron 或真实站点任务。
