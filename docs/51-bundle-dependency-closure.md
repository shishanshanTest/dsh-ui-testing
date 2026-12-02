# A2｜新版 Bundle 依赖闭包

## 发布物与依赖

[候选 `dsh-ui-testing@0.3.0-a2.0`](../artifacts/dsh-ui-testing-0.3.0-a2.0.tgz)：**501 个唯一普通文件，2,554,363 字节**，SHA-256 `c013c4d0551fca5685e620b61525575d3076b561cae9eba87641ccd6e2d91c0d`。[完整成员](../artifacts/a2-bundle-files.json) · [依赖版本清单](../artifacts/a2-dependency-versions.json)。离线 `npm pack --offline --ignore-scripts`，逐件与发布源码比对。保留历史 B5/M1-A 归档，未覆盖。无浏览器二进制、第三方 `node_modules`、旧 wrapper、凭据、临时运行数据或 SQLite。

[第三方来源清单](../packages/dsh-ui-testing/THIRD-PARTY.json) 和 465 个 `playwright-core@1.59.1` 文件（10,466,611 B）均发在包内；与已核验[上游原件](50-playwright-core-package-verification.md)逐文件一致，不从已安装开发目录拷贝。包含 [LICENSE](../packages/dsh-ui-testing/vendor/playwright-core/1.59.1/LICENSE)、[NOTICE](../packages/dsh-ui-testing/vendor/playwright-core/1.59.1/NOTICE)、[ThirdPartyNotices](../packages/dsh-ui-testing/vendor/playwright-core/1.59.1/ThirdPartyNotices.txt)。提取未执行包代码或脚本；正式测试只加载 JS API，不执行上游 CLI/生命周期。主包无 npm Playwright 依赖，保持唯一 Typert peer；Host 使用 Desktop 共享 Cordis 4.1.0、Typert/Gateway/Tools 0.2.2-rc.5，Client 使用宿主 React，不重复封装。

## 实际门禁

| 门禁 | 判定与证据 |
|---|---|
| `PACKAGE_BUNDLED` | **PASS**：新版归档内 private Core 465 成员、原件指纹、许可证和来源清单完整。 |
| `HOST_RESOLUTION_VERIFIED` | **PASS**：真实 Electron Host 从解包件通过共享验证器加载对应的私有绝对 `index.js`；Core 缺失/版本错误/内容错误/链接越界均拒绝。 |
| `RUNNER_RESOLUTION_VERIFIED` | **PASS**：独立 Node 进程从同一解包树加载同一版本、实际入口和 manifest 指纹；缺失、错误版本和父子运行时身份不一致均未进入浏览器 open。 |
| `TYPERT_VERSION_VERIFIED` | **PASS**：真实 Desktop 安装锚点定位 `0.2.2-rc.5` 的相同服务类；在归档目录加入实际旧版仍不能覆盖；尝试用旧包作安装锚点被拒绝。没有修改任何宿主包。 |
| `BUNDLE_DEPENDENCY_READY` | **PASS（归档闭包）**：Core 可脱离工作区/用户级依赖；保留目标机器外置浏览器/FFmpeg 与明确 Node 运行时前置。安装器实际变化只在后续 A2-1 授权后验证。 |
| `ARCHIVE_RUNTIME_VERIFIED` | **PASS（隔离归档、本机 fixture）**：新 tarball 的 Host/Typert/Runner 接线成功启动固定 Headless Shell，产出真实证据，确认回收和租约释放。不是实际 Desktop 安装态。 |

## 关键实现与试验

