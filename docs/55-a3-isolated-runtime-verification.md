# A3-1｜隔离运行时启用、身份与生命周期验证

原位复用 A2-1 [`target` 隔离安装](54-a2-1-isolated-install-verification.md)，没有新建或替换 Profile。目标归档 `0.3.0-a2.0` SHA-256 `c013c4d0551fca5685e620b61525575d3076b561cae9eba87641ccd6e2d91c0d`，启用前与 501 个安装成员逐字节一致。正式 `desktop` 五文件哈希/mtime 与 A1 一致，无目标安装；未启动第二个 Desktop GUI、个人 Chrome、Chromium、Owned Runner，没有模型请求或外部目标访问。

| 门禁 | 判定 |
|---|---|
| `PLUGIN_ENABLED` | **通过（过程）**：原装 `setBundleEnabled(...,true)` 保存已选层，隔离运行时启动后真实加载；最终按试验授权停用、卸载。 |
| `HOST_LOADED` | **通过**：安装版 Loader 的 `include:ui-testing` 活动 state 2，`uiTesting`、`uiTestingWorkflow` 服务可用；不是只看 manifest。 |
| `REMOTE_CALL_VERIFIED` | **通过**：通过真实 WebServer、Connection 登录签发的 cookie 和 Typert Gateway HTTP 调用 overview、创建、查询、取消未启动任务。旧 cookie 的同一路径在卸载前的停用阶段返回 `gateway/definition-unavailable`。 |
| `AGENT_TOOL_VERIFIED` | **通过（原生执行，不经模型）**：原装 AgentLoop 构造并登记的两个 Agent，通过原装 ToolsService/NativeToolExecutor 的 toolSet 和 batch 执行；白名单内创建项目/任务，白名单外 `UNKNOWN_TOOL`，停用后工具撤回。 |
| `AUTHORIZATION_VERIFIED` | **部分验证**：未登录 HTTP 401；独立的已认证 API Peer `FORBIDDEN`；真实 Browser 无法访问 Agent 所有的项目或取消其任务（`NOT_FOUND`）；未授权 URL 被 `INVALID_INPUT` 拒绝；未完成任务的证据读取 `NOT_READY`。**没有**已完成任务，未进入 `NOT_FOUND` 的“已完成但 artifact 未索引”分支；不把早期拒绝当索引验证。 |
| `LIFECYCLE_VERIFIED` | **部分验证**：Host / Remote / Agent 的启用→停用与对象撤回→再启用→末次停用→官方卸载闭环通过。无实际 Desktop Client Slot 或活动浏览器回收，本轮不将其算作通过。 |

## 1. 隔离执行与真实激活

原有 `/private/tmp/dsh-ui-a21-trial.cKsQ7XPz/dsh-home/profiles/target` 仍是 Profile；启用前无管理锁、无隔离相关运行进程、无 Browser Lease SQLite。A2-1 的官方返回、库存、组合及依赖文件与工作区副本一致。 [原安装依赖核验](../artifacts/a2-1-isolated-evidence/installed-dependencies.json) 锁定私有 Core `1.59.1` 的真实入口及 Desktop app.asar 中 Typert `0.2.2-rc.5`。

[工装](../packages/dsh-ui-testing/scripts/a3-isolated-runtime.mjs) 用实际 Desktop 二进制和 `ELECTRON_RUN_AS_NODE=1 --expose-internals --no-global-search-paths` 加载安装版 Cordis/Loader、Plugin Manager、`PluginPackages` 与 WebServer/Connection/Typert。只用原装 `setBundleEnabled`/`removeBundle` 改状态；结果含 `restart-required/no-hmr`。通过重新建隔离的 Cordis runtime（同一进程，独立 Context，不改 Electron userData 或单实例）应用已保存的层。为合法调试在**内存**添加 `localFixtureWorkflow` 的官方补丁覆盖，用私有数据目录、固定已允许 URL 策略和新 Agent Session ID；未写真实 Profile patch。注入给管理器和加载器的 ProfileContext 名是 `desktop` 以满足产品门禁，实际 dir 严格指向隔离 `target`，不从名字推导正式路径。

[系统策略](../artifacts/a3-isolated-evidence/policy.sb) 只允许这个进程树写隔离根（及 `/dev/null`），只开放数字回环本次端口 `41941`，其余网络拒绝。卸载子进程继承策略、隔离 store 和 `pnpm_config_offline=true` / `ignore_scripts=true` / `ignore_pnpmfile=true`。无第二个 GUI、无启停正式 Host。国内外业务站均未访问。首次尝试记录了实际启用；后续工装修正仅限 Loader baseUrl、settle、HTTP RPC envelope、撤回结果解码，不改归档或 Profile 已安装成员。保留 [首次](../artifacts/a3-isolated-runtime.log)、[装载锚点诊断](../artifacts/a3-isolated-runtime-resume3.log)、[首次真实 HTTP](../artifacts/a3-isolated-runtime-resume5.log)、[最终完整运行](../artifacts/a3-isolated-runtime-final.log)。

