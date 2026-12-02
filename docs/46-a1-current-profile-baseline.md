# A1｜Desktop 当前 Profile 基线、备份与安装预检

采集窗口：2026-12-01 11:25–11:30（Asia/Shanghai）；快照时间 11:28:28.960689。目标为当前运行的 **`desktop`**，Profile 真实路径 `/Users/shishanshan/.dsh/profiles/desktop`。不沿用 [M1-B0](16-m1b-backup-and-install-preflight.md) 的文件或摘要。本轮未安装、启用、停用、卸载、运行 pnpm 安装、重启、启动 Chromium 或改动 Profile、PoseWear、Harness。

| 门禁 | 实际结果 |
|---|---|
| `BASELINE_VERIFIED` | **PASS**：当前运行环境、管理器库存、五个源文件与操作锁实测，备份前后源文件状态一致。 |
| `BACKUP_VERIFIED` | **PASS**：新建私有目录；只复制获准四文件，逐个 SHA-256 和字节比较；第五项仅哈希。 |
| `BUNDLE_VERIFIED` | **PASS**：指定新版 `0.2.0-b5.0`；62,025 B、33 个不重复普通归档成员、成员与当前源码逐字节一致。 |
| `INSTALL_PREFLIGHT_READY` | **未放行**：当前 Desktop 发布物和 Profile 私有依赖均不提供 Playwright；检测到用户级回退和 Typert 版本混用风险。尚不能证明安装后 Host/Runner 的真实解析闭包，也未证明 A2 可限制 registry、构建脚本和热重合成副作用。 |

## 1. 当前运行版本及库存

- [实际 Desktop manifest](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/package.json>)：`0.2.2-rc.5`、`nightly`、commit `3f85d888b1297107937d9bd5b853f7e733e179a4`，`dshBuildDirty=false`。以应用自带 Electron RunAsNode 读取同一安装树的 [runtime manifest](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/desktop-runtime.json>) 和运行时版本：macOS arm64，Electron `44.7.0`、Node `24.21.0`，pnpm release 元数据 `11.28.5`，Host 协议 `4`；安装共享 Cordis `4.1.0`。没有用 PATH 上的 DSH CLI 替代。
- 管理器 `list_bundles`：**28 个条目、18 个选中**（13 个内置、5 个 Profile 自装）；Profile 实际直接依赖 6 个。管理器的 `installed` 值对 Profile 自装为真，不代表安装树内置包不存在。下表由实时库存、当前 manifest 顺序和已安装依赖版本交叉核对；不输出配置或带凭据的来源。

| 类型 | Bundle / 状态 |
|---|---|
| 安装内置，已选中，均 `0.2.2-rc.5` | `@deepseek-ai/` 下 `dsh-base`、`dsh-web-app`、`dsh-experimental-auto-review`、`dsh-experimental-inspector-profile`、`dsh-experimental-terminal-bundle`、`dsh-experimental-session-search`、`dsh-experimental-session-titles-bundle`、`dsh-experimental-badge-skill-bundle`、`dsh-experimental-ralph-bundle`、`dsh-experimental-plugin-market-bundle`、`dsh-experimental-cot-translation-bundle`、`dsh-experimental-tool-worktree`、`dsh-experimental-forge-bundle`。 |
| Profile 自装，已选中 | `superpowers-dsh@0.4.0`（link）、`@deepseek-ai/dsh-subagent-claude-code@0.2.2-rc.5`、`dshmarket@1.80.0`、`dsh-posewear@0.1.0`（link）、`@local/dsh-plan-advisor@0.1.0`（link，与旧基线不同）。 |
| Profile 自装，未选中 | `@deepseek-ai/dsh-subagent-codex@0.2.1-rc.5`，实时 `incompatible-version`；既有状态，不在 A2 修复范围、不授予豁免。 |
| 安装内置，未选中，均 `0.2.2-rc.5` | `@deepseek-ai/` 下 `dsh-acp-app`、`dsh-headless`、`dsh-sdk-app`、`dsh-sdk-minimal`、`dsh-experimental-voice-input-bundle`、`dsh-experimental-liveshare`、`dsh-cua-bundle`、`dsh-personalized-recommendations`、`dsh-deepseek-chat-import`。 |

