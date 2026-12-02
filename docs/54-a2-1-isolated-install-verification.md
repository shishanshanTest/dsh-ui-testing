# A2-1｜隔离 Profile 安全安装试验

**结论：目标归档已通过原装 PluginManager 安装到一次性隔离 Profile，保持未启用。正式 `desktop` 未安装、未启用、未写入、未重启；未启动额外 Desktop GUI 或 Chromium。**

| 门禁 | 实际判定 |
|---|---|
| `ISOLATED_PROFILE_VERIFIED` | **通过**：新私有 DSH_HOME，三个试验 Profile 均从空白创建；系统拒绝越界写；正式 Profile 五项 A1 哈希/mtime 不变。 |
| `INSTALL_POLICY_VERIFIED` | **通过**：父端系统断网与文件写限制；7 个实际管理器包管理调用逐个读回 pnpm 配置、确认 `EPERM` 并记录 argv/退出，包括恢复。 |
| `LIFECYCLE_BLOCKED_VERIFIED` | **通过（所测路径）**：本地哨兵安装成功，marker 正控制有效；依赖 lifecycle、根 lifecycle 与 pnpmfile marker 均未出现。恢复试验也未出现 marker。 |
| `OFFLINE_INSTALL_VERIFIED` | **通过**：目标试验 `add` 在同一断网和禁脚本条件下退出 0，下载计数 0、无自动联网回退。 |
| `BUNDLE_INSTALLED_VERIFIED` | **通过（隔离）**：真实库存 `installed=true`、`0.3.0-a2.0`，501 个磁盘文件逐字节匹配原归档；依赖和缓存验证无须启用。 |
| `DISABLED_STATE_VERIFIED` | **通过（隔离）**：传 `enabled:false`，官方返回 false；库存 disabled，Bundle 选择和实际可组合层均为空，未加载 UI Testing Host/Client 或工具。 |
| `ROLLBACK_VERIFIED` | **通过（受控拒绝路径）**：版本错配触发官方恢复子进程，同策略退出 0，manifest/lock 和依赖删除回到空基线。未卸载成功的目标，未演练正式 Profile 回滚。 |

## 1. 隔离环境与实际调用

- [隔离路径记录](../artifacts/a2-1-isolated-location.txt)：`/private/tmp/dsh-ui-a21-trial.cKsQ7XPz`（`0700`），其中 `dsh-home/profiles/{sentinel,recovery,target}` 分开验证，无正式锁文件复制。`HOME`、`DSH_HOME`、XDG config/data/cache、`TMPDIR` 及 pnpm store 全在根内。根下 `inputs/` 是 0400 的脚本、本地哨兵及原候选副本，原件未变。
- [预检](../artifacts/a2-1-isolated-evidence/preflight.json)：先复核[原候选](../artifacts/dsh-ui-testing-0.3.0-a2.0.tgz)和隔离副本 SHA-256 均为 `c013c4d0551fca5685e620b61525575d3076b561cae9eba87641ccd6e2d91c0d`，501 个成员。用 `/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness` 的 `ELECTRON_RUN_AS_NODE=1`、`--no-global-search-paths` 执行[试验工装](../packages/dsh-ui-testing/scripts/a21-isolated-install.mjs)，通过安装锚点加载原装 `PluginManager@0.2.2-rc.5`，build `3f85d888b1297107937d9bd5b853f7e733e179a4`。不挂实际桌面 loader、HMR、Agent Loop 或 GUI；工具检查使用安装版 ToolsService 和空 prompt 接缝。
- 工装调用 `ctx.pluginManager.installBundle(path,{enabled:false,expected,requestId,registry:'https://registry.npmjs.org/'})`。继续由原装管理器处理提交、锁、失败恢复、库存与组合；工装只为 packageManager 提供策略验证与原装 pnpm 启动器，不手写安装动作。实际 pnpm 是随 Desktop 的 `runtime/primary-runtime/dependencies/pnpm/bin/pnpm.mjs`（`11.28.5`），由同一 Electron `--expose-internals` 执行；不存在 `approvedBuilds` 或版本豁免。
- [Seatbelt 策略](../artifacts/a2-1-isolated-evidence/policy.sb) 从 Manager 父进程继承至 pnpm 及所有后代：`deny network*`、默认拒绝文件写，唯一实际文件树写入许可为隔离根，另允许 `/dev/null` 设备。Manager 及每条包管理调用的回环连接和根外临时 marker 写均返回 `EPERM`。未尝试任何外部目标。策略约束的是本次进程树，不声称约束同机其他进程；未读取正式用户凭据。
- `env -i` 白名单启动。`pnpm_config_offline=true`、`pnpm_config_ignore_scripts=true`、`pnpm_config_ignore_pnpmfile=true`、`pnpm_config_registry=https://registry.npmjs.org/`，私有 store，`pm_on_fail=error`，无 fallback；每次运行真实 pnpm `config get` 验证四项。Registry 固定仅为解析输入，不是联网许可。[逐调用 argv/配置/退出记录](../artifacts/a2-1-isolated-evidence/subprocesses.jsonl)。

## 2. 哨兵、恢复和目标安装

