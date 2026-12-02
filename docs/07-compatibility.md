# M0 兼容性复核与差异

## 输入盘点

目标已存在，与 `../dsh-posewear` 同级；开始时只有 [用户原 ZIP](../UI-Testing-V1.0-设计交付包.zip)，CRC 无错误。10 份 Markdown 原样解包到 `reference-input/`，未覆盖 ZIP 或既有文件。交付说明写 M0–M7，但[原计划](../reference-input/docs/06-开发实施计划.md)实际只到 M5；本设计不新增虚构里程碑。ZIP 内的 [M0 指引](../reference-input/docs/reference/README-请放入M0原始报告.md) 是占位，未找到独立全文。本轮直接读取本会话前一轮完整报告（会话历史导出接口不可用），不把本文件冒充原文。项目不是 Git 仓库（`git rev-parse` 返回 128）。

## 实物与 M0 对照

| 项目 | 本机核验 / 结论 |
|---|---|
| Desktop 与 Host | `DSH_PROFILE=desktop`；[CLI manifest:2–4](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh/package.json#L2-L4>) 是 `0.2.2-rc.5`；[runtime:1–16](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/desktop-runtime.json#L1-L16>) 记录 Host 协议 4、Node `24.21.0`、pnpm `11.28.5`、Cordis `4.1.0`；纯 Node 模式探针确认 Electron `44.7.0`、Node `24.21.0`。 |
| 本机 Desktop 构建来源（补正 M0） | [外层 Desktop ASAR manifest:19–29](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/package.json#L19-L29>) **自报** `nightly`、`dshBuildCommit=3f85d888b1297107937d9bd5b853f7e733e179a4`、`dshBuildDirty=false`；不是同版官方 [tag 9c2670d3…](https://github.com/deepseek-ai/deepseek-harness/tree/9c2670d3bce5275e0d1610272958121af87787bb)。M0 的四个同版抽样 SHA 相符不等于整包相同；实际装机文件优先。未独立验证该构建元数据的来源。 |
| PATH CLI | [启动脚本:1–3](</Users/shishanshan/.local/bin/dsh#L1-L3>) 指向 [本机源码 CLI manifest:1–6](</Users/shishanshan/Downloads/code/deepseek-harness/apps/cli/package.json#L1-L6>) 的 `0.1.0-rc.5`。两棵源码树不是开发或验收路径；本轮没改动。 |
| Browser Use | 用 ASAR-aware `existsSync` 对安装及正式 Profile 包根复核 Registry、Runtime、Playwright MCP、Stagehand Native 四包均不存在；[能力目录:675](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh/docs/capability-seams.md#L675>) 是单 Provider seam，不代表安装成功。M0 对 9222/9230 的观测不证明业务 CDP，在本轮未重探。 |
| SQLite | 已安装 Electron 的 Node 模式内存查询 `SELECT sqlite_version()` 成功，返回 `3.53.4`，无落盘、无应用 GUI 启动。真实 Host 绑定、迁移/权限/崩溃恢复仍 UNKNOWN。优先验证内置 `node:sqlite`，避免先引入 native addon 安装脚本。 |
| 多实例隔离 | 发行 Desktop 的安全第二实例路线 **UNKNOWN**。同版官方 [开发 launcher](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/apps/desktop/scripts/dev.ts#L59-L90) 是真实 Electron 开发路线，不等价于当前安装包，并可能注册 LaunchServices。正式应用 [打包 main:7586–7616](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L7586-L7616>) 有 `DSH_HOME` 与 desktop Profile 锁逻辑，且 [main:14459–14465](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L14459-L14465>) 有 Electron 单实例锁。只改 `DSH_HOME` 或 `open -n` 不能作为隔离证据。[Electron 44.7.0 userData 参数](https://github.com/electron/electron/blob/v44.7.0/shell/app/electron_main_delegate.cc#L250-L259)和[单实例实现](https://github.com/electron/electron/blob/v44.7.0/shell/browser/api/electron_api_app.cc#L1064-L1093)支持双根候选，但 DSH 仍有[按应用名的日志路径](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/apps/desktop/src/main.ts#L83-L95)、[URL scheme 注册及更新检查](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L21634-L21765>)。推荐**独立 macOS 测试用户或 VM**，不承诺同用户双根完全不触及正式 OS 状态。 |

## M1 接口闸门（以实物为准）

| 能力 | 安装包源码位置 | 当前状态 |
|---|---|---|
| Host apply 和 Service | [Cordis registry:91–133](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/cordis/src/registry.ts#L91-L133>)；[service:11–58](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/cordis/src/service.ts#L11-L58>) | 已静态确认，树外包真实装卸待测。 |
| Bundle | [插件管理:944–996](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L944-L996>) | `installBundle`、`setBundleEnabled` 已静态确认；实际独立 Profile 操作未试。 |
| Client | [manifest:86–100](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-package-manifest/src/types.ts#L86-L100>)、[Loader:891–917](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-modules/src/index.ts#L891-L917>)、[Schedule slot:218–246](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-schedule/src/client/index.ts#L218-L246>) | lazy-CJS、`./client`、slot 配对可证，第三方构建闭包待验。 |
| Typert Remote | [Host Loader:430–451](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-typert-loader/src/index.ts#L430-L451>)、[Client 类型:611–636](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-typert-protocol/src/types.ts#L611-L636>)、[官方生成器:30–79](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/typert/generator/README.zh.md#L30-L79) | `./typert` + `./remote` + `$mount` 有证据；[PeerScope/RemoteInvocation:463–509](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-typert-protocol/src/types.ts#L463-L509>) 证实 `this.ctx.invocation.peer.principal` 来自 Host 且不是请求字段；第三方实际 GUI principal 种类、其稳定性、独立生成及实际撤除仍 UNKNOWN。生成器示例依赖仓库形状，不能直接假定照搬。 |
| Tool / Agent | [Tool schema:484–516](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-tools/src/schema.ts#L484-L516>)、[Agent 类型:190–310](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent/src/runtime-types.ts#L190-L310>) | 静态可用，Tool 注册不在 M1 范围。 |

其余 UNKNOWN：独立路由/deep link、Playwright Library 与缓存 Chromium 的精确匹配、可靠 owned 进程树确认、崩溃后回收和证据预览通道。没有构建、安装或业务浏览可以用来替代这些门禁。