## 2. 身份、调用与撤回

- Browser 客户端是本地 HTTP 探针，但 cookie 由安装版 `BrowserAuth` 和隔离凭据服务实际签发：真正的 launch-token `/` 交换（303）走 Browser Peer，再走 `POST /api/<namespace>/<method>`。独立 `/connect` 交换得到实际 API Peer 凭据（302），不是 test fixture 伪造 Peer；不写 token/cookie 到证据。API Peer 即使拥有宿主 owner 类身份，也因非同一 Browser Peer 被 UI Testing 拒绝。匿名 401 发生在宿主传输层。
- Agent 使用 `AgentLoop.create`，检查 `ctx.agents.get(id)===agent`，通过 `tools.resolve` 与已安装 NativeToolExecutor `tools.execute` 执行 `ui_testing_fixture`。调用参数由测试程序生成，**不是模型自动生成**；没有伪造 Agent 对象或直接调用 Tool 定义。真实 Agent owns 的项目/任务用于跨所有权负试，未开始浏览器。Browser 的合法取消只覆盖尚未启动的自有任务。
- 停用通过管理器写入，独立 Runtime 没有 HMR；按实际已安装 Loader 行做受控 dispose，再以**旧认证身份**请求。服务/Tool 已撤回，旧 `overview` 得到 `gateway/definition-unavailable`，不回退到旧实现。再启用重新创建隔离 Runtime，活动 Host 和 Workflow 再现。 [活动 Host](../artifacts/a3-isolated-evidence/host-loaded.json) · [调用结果](../artifacts/a3-isolated-evidence/checks.json)。
- **Client：未挂实际 Renderer，未实测实际 Slot 注册/撤回或 UI。** 另运行现有 Client 工厂的 13 个注册、卸载、异步竞态和工作台状态契约，13/13 通过；它使用替身的 Slot/locale/React，不可替代 A3-2。当前 Host 测试并未注入假 Client 来宣称真实 Slot。

## 3. 状态变化与最终退出

[首次启用](../artifacts/a3-isolated-evidence/manager-initial-enable.json)、[停用](../artifacts/a3-isolated-evidence/manager-disable.json)、[再启用](../artifacts/a3-isolated-evidence/manager-re-enable.json) 与 [最终停用](../artifacts/a3-isolated-evidence/manager-final-disable.json) 都只变更隔离 Profile manifest 的 Bundle 选择；workspace / 两份 YAML / 锁 hash 不变。确认从未创建浏览器账本、无运行临时目录和包管理锁后，用原装 `removeBundle('dsh-ui-testing')` 离线卸载，pnpm exit 0，Profile manifest 和 lock 改变，实际安装目录与库存条目消失。 [卸载记录](../artifacts/a3-isolated-evidence/uninstall.json) · [pnpm 日志](../artifacts/a3-isolated-evidence/uninstall-pnpm.log)。运行结束未发现该根相关 Host/包管理进程。保留 A2-1 目录、候选副本、证据、隔离测试数据，没有销毁环境或动正式备份。

## 4. A3-2 最小下一步（仅计划）

1. **先单独确认 GUI 隔离与恢复方案，再启动 UI。** 首选独立 macOS 测试账户或明确隔离的测试系统；它应拥有独立 Electron `userData`、默认 Session/Cookie、Keychain、日志以及 `DSH_HOME`。用实际来源核对启动前后 userData、`requestSingleInstanceLock` 与 Profile 锁；仅改 `DSH_HOME` 或仅起不同端口不算。按既定不并行策略，若需先退出正式 GUI/恢复正式 GUI，这些动作需明确另批，不接管当前进程。
2. 由于 A3-1 授权完成卸载，A3-2 使用同摘要从私有原件重装、再启用需明确写入许可，不从正式目录复用数据，也不重写旧安装证据。网络仅允许该次隔离 Host 的回环，禁止自动更新与第三方安装脚本。若不能验证 userData、重启或 Keychain 隔离，停止，不开第二个 GUI。
3. 实际走侧栏、中央工作台、`main:ui-testing` 与 `sidebar.panellist:ui-testing`，捕获真实 Client 注册和撤回/截图，再验证工作流权限、未索引证据拒绝、三模式交互。若同时安排本地浏览器和已完成 evidence 用例，另明确批准仅内置合成 fixture，以及真实 Browser/Runner lease 清理；不把 A3-1 的只读＋任务意图验收当 GUI 或浏览器通过。完成后停用/卸载、关闭隔离 GUI、验证无进程与保留证据；正式 Profile 不写。
