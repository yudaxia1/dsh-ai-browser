# 航迹 0.2.0 验证记录

2026-12-19，Windows，Node 24.24.0。所有结果使用临时 DSH 目录、本地测试网页和隔离的浏览器上下文。安装和操作未改动日常 DSH 配置，没有使用个人浏览器登录态或调用付费模型。

**验证对象**为 `release/dsh-browser-studio-0.2.0.tgz`，3,211,034 字节。SHA-256 为 `3798b522f095dba7e43d7d06eea4bcf328e5d876e8eeaf3b34a8cce60bcc02e3`。通过 npm 离线重装锁定依赖，再从该项目根目录构建，Host 和 Client 与测试包内文件一致。归档含 Playwright Core 1.64.1，未打入浏览器、研究快照、测试代码、用户目录或配置密钥。

## 从 DSH 输入框到同一页接管

在 DSH 0.3.0-rc.4 的标准 Web 会话中验证了完整流程。模型回复来自本机的合成 Messages 服务。网页、DSH 的对话和工具调度、Chrome 或 Edge、侧栏以及传输均实际运行。浏览器自动化模拟用户在侧栏输入和点击。

1. 在 DSH 输入框请求把《城市漫步》加入书单并暂停。DSH 调用创建、打开、点击和交接工具，网页只收到一次加入操作。
2. DSH 在交接后结束本轮。此时手动点击页面的「确认书名」。[查看对话与接管画面](images/dsh-chat-handoff.png)。
3. 点击「交还并继续」后，DSH 原会话收到第二条消息。查询任务、重新观察后可读到人工确认的状态。完成工具把原页面交还用户。[查看交还后的结果](images/dsh-chat-finish.png)。

两次用户消息共触发七次工具调用。两个浏览器的页面、HTTP 和控制台错误均为 0。参见 [Chrome 158 记录](checks/chat-0.3.0-rc.4.json) 和 [Edge 159 记录](checks/chat-0.3.0-rc.4-edge.json)。合成回复中的耗时、用量和任务决策不能代表真实模型。

## 侧栏速度与兼容性

三个版本均用各自的官方 CLI 离线安装同一份包，启动标准 `dsh web`，加载真实插件。此前安装过程中的一次原生模块加载错误在完成依赖安装后未复现。下表是最终包每个版本各一次本地测量，Chrome 158.0.8127.108，网页 1080 × 720，DSH 客户端 1600 × 960。此项直接调用 DSH 注册的工具，单独拦截继续消息以检查内容。

| DSH Web | 接管至可操作画面 | 交还至新画面 | 手动点击至网页回报 | 工具点击至按钮变色可见 | 动画加载次数 / 不同 JPEG 数 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [0.2.1-rc.5](checks/web-0.2.1-rc.5.json) | 70 ms | 36 ms | 12 ms | 181 ms | 66 / 62，3031 ms |
| [0.3.0-rc.3](checks/web-0.3.0-rc.3.json) | 80 ms | 71 ms | 12 ms | 102 ms | 90 / 84，3011 ms |
| [0.3.0-rc.4](checks/web-0.3.0-rc.4.json) | 71 ms | 51 ms | 11 ms | 76 ms | 90 / 72，3013 ms |

- 接管和交还取按钮 click 事件到新控制权下首张图片 load 的时间差。接管还检查输入框启用。手动点击取侧栏 click 到测试服务器收到原页事件的时间。工具点击用原页回报时间及客户端画面像素变化判断，含采样等待。
- 动画页通过 requestAnimationFrame 绘制循环移动标记。统计约 3 秒内侧栏 img 的 load 次数和去重后的图像数，循环可能产生相同画面。这些数据不能代表显示器绘制帧率、外网站点或远程网络延迟。
- 三轮主页面均只加载一次。新标签页后退、前进、刷新、返回原页后，书单和中文输入仍在。另测了按键、拖动、滚轮、缩放、480 像素窄屏、收起后零取帧及重新展开。匿名访问返回 401。交接前发出的旧取帧或释放请求会收到 CONTROL_LOST 或 TASK_STOPPED，属于预期拒绝。
- 正式 Web 连接测试同时验证 guest Peer 收到 403，卸载路由后收到 404。工具只能从 DSH 取得会话归属。工具不能自行接管、恢复或启用看图。

## 自动化验证

- Chrome 版本的增强测试共 52 项通过，无失败或跳过，含 DSH 0.3.0-rc.4 Connection 与附件读写。另在 Edge 通过浏览器测试和完整对话回归。
- 三个版本均通过 16 个工具的定义和 Session 接口检查。0.3.0-rc.3 与 rc.4 的真实工具批次各跑 11 次调用，证实独立任务可同时发起导航，交接工具成功后会结束本轮。
- 本地表单从打开、填写两个字段到提交共 4 次工具调用，每次返回新的控件引用。重复引用、被替换的同名控件、过期坐标、接管前排队的操作、发送前的取消信号均被检查。操作后读取失败时不会自行重发。
- 使用 rc.4 的 DeepSeekAdapter、LlmRuntime、LocalAttachmentStore 及本机 Chrome 验证模型图片。默认 1080 × 720 的 (840, 540) 与低预算 627 × 418 的 (488, 314) 均点中同一按钮。两种图均验证了测试密码框被遮挡。未授权或纯文本路由拒绝截图，关闭再开启不会恢复旧请求。
- 未验证 macOS、DSH Desktop、真实云端模型决策、第三方路由、复杂登录及长时间压力。没有同机竞品数据。早期 0.1.0 的记录对应提交 `ef6fa0e`。

## 复测

先按[安装说明](../README.md)构建并生成同版本 tgz。基础测试只需项目依赖和本地浏览器。以下命令在项目根目录执行。宿主依赖安装需要网络，测试使用本地页面与模拟回复。DSH 0.3.0-rc.4 要求 Node `^24.22.3 || >=26.13.1`。

```powershell
npm ci --omit=peer
npm run build
New-Item -ItemType Directory -Force -Path release
npm pack --ignore-scripts --pack-destination release
npm install --prefix .verification/dsh-04 --ignore-scripts --no-fund --no-audit @deepseek-ai/dsh@0.3.0-rc.4

$env:STUDIO_TEST_BROWSER = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:DSH_CONNECTION_CHECK = 'dsh-04'
$env:STUDIO_TEST_DSH_ATTACHMENTS = '04'
node --test test/*.test.mjs
node scripts/check-dsh-api.mjs --04
node scripts/check-dsh-batch.mjs
node scripts/check-dsh-vision.mjs
node scripts/check-dsh-chat.mjs
```

最后一条命令使用临时 DSH 配置安装刚打包的插件。它只连接本地测试服务，并在 `.verification/dsh-04/studio-chat/web-*` 中留下测试报告、截图和临时配置。不要将整个目录公开。

旧版接口检查可将 `@deepseek-ai/dsh@0.3.0-rc.3` 装到 `.verification/dsh-03`，再运行 `node scripts/check-dsh-api.mjs --03` 和 `node scripts/check-dsh-batch.mjs --03`。0.2.1-rc.5 的 API 检查在 `.verification/dsh-api` 使用同版本的 `@deepseek-ai/dsh-tools`、`@deepseek-ai/dsh-session` 和 `@deepseek-ai/cordis@4.0.5`，运行 `node scripts/check-dsh-api.mjs`。旧版完整 CLI 连接检查可设置 `DSH_CONNECTION_CHECK` 为 `dsh-cli`（0.2.1-rc.5）或 `dsh-03`，并在对应目录安装完整宿主。