- [共享运行时](../packages/dsh-ui-testing/src/browser/runtime-dependencies.js) 验证 canonical 根、固定 manifest SHA-256、包名/版本/路径、所有文件 SHA-256 和大小、`require.resolve(绝对入口)`，并与父进程期望对象比对。运行前验证外置 [24 文件清单](../packages/dsh-ui-testing/fixtures/chromium-1217-static-files.json) 的固定摘要、缓存权限、路径及逐文件哈希。在现有 macOS arm64 私有缓存核对 Chromium `1217` 和 FFmpeg `1011`；本次未运行 FFmpeg。依赖错误有明确 code；Remote 工作流仅持久化允许的诊断码，不公开本机路径。 [Runner](../packages/dsh-ui-testing/scripts/b3-owned-runner.mjs) 复验父端身份/缓存，独立 Node 使用 `--no-global-search-paths` 与白名单 env；启动日志记录版本与身份。
- [Desktop Typert](../packages/dsh-ui-testing/src/host/desktop-typert.js) 接收 `profileContext.installAnchor`，必须解析为当前 Electron `process.resourcesPath` 下的 Desktop app.asar 安装锚点。以绝对文件检查/读实际 Typert manifest，绝对加载其 `lib/index.js`；没有为插件使用 `NODE_PATH`、旧 Home 或私有 Typert 的回退。现有 Host 保持真实 Typert service 子类；[原框架测试](../packages/dsh-ui-testing/tests/host.contract.test.mjs) 保留断言，改用真实安装锚点而非手工注入解析钩子。
- [隔离脚本](../packages/dsh-ui-testing/scripts/a2-archive-closure.mjs) 从系统私有临时目录中的最终 tarball 解包件执行。在插件目录加真实旧 Typert 时，普通查找可取旧版、产品则使用实际 Desktop 对象；私有 Core 缺失时 HOME 与 `NODE_PATH` 中的旧版诱饵未被加载。负试还覆盖错版、修改入口、符号链接越界、错误父端身份、拒绝任意浏览器路径。Runner 探针只等真实启动诊断，不发送 `open`。详见 [归档解析日志](../artifacts/a2-archive-closure.log)。第一次工装使用 Electron `fork` 等待退出失效；改用产品同类 `spawn`/JSON IPC/exit 后复跑通过，无浏览器启动。
- [回归](../artifacts/a2-regression.log) **161/161**（152 Node，其中含替身、文件/IPC/SQLite 和新增真实 Core 加载；9 安装版 Electron/Cordis 框架含新增 2 个 Typert 实测）。另计一次不启动 Chromium 的解包依赖验收，以及 **1 次真实 Chromium**。未做整套三模式重跑、未调用模型。
- [实机日志](../artifacts/a2-archive-chromium.log) 与 [结果](../artifacts/b5-host-Giicm0/summary.json)：从独立解包树通过已安装 Cordis、Typert Gateway、真实 ToolsService 和 Host 运行 Hybrid，只访问合成 library。产出 3 页、5 状态、两条需求 1 符合/1 差异以及 15 个候选，真实截图 Remote 读回长度/SHA-256 一致。 [启动身份](../artifacts/b5-host-Giicm0/data/explorer-ecWQc4/runtime-start.json) 为 Headless Shell `147.0.7727.15`；[Runner 清理](../artifacts/b5-host-Giicm0/data/explorer-ecWQc4/runner-cleanup.json) 退出 `code=0`、无信号、临时目录消失；[账本](../artifacts/b5-host-Giicm0/data/browser/browser-leases.sqlite) 0 活跃、1 历史世代，只作已登记进程与租约范围的证明。

## 下一阶段：A2-1 申请，不执行

限定指定归档及 SHA-256、当前 `desktop`，只允许官方管理器 `enabled:false`；不默认安装再禁用。 [A1 基线与私有备份](46-a1-current-profile-baseline.md) 的五个文件在本轮读回复核摘要及 mtime 不变。A2-1 开始时必须重新查锁、候选和基线，明确网络和构建脚本约束。管理器仍使用 pnpm 并可能重新合成 Profile，即便 UI Testing 不启用；若无法限制网络/脚本、出现未知异动或 `restart-required`，停下。验证安装后新包只处于已安装/未选中，无活动 Host/Client/Remote/Runner，其他插件未变。卸载和回滚方案见 [49](49-bundle-install-readiness.md) 与 [Bundle 说明](../packages/dsh-ui-testing/README.md)。本轮未安装、启停、重启、升级、执行第三方安装脚本或访问业务网站；未修改正式 Profile、Desktop、Harness 或 PoseWear。