| 路径 | 观察与证据 |
|---|---|
| `sentinel` | 无害包 `dsh-a21-sentinel@1.0.0` 通过管理器安装，pnpm 退出 0。预先运行自己编写的 marker writer 正控制成功；随后依赖 `preinstall/install/postinstall/prepare`、根 `preinstall/postinstall` 和 `.pnpmfile.cjs` 标记全未出现。没有通过无保护安装验证单个钩子本来一定会调度；证据是明确的 `ignore-scripts/ignore-pnpmfile` 生效、安装完成及 marker 不出现。[管理结果](../artifacts/a2-1-isolated-evidence/sentinel-manager.json) · [完整 pnpm 日志](../artifacts/a2-1-isolated-evidence/sentinel-pnpm.log) |
| `recovery` | 在另一个空 Profile 用同一无害包故意要求版本 `9.9.9`，`add` 成功放入 `1.0.0` 后被官方预期检查拒绝（`unexpected-package`）；真实触发 `install --config.lockfile=false`（该 Profile 原无锁），策略和网络/写入边界再次验证，恢复子进程退出 0。原 manifest 字节恢复、锁不存在、目标依赖与 Bundle 均不存在。store/log 保留。**未覆盖有既有 lock 的 `--frozen-lockfile` 分支**；工装同一守卫会拦截并验证其参数和配置，但本轮没实际触发。[管理结果](../artifacts/a2-1-isolated-evidence/recovery-manager.json) · [完整 pnpm 日志](../artifacts/a2-1-isolated-evidence/recovery-pnpm.log) |
| `target` | 官方 `installBundle` 保存了 `dsh-ui-testing@0.3.0-a2.0`，`enabled:false`、`changed:true`、pnpm 退出 0、未触发恢复子进程，pnpm 记 `downloaded 0`。**Manager 返回 `application:restart-required`, `restartReason:no-hmr`**，符合独立 Manager 未配置 HMR；这是保存而非实时应用，未重启也不需要为此次读盘验收重启。pnpm 有通用 **peer dependencies 警告**：普通 Profile 依赖树没有安装 Typert peer，锁中只记录该声明；实际产品读取的是 Desktop 绝对锚点。没有隐藏警告或顺手安装 Typert。[正式返回](../artifacts/a2-1-isolated-evidence/target-manager.json) · [完整 pnpm 日志](../artifacts/a2-1-isolated-evidence/target-pnpm.log) |

## 3. 安装状态、依赖与写入

- [原装库存](../artifacts/a2-1-isolated-evidence/target-inventory.json) 实际仅一条已安装目标，`enabled=false`，活动插件和工具列表空；[原装 Profile 解析](../artifacts/a2-1-isolated-evidence/target-composition.json) 返回零选中层。这证明隔离 Host 未挂 UI Testing，未创建 Client/Slot 或 Agent Tool；不是对正式 Desktop 界面的视觉检查。没有安装其他无关插件。试验目录无 Runner 账本或浏览器运行记录。
- [依赖读回](../artifacts/a2-1-isolated-evidence/installed-dependencies.json)：从实际安装目录物理入口加载私有 Core `1.59.1`，Electron Host 验证函数和独立 Node 装载**同一真实绝对入口与清单指纹**；独立进程只做解析，不启动实际 Owned Runner。Typert `0.2.2-rc.5` 身份等于安装树原装服务类，路径在 Desktop `app.asar`。Headless Shell `1217`、FFmpeg `1011` 缓存 24 文件验证通过，无 Chromium/FFmpeg 启动。目标 `node_modules` 唯一顶层依赖为 `dsh-ui-testing`；501 个归档成员读回逐字节一致。
- 隔离 target：manifest 由空依赖变为一个本地 tarball 引用，Bundle selection 仍为空；[新锁](../artifacts/a2-1-isolated-evidence/target-pnpm-lock.yaml) 为 v9.0、单 importer 与单目标 package/snapshot，Typert 只是 peer 声明而非实际依赖。根 `cordis.patch.yml`、`cordis.yml` 保持 `[]`，workspace 保持原始测试选项。其余实际写入为 `.plugin-manager` 日志、试验 `node_modules`、私有 store/cache/tmp、工装日志与输入。 [审计总清单](../artifacts/a2-1-isolated-audit.json) 含根内所有文件、五项正式哈希和目标状态文件大小/摘要；工作区只额外保留工装、本报告及证据副本。
- 三次各自的 `package.json.lock` 与 `.plugin-manager/run.json` 均不再存在。7 个被记录的管理器 wrapper 全部返回，检查 PID/命令无该根相关活动包管理进程。完整 [执行日志](../artifacts/a2-1-isolated-install.log)。保留隔离根、候选和失败现场；没有销毁或回滚成功安装。正式五文件与 A1 哈希/mtime 一致，无正式包目录出现；正式 Desktop 未重启、PoseWear 未变。

## 4. 下一步 A3 建议（仅计划）

1. **另行授权**才允许在当前隔离产物上验证启用；先重验候选、保留独立 Profile/日志和回滚点，处理 `no-hmr` 及 GUI 数据隔离。若要看到实际工作台，必须另行批准 GUI 最小试验和同一二进制的 userData/锁/网络隔离；绝不把 `DSH_HOME` 单独当完整 GUI 隔离，也不与正式 GUI 并行或自行重启。可先用独立非 GUI 框架验 Host 装载，不把它报成真实 Deck/Slot 渲染。
2. A3 启用验收应逐层检查：状态由 disabled 到 active（限定在隔离试验）、Host/Remote、Client Slot、授权前工作流不可用；若用户再批准真实浏览器和工作台操作，只用内置合成 fixture，经证据链与租约回收验收。测试完成后停用/卸载/清理按新授权执行，检查没有残留进程，不扩成正式安装。
3. **正式 `desktop` 安装或启用均不在本次范围。** 隔离成功没有证明实时 Manager 可注入单次策略或正式现有依赖的离线覆盖；须先另行评估并经授权，不能复制隔离树到正式 Profile 或沿用孤立锁。
