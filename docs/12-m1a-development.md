# M1-A 开发记录与阶段门禁

**结论：M1-A: APPROVED_WITH_CONDITIONS（允许评审构建候选；不授权安装、E2E 或 M1-B）。** 目标是 Desktop 0.2.2-rc.5、Cordis 4.1.0、已安装 nightly `3f85d888b1297107937d9bd5b853f7e733e179a4`。既有设计/M0 不改；没有 Git 仓库或 commit。

## 文件与接口

| 部件 | 实际文件与行为 |
|---|---|
| 独立 Bundle | [workspace](../pnpm-workspace.yaml)、[manifest](../packages/dsh-ui-testing/package.json)、[bundle patch](../packages/dsh-ui-testing/cordis.patch.yml)、[README](../packages/dsh-ui-testing/README.md)、[icon](../packages/dsh-ui-testing/icon.svg)、[中文](../packages/dsh-ui-testing/locale/zh.json) / [英文](../packages/dsh-ui-testing/locale/en.json)。单条 `ui-testing` bundle 行；默认没配置测试授权根。 |
| Host | [Cordis 入口](../packages/dsh-ui-testing/src/host/index.js) 注入 `profileContext` / `connection`；[Service](../packages/dsh-ui-testing/src/host/service.js) 继承同版 `TypertRemoteService`，仅提供 `overview(query, signal?)`；卸载关闭服务授权，无后台任务、文件写入或监听 socket。 |
| Typert | [Host `./typert`](../packages/dsh-ui-testing/src/host/typert.js)、[Client `./remote` 与共享 codec](../packages/dsh-ui-testing/src/shared/remote.js)。仅 `uiTesting/overview`，`query={schemaVersion:1}`；返回 `{ok:true,value:{schemaVersion:1,blocked:true}}` 或域内 `FORBIDDEN/INVALID_INPUT`，外层传输另有 DSH envelope。严格 descriptor 支持取消；没有 `startFixture`、`cancel` 或 Agent Tool。 |
| Client | [工作台与注册](../packages/dsh-ui-testing/src/client/plugin.js)、[构建](../packages/dsh-ui-testing/scripts/build.mjs)、[lazy factory](../packages/dsh-ui-testing/lib/client.js)。`remote.$mount` 后才等待 `remote.uiTesting`；`main.key` 与 `sidebar.panellist.id` 均为 `ui-testing`。工作台发一次只读查询，区分授权/传输失败；卸载撤销槽、词典、Remote 和组件调用。 |
| 测试 | [Host / 实物 Gateway 进程内契约](../packages/dsh-ui-testing/tests/host.contract.test.mjs)、[Client 模拟契约](../packages/dsh-ui-testing/tests/client.contract.test.mjs)、[Bundle 契约](../packages/dsh-ui-testing/tests/package.contract.test.mjs)。 |

授权使用 Gateway 注入的**准确浏览器 Peer 对象**，不仅是 `kind:owner`；进程内测试证实非浏览器 API owner、缺少 invocation、错误测试根、标准 home 别名、已销毁的 Peer 均不能读；旧 Client 方法在命名空间撤回后失效。依据安装源码 [Connection:87–137](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-connection/src/rpc-host.ts#L87-L137>) 与 [Gateway:827–859](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-api-gateway/src/index.ts#L827-L859>)。同 Host 的认证浏览器请求共享该 Peer，**不等于逐窗口、逐 Session 或真实账户识别**。`isolatedTestHome` 是受信 Host 开关，标准 Home 的真实路径有拒绝保护，但该检查本身无法判定任意自定义 `DSH_HOME` 是否属于正式环境。不得以此取代 [隔离方案](11-m1a-isolation.md)。

## 构建与验证证据

- `node packages/dsh-ui-testing/scripts/build.mjs`：成功，使用本机 Node `24.15.0` 的内建模块；Host 是原生 ESM，无 TypeScript 编译。未安装构建工具或执行第三方生命周期脚本。
- `node --test packages/dsh-ui-testing/tests/client.contract.test.mjs packages/dsh-ui-testing/tests/package.contract.test.mjs`：**7/7**。运行实际浏览器 factory，模拟 React hooks、Slots 与 Remote；覆盖唯一配对、启动失败、部分注册回滚、卸载竞态、状态显示、取消与迟到结果。不是 GUI 实测。
- `DSH_M1A_INSTALL="$DSH_INSTALL_DIR" ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test packages/dsh-ui-testing/tests/host.contract.test.mjs`：**7/7**。实测安装包的 Cordis、Typert Loader/Registry、Host/Client Gateway 与 HostConnectionService；实际 descriptor 注册、调用和撤除；使用模拟 Loader entry、显式 peer import 解析 hook、合成 Peer 与进程内 fake carrier。未打开网络端口、未经过 HTTP/browser admission、未跑安装态 Profile Resolver。
- 离线 `npm pack ./packages/dsh-ui-testing --ignore-scripts --offline --pack-destination ./artifacts --json`：成功，[候选 tarball](../artifacts/dsh-ui-testing-0.1.0-m1a.0.tgz) 有 11 个文件、与当前文件逐字节相同；SHA-256 `736eba272fbecf7de5c34acea233b6f068ef26f1fbcb2bd5df915694d22653a0`。不是安装成功证据。见 [完整构建测试日志](../artifacts/m1a-verification.log) 和 [闭包核验](../artifacts/m1a-closure.log)。无 Desktop 截图、Chromium Trace 或 E2E 日志。

## 执行调整与未验证

- Ruling：采用无需安装的原生 ESM 与手写、同版严格 Typert descriptor，不引入 Typert 生成器或额外编译器。本机 Loader 真的验证/注册了这份描述符；不冒称官方生成器已跑通。代价是升级时必须复验两端 descriptor，且安装态装载仍 UNKNOWN。根 workspace 仅声明包位置，暂不添加未使用的 TS project。
- Ruling：本目录不是 Git 仓库，用户指定当前独立路径，不初始化、创建 worktree 或 commit。独立审查以文件和实测为依据。审查指出标准 home 符号链接与 Cordis 中途 unload；已加回归与保护。仍须实证真实 Desktop 的 Browser Peer admission、Client Slot 渲染、真实 Profile Resolver、安装/启用/停用/移除和实际重启。不要用同一用户名下换 `DSH_HOME` 代替隔离。
- 执行门禁：无授权的 Desktop E2E 是当前运行验收阻断，不阻断本阶段源码及构建候选。未来安装先确认 `enabled:false` 的实际通道，不能依赖默认安装，因为同版 Plugin Manager 默认可自动启用；调用工具能否传该选项仍 UNKNOWN。包自身无 `prepare`/`install`/`postinstall`；唯一 Host peer 是 `@deepseek-ai/dsh-typert-protocol@0.2.2-rc.5`。若独立测试安装计划要求下载/运行任何依赖脚本，先列版本、来源、脚本与风险并另外授权。

## 下一阶段（只规划）

先选择并批准独立 VM 或测试用户，完成 [隔离预检](11-m1a-isolation.md) 后另行授权实际应用启动、未启用安装、启用与真实 UI/Remote 核验。M1-B 须再获独立开发批准：对 `acquire/release/status` 写假 adapter 测试，验证排他、取消与退出不确认不放锁；实现固定 fixture 契约与受监督 Chromium 启动准备，但不真跑浏览器。只有 M1-C 持久账本、恢复门禁、固定依赖/browser 来源与授权齐全，才可执行真实 fixture；本轮不自动进入。