- `list_plugins` 分页 offset `0/100/200`，**238 条**（库存总数，不是启用数；全量原始分页见本次只读工具结果）。核对关键行：`plugin-manager`、`hmr`、Typert Loader/Gateway、`remote-access`、原生 Tool executor、`dsh-posewear`、`dsh-market`、`plan-advisor`、`superpowers-dsh` 和现有 Session Workbench/MCP 行处于启用/active；`tool-plugin-manager`、`tool-executor-ptc` 显式未启用。未见 UI Testing Bundle/活动行，Profile 五文件无 `dsh-ui-testing`/`ui-testing` 记录、无目标包直接 manifest。这不是实际 Client 插槽探测。
- **锁**：[PluginManager `change`:1377](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1377-L1381>) 锁定 `package.json`， [锁实现](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-atomic-write/src/index.ts#L243-L271>) 实际使用 `<文件>.lock`（含退出接管标记）。采集与备份读回时未见 `package.json.lock`、`*.lock` 或相关接管标记，无锁被创建、接管或删除。证据只说明观察窗口无操作锁文件，不宣布 Desktop 停机、独占或未来写窗口空闲。

## 2. 源文件指纹及备份校验

mtime 为 **Asia/Shanghai**；纳秒级源元数据见[私有备份清单](</Users/shishanshan/Library/Application Support/UI Testing Preflight Backups/A1-20261201T032828Z-xapw_3h2/A1-manifest.json>)。`cordis.yml` 仅记录此处指纹和元数据。

| 源文件 | 字节 / 源权限 | 源 mtime (UTC+08:00) | SHA-256（有备份的四项源与备份相同） | 备份 |
|---|---:|---|---|---|
| `package.json` | 1,450 / `0600` | 2026-11-30 14:36:51.826294 | `a3b3e486a07a2e18564fb4bd441b1a1cd7aee0ac42aadd3a1f365b6ba7feeb0c` | 1,450 B / `0600` |
| `cordis.patch.yml` | 17,510 / `0600` | 2026-11-30 14:48:00.062463 | `693104cd94bc2ef4b60e49247ce85ebd243b90e802c726d38c7087fe56a34e58` | 17,510 B / `0600` |
| `pnpm-lock.yaml` | 38,699 / `0600` | 2026-11-30 14:36:51.713131 | `d5911b39d8caec8da27de1bed42261ed6dc4dcceb1b7e12137d20462fbca801b` | 38,699 B / `0600` |
| `pnpm-workspace.yaml` | 61 / `0644` | 2026-10-10 11:06:57.879155 | `ae7c5b68e2f157528e62885804e69e88583897b775e03c86fcbe52feaf498aba` | 61 B / `0600` |
| `cordis.yml` | 223 / `0644` | 2026-11-30 14:42:10.101545 | `c300dcf2ebc5f02062d6591268d29d3db6fe45e0cb138f5467276fe2ba06076e` | **未复制** |

新备份目录：`/Users/shishanshan/Library/Application Support/UI Testing Preflight Backups/A1-20261201T032828Z-xapw_3h2`。专用父目录和快照目录均 `0700`，本机 Data 卷、真实路径不在 Profile、仓库、CloudStorage、iCloud Drive、Desktop 或 Documents 内；未同步、上传或覆盖历史。文件排他创建（不跟随符号链接），`fsync` 后逐字节读回，清单 `0600`，备份前后复核五源项及操作锁。未复制 Cookie、Token、密码、Keychain、`.env`、`.npmrc`、会话数据、依赖目录或链接目标。对四个获准文件做内存结构检查，不打印敏感值；补丁 `!!js` 作为数据而非执行，8 个 `apiKeyEnv` 是环境变量**名称**，锁中的 `cookie` 是 npm 依赖名。**保留至少到安装、停用、卸载、恢复四项验收全部结束后 14 天，不设自动删除。**

## 3. 候选发布闭包和依赖风险

- [候选](../artifacts/dsh-ui-testing-0.2.0-b5.0.tgz) `dsh-ui-testing@0.2.0-b5.0`，**62,025 字节，33 个唯一普通文件**，无链接或越界项；SHA-256 `b4a5b1bfe6052425e0c6fc193b191466219ca081f39268ff9c3602b5aefe4fed`。[成员清单](../artifacts/b5-bundle-files.json)。对每个归档成员和发布源码逐字节比较，无需解包至 Profile；旧 M1-A 未用作安装输入。
- 归档内 [manifest](../packages/dsh-ui-testing/package.json) 要求 DSH `0.2.2-rc.5`、Node `>=24.9.0`；无直接 `dependencies` / `optionalDependencies`，无安装生命周期脚本、`binding.gyp` 或内置 `node_modules`。`build` / `test:unit` 不属于安装钩子。 [patch](../packages/dsh-ui-testing/cordis.patch.yml) 仅插入自有 `ui-testing` 行，不改现有行；因此必须在管理器层指定不选中 Bundle，不能假定补丁本身是 disabled。
- **Typert：**必须 peer `@deepseek-ai/dsh-typert-protocol@0.2.2-rc.5` 在 Desktop 安装共享表中已提供该版本；从 Profile（含模拟未来包路径）的**普通 Node 查找**却会找到用户主目录关联到旧 checkout 的 `0.1.0-rc.5`。实际 DSH 有 [Profile resolver](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-app-boot/src/profile-resolution/resolver.ts#L594-L665>)，故这证实 fallback 版本冲突风险，**不**证实实际 DSH Loader 一定取了旧版本。B5 归档测试通过显式钩子定位安装版，不能替代实际安装态验证。
- **Playwright：**peer `playwright@1.59.1` 声明 optional，但启用 Explorer 后 [Host 执行器](../packages/dsh-ui-testing/src/host/fixture-runtime.js#L36-L47) 与 [Runner](../packages/dsh-ui-testing/scripts/b3-owned-runner.mjs) 实际需要它及 `playwright-core@1.59.1`。从 Desktop 安装树解析两者都 `MODULE_NOT_FOUND`，共享表无两者；Profile `node_modules` 和锁未提供，普通 Node 查询仅由 `~/node_modules` 回退到两者的 `1.59.1`。这解释工作区测试为何能运行，不是可控归档/安装闭包。回退包的 manifest 显示 Playwright 依赖 `playwright-core:1.59.1`、可选 `fsevents:2.3.2`，二者自身无安装生命周期钩子。外置私有 Chromium 缓存和 Node 不在归档，归档有缓存指纹文件；不把可用二进制等同 JS peer。**预检不批准通过用户级包的偶然回退满足依赖。**
- **Profile pnpm：**锁 `9.0`，`importers` 仅 `.`、129 packages / 129 snapshots、`excludeLinksFromLockfile:false`；workspace `nodeLinker: hoisted`、`autoInstallPeers:false`、无 `allowBuilds` 条目。Profile 无 `.npmrc`，用户 Home 存在它但未读取；生效 registry/代理/offline/build 策略本次未证明。阻止自动 peer 安装会减少自动拉包，不等于证明闭包存在。
- **网络、生命周期、重组、重启：**本地 tarball 本身不要求下载，[当前解析器](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/install-spec.ts#L70-L83>) 接受绝对 tarball。实际管理器 [pnpm add / registry fallback / 构建记录](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1028-L1069>) 没有强制 `--offline` 或 `--ignore-scripts`，既有依赖、缓存或有效策略可能引发网络/构建审查，失败可能留下待决 workspace 构建项。`enabled:false` [不选中新 Bundle，仍 publish/reload](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1096-L1110>)，会影响同一 Profile。当前 HMR 活跃，但 [结果可为 `restart-required`](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1339-L1398>)；不能承诺必需或无需重启，不自动重启。

## 4. A2 方案、停止条件和回滚（本次未授权执行）

1. **先补门禁，再申请 A2**：确定可审计的 Playwright/Playwright Core 固定解析路径，并在经单独批准的隔离 staging 中验证与实际 Desktop loader、独立 Runner 如何选依赖；不借用户级旧 Typert，不修改正式 Profile 试错。明确 manager 端真实网络与脚本政策、如何只禁用安装。若方案需要换候选哈希、改 manifest、安装依赖、访问 registry 或运行生命周期脚本，单独列出并批准。不能可靠做到 `enabled:false` 则不执行 A2。
2. A2 前重新核对绝对 tarball、当前 Profile/运行版本、当前基线与 `package.json.lock`。排除并发管理操作。只走支持本地绝对 tarball 且明确传 `enabled:false` 的官方入口；**不**默认安装再关闭、不批准 Build 或版本豁免。保存结果与安装后五项指纹及差异，要求唯一新 Bundle 为指定版本、installed=true、enabled=false，无活动 `ui-testing` Fiber、Remote/Client 工作台启动或浏览器进程。其他 Bundle、PoseWear 状态和 `cordis.yml` 不变。遇到网络/脚本意外、Profile 漂移、重组失败、未解释 warning 或 `restart-required`，立即停下，等另行批准，不自动补救或启用。
3. **回滚另批**：先保全现场、管理结果和五项指纹；若授权，使用官方停用/卸载针对仅此 Bundle，然后复核 28 个基线 Bundle、关键插件活动状态、依赖图及五文件。管理器失败不保证完全恢复（尤其 workspace），仍有错误才进入另行批准的四文件精确恢复，先排除并发写入/锁并确认没有其他合法变更，恢复源权限（两个原 `0644` 项中只恢复 workspace；`cordis.yml` 不写），核对逐字节 SHA-256。文件恢复不等于依赖树和运行态已恢复，二者必须再核实。不得根据本快照覆盖后来与本任务无关的改动、执行无界删除或擅自重启。

**仍未解决：**可控的 Playwright peer 供给、实际部署解析（含共享 Typert）、A2 网络/脚本边界，以及是否需要 refresh/restart 均需后续证据或授权。完成 A1 即暂停，不实施安装、启停、卸载或重启。
