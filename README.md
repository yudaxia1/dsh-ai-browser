# 航迹 · DSH AI 浏览器

在 DeepSeek Harness 里交代任务，右侧栏显示同一个 Chrome 或 Edge 标签页。你可以看着 AI 操作，随时点 **我来接管**，亲自点击、滚动、拖动、输入中文，再把当前页面交还给 AI。普通使用无需切换窗口。

开发版 0.2.0 · [代码仓库](https://github.com/yudaxia1/dsh-ai-browser) · [验证记录](docs/validation-notes.md) · [设计与调研](research/07-sidebar-browser.md)

[查看 DSH 侧栏实测画面](docs/images/dsh-live.png) · [查看接管状态](docs/images/dsh-takeover.png)

## 安装到 DSH Web

在 DSH Host 所在的电脑上准备 Chrome 或 Edge。已针对 DSH 0.2.1-rc.5、0.3.0-rc.3 和 0.3.0-rc.4 开发，Node.js 需同时满足宿主要求。插件包内含 Playwright Core，无需另外下载浏览器内核或安装扩展。

已有本地安装包时，在项目目录运行最后一条命令即可。若已安装旧版，先保存任务、导出摘录，再用 DSH 插件管理移除旧版。

```sh
npm ci --omit=peer
npm run build
mkdir -p release
npm pack --ignore-scripts --pack-destination release
dsh plugin --profile web add ./release/dsh-browser-studio-0.2.0.tgz
```

重启相应的 DSH Web 服务。在会话标题附近或右侧栏打开 **航迹**，使用 DSH 原有的模型和输入框。示例按钮仅填入草稿。

> 请用航迹的 studio_* 工具打开 https://example.com，摘录一句原文，注明来源。保留结果页给我操作。

## 观看与接管

- **AI 操作时**，当前网页通过 Chrome DevTools Protocol 实时传到侧栏。页面静止时降低刷新频率。收起侧栏停止取帧，后台任务仍可继续。
- **我来接管** 会立即阻止该任务中尚未开始的 AI 操作。已发出的动作可能完成。如果 AI 主动请求接管，插件会通知 DSH 在这批工具调用后结束本轮。等交接结束后直接点网页，支持滚轮、键盘、中文输入、粘贴和拖动。F6 退出键盘操作。接管期间模型不能读取新页面内容或操作此任务。
- **交还 AI** 只恢复工具控制权。**交还并继续** 另向当前 DSH 会话发送一条继续消息，可能产生模型费用。AI 要重新观察才能使用元素引用。
- **AI 看图** 默认关闭。手动开启后，支持图片的模型可以按需请求一张网页截图，并用对应的截图编号和像素坐标操作画布。侧栏实时帧不作为模型输入。优先使用网页结构和元素引用。
- **任务完成** 时结果页交给你，仍可操作。**停止** 会关闭这个任务的临时浏览器上下文。重启只恢复保存的任务与来源记录。

## 模型怎样操作网页

插件沿用 DSH 当前模型。针对新版 `deepseek-flash` 的[电脑操作能力](https://api-docs.deepseek.com/guides/computer_use/)，默认让模型用网页正文、控件名称和临时编号操作。打开、点击、填写、滚动、切换标签和按图点击会同时返回新观察，最多带回 40 个控件和 4000 个正文字符。可设置 `observeAfter: false` 跳过，或用 `studio_browser_observe` 按名称查找控件、读取更多内容。需要看图时，DSH 当前模型必须支持图片输入。

## 运行边界

一个任务使用一个临时浏览器上下文，多标签页共用该任务的登录态。不同任务隔离，可独立执行。默认无头运行，不读取日常浏览器用户目录。插件不要求桌面控制权限，不会接管鼠标或扫描屏幕。

在 Cordis 的 browser-studio 配置中可设置 `browserPath`（浏览器可执行文件绝对路径）、`dataDirectory`（默认当前目录内的 `.browser-studio`）、`headless`（默认 true）、`allowLocalhost`（默认 false）。显式地址检查无法替代网络隔离。请在自己信任的 DSH 主机及连接中使用。

网页标题、网址、操作记录、原文摘录与报告可能写入本地。模型能读取工具返回的正文及页面控件。手动输入和实时帧不单独记入任务日志，但网页可能把输入反映在正文、网址或截图中。AI 请求的截图经 DSH 附件服务保存并发送给模型，关闭开关不能撤回已有附件。遮挡常见敏感字段无法涵盖所有网站。输入私密信息前保持看图关闭，交还前检查页面。

暂不支持系统文件选择器、系统权限弹窗、日常账号导入或浏览器扩展。部分站点限制无头浏览器。DSH Desktop 和 macOS 的实际表现仍待验证。

## 开发

`npm test` 运行单元与本地浏览器测试。浏览器路径可用 `STUDIO_TEST_BROWSER` 指定。多版本 DSH 接口检查需准备对应的隔离依赖，详见 [验证记录](docs/validation-notes.md)。
