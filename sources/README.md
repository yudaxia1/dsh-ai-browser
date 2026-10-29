# 公开资料与快照

调研日期：2026-10-30（Asia/Shanghai）。本目录只保存公开来源资料及研究者整理；没有用户 cookie、密钥、浏览器 profile 或真实站点会话。

## 快照分组

| 文件/前缀 | 来源与用途 |
| --- | --- |
| `host-upstream.json` | [DSH npm 完整元数据](https://registry.npmjs.org/@deepseek-ai%2fdsh) 的 dist-tags、发布时间和抓取时间 |
| `dsh-npm-latest.json`、`dsh-browser-npm-latest.json` | DSH rc.5 CLI 与 Browser 侧栏包的发布元数据、下载地址和 integrity |
| `npm-0.2.1-rc.5/` | rc.5 的 browser-use 与 Sidebar Browser 两份官方npm包、SHA512校验清单及选取的README/类型声明/许可证；未安装执行 |
| `dsh-v0.2.1-rc.5/` | GitHub 同名 tag 路径的抓取结果；失败清单不是成功源码，后续 npm 包核查另行标记 |
| `dsh-v0.2.2-alpha.2/`、`dsh-alpha-sidebar-browser-README.md` | [DSH 固定 alpha tag](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.2.2-alpha.2) 的少量官方文档、接口和许可证；只作版本变化参考 |
| `ego-upstream-*` | [citrolabs/ego-lite](https://github.com/citrolabs/ego-lite) 的 README、许可证、CLI package 元数据 |
| `competitor-ego-*` | [Fisfzy/dsh-ego-browser](https://github.com/Fisfzy/dsh-ego-browser) 的 README、package、源码及许可证声明 |
| `competitor-browser-plus-*` | [ParticleLight/dsh-browser-plus](https://github.com/ParticleLight/dsh-browser-plus) 的文档、package 和许可材料 |
| `competitor-builtin-browser-*` | [wqty123/dsh-browser](https://github.com/wqty123/dsh-browser) 的文档、package 与明确限制 |
| `competitor-snapshot-manifest.json` | 上述 Git 快照的精确 commit、抓取时间、原始路径、永久链接和文件大小 |
| [technical-reference-notes.md](technical-reference-notes.md) | Chrome、Playwright、Electron 官方技术资料的研究摘要；没有镜像整站文档 |
| `archive-index.json` | 资料文件大小与 SHA-256 完整性索引；不含自身，不承担第三方签名验证 |

具体成功抓取的文件以各 manifest 和索引为准。网络/API限制与缺失资源保留失败记录，不制造缺失内容。未复制完整 DSH monorepo、浏览器二进制或依赖缓存。

## 如何理解“当前版本”

以采集时的 npm 完整元数据和固定 Git 提交为证据。网页搜索和 GitHub release 页面可能缓存旧版本；包文件版本、Git HEAD、最新 tag、浏览器 App 版本与 CLI package 版本是不同字段。各报告已分别注明。

第三方 README 中的兼容、性能和安全描述属于作者声明；源码静态检查不能替代真实 Windows、浏览器或模型流程测试。调研时没有安装或运行这些项目。

## 许可与后续复用

原始文件保留上游署名及随附 LICENSE/NOTICE。仅归档资料不等于把第三方运行时代码并入本项目；开发时再决定实际采用的依赖并逐项保留声明。ego-lite 仓库内容的 MIT 许可不能自动推导为浏览器 App 二进制或完整内核源码具有相同再分发许可。

所有 `sources/` 下的 `.ts` 文件均为研究快照，不是本项目已经集成的实现。不要直接安装整个资料目录，也不要将其中代码自动接入 DSH。
