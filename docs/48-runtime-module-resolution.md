# A2｜隔离模块解析实测

**新版产品路径已验证。** [最终归档日志](../artifacts/a2-archive-closure.log) 来自实际解包布局：Host 与 standalone Node Runner 选择同一真实私有入口和清单指纹；实际旧版 Typert 不会替换 Host 使用的 Desktop 对象；错误锚点、缺 Core、旧 Core、修改入口、越界符号链接、Host 指纹不一致均被拒绝。另有[新版归档真实 Chromium 启动日志](../artifacts/a2-archive-chromium.log)。下文为 B5/A2-0 历史基线，详见 [51](51-bundle-dependency-closure.md)。

## A2-0 初审记录（历史）

当前运行环境：Desktop `0.2.2-rc.5` / `3f85d888b1297107937d9bd5b853f7e733e179a4`，macOS arm64；Host 探针使用随 Desktop 的 Electron RunAsNode（Node `24.21.0`），Runner 负探针使用现有独立 Node `24.15.0`。所有正／负探针不启动 Chromium、不填正式 Profile。清除 `NODE_PATH` / `NODE_OPTIONS`，使用 `--no-global-search-paths`，临时 Profile 建在系统私有临时根而非用户目录祖先链。

| 依赖 | 正确 pins / 真实路径 | 当前兼容性或拒绝结果 |
|---|---|---|
| DSH Typert | `0.2.2-rc.5`，实际文件 [Typert 入口](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-typert-protocol/lib/index.js>)。真实 `TypertRemoteService`、安装版 Gateway 模块载入。 | 正确安装源 **通过**。普通 live Profile 探针发现外部 `0.1.0-rc.5`；隔离负试把实际旧包链接放入插件私有 `node_modules` 后，真实 `PluginPackages` 选中了旧版，否定“共享表永远优先”的假设。现候选没有正式拒绝这个来源。 |
| Cordis | `4.1.0`，与 Typert 同一 [Desktop 安装树](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/cordis/package.json>)；服务运行使用这一份。 | 普通模拟 Profile 查找曾返回开发 checkout 的 `4.0.1`，不应使用。 |
| Playwright + Core | 隔离 probe 中实物 `1.59.1`，私有 `vendor/node_modules`；另一试验只从绝对 `runtime/vendor/playwright-core/index.js` 载入，不存在 wrapper。 | `core.chromium === wrapper.chromium`，`launchServer/connect` 可用；不是新候选的产品路径验收。现归档缺少二者，从归档真实 Host 执行业务在创建浏览器账本前抛 `MODULE_NOT_FOUND`。从归档实际 Runner 的 IPC 子进程退出 1，错误为 `Cannot find module 'playwright/package.json'`。 |
| Chromium / FFmpeg | `playwright-core@1.59.1` 的 [browser pin 表](</Users/shishanshan/node_modules/playwright-core/browsers.json>) 给出 Headless Shell `1217` 和 FFmpeg `1011`；[现有指纹](../artifacts/chromium-1217-static-files.json)。 | 实际校验私有 cache 根 `0700`、canonical 路径和 24 文件尺寸及 SHA-256；没有运行二进制，不判断本轮启动能力。 |

## 实测用例及证据

1. **旧归档真实装载，不做安装**：将 B5 归档解到临时 `profiles/desktop/node_modules/dsh-ui-testing`，构造最小临时 Profile manifest。使用 Desktop 实际 `loadProfileDirectory`、`createRuntimeResolution`、真实 `Context.plugin(PluginPackages)`，确认 Bundle 列表的该项、相同 app.asar Typert，以及干净场景中 Host 入口成功 import。无 Playwright 的负路径另独立执行。
2. **真实版本遮蔽**：同一临时布局，加入旧 Typert 实物的显式测试链接；`packageOf` 选择 `0.1.0-rc.5`。直接锚定安装路径仍载到 `0.2.2-rc.5`。这不是结构 mock。产品尚未新增启动前拒绝旧版本的分支，不将探针断言当作产品拒绝。
3. **真实 Runner 子进程**：归档 Runner 通过父进程 IPC 通道正常进入依赖装载，`HOME`、`TMPDIR` 指向隔离目录；Playwright 缺失退出，无浏览器运行标记。没有启动/终止任何现有 Desktop 或 Chromium 进程。
4. **正向可行性探针**：从开发依赖目录复制真实 JS 包字节到隔离私有目录，引用绝对文件入口，不从用户目录运行。对 Chromium API 导出做身份和值核对；无启动。开发目录是这次 *probe 输入*，不是可信的发布来源。
5. 安装树 `parseInstallSpec` 实际接受绝对本地 `.tgz` 参数。没有调用 `installBundle` 或 pnpm，不能由语法通过推断依赖安装、锁文件或 HMR 的运行行为。

[原始测试输出（路径与失败点）](../artifacts/a2-0-isolated-resolution.log)。后续正向验收必须从**新归档**出发，分别用安装版 Host 和独立 Node Runner，验证双路径一致、缓存 revision/指纹、缺失、两类错误版本与符号链接越界；不能只对计划路径或隔离样机作断言。
