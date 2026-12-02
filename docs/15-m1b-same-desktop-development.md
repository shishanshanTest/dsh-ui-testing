# M1-B：在当前 DeepSeek Harness Desktop 开发第三方插件

**推荐：沿用已经运行的 Desktop 和当前 `desktop` Profile，使用“先备份 → 安装但不启用 → 核对 → 单独启用 → 可撤回”的方式。** 这是最简单的插件开发路线，不是隔离沙箱。当前只批准设计和只读预检；没有创建备份、改配置、安装、启用、启动浏览器、重启或切换 Profile。M1-A 仍是 `APPROVED_WITH_CONDITIONS`。

源码继续位于 `/Users/shishanshan/Downloads/code/deepseekharness_globle/dsh-ui-testing/`。保持独立 Bundle，像 PoseWear 一样由 DSH 管理，不把源码放进 Profile 或 DSH 核心树。使用 Codex/Agent 改源码不等于允许变更 Profile。首轮验收用固定摘要的 tarball，不用源码直链或覆盖运行中的 JS；不改 PoseWear 和两棵 Harness 源码树。

## 1. 三种方式比较

| 方式 | 好处 | 风险与判断 |
|---|---|---|
| **当前 Desktop + 当前 Profile** | UI、Host 和其它插件都是真实环境；最少准备工作，不需要第二实例。 | 对 Profile 的修改和启用会影响该 Profile 的所有会话；即便禁用安装也会调用 pnpm、改变依赖状态并可能触发重新合成。靠小范围变更、可验证备份、空闲窗口和可撤回检查降低风险。**推荐**。 |
| **当前 Desktop + 独立临时 Profile** | 若产品支持该切换，可隔离 Profile 依赖和插件配置；同一 OS 账号的 Electron 数据/凭据不因此自动隔离。 | 安装版 [Desktop 活动项目:20364–20369](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L20364-L20369>)、[Host 启动:350–361](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js#L350-L361>) 指向启动时 `<DSH_HOME>/profiles/desktop`；同实例无重启切换任意 Profile 的受支持方式 **UNKNOWN**，可能要停 Host 或重启应用并影响会话。CLI/Web 另开 Host、切换工作区/Agent 不是替代。非默认；先说明损失并另获授权。 |
| **独立 macOS 用户 + 第二个 Desktop** | 用户、应用数据和 Profile 易分开；适合必须隔离日常会话的高风险集成。 | 仍有共享 OS/网络和应用更新风险；账户、签名副本、会话管理成本高。本轮排除，保留 [历史隔离证据](13-m1b-isolation-preflight.md) 备查；VM 也不作为默认路线。 |

## 2. 现有候选包的验收边界

| 条目 | 本轮核实 |
|---|---|
| 目标 | `desktop`、`/Users/shishanshan/.dsh/profiles/desktop`、Desktop `0.2.2-rc.5` nightly `3f85d888b1297107937d9bd5b853f7e733e179a4`；磁盘未见 `dsh-ui-testing` 的依赖、选择、包 manifest 或相关用户 patch。每次动作前仍要核实活动 Host 与 Bundle/插件库存，避免误用另一会话。 |
| 包与启动 | [候选 tarball](../artifacts/dsh-ui-testing-0.1.0-m1a.0.tgz) SHA-256 `736eba272fbecf7de5c34acea233b6f068ef26f1fbcb2bd5df915694d22653a0` 不变；[manifest](../packages/dsh-ui-testing/package.json#L7-L20) 只有 `@deepseek-ai/dsh-typert-protocol@0.2.2-rc.5` peer，无安装生命周期脚本。共享 peer 已存在于安装包；当前 Profile 安装时实际解析、是否联网及可能涉及的已有依赖脚本 **UNKNOWN**。 |
| 禁用安装 | 安装版 [管理工具:148–154](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/tools.ts#L148-L154>) 透传 `enabled:false`，[管理服务:1096–1110](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1096-L1110>) 不为首次安装未预选中的包写启用选择，但仍调用重新合成。当前可操作的管理入口能否无歧义透传该参数及已安装态结果未实跑；不使用默认点击安装再禁用。 |
| 正向只读 Remote | **当前包在当前默认 Home 上明确不适用。** [Host 门禁:12–24](../packages/dsh-ui-testing/src/host/service.js#L12-L24) 拒绝默认 `~/.dsh` 及别名，且要求与 `isolatedTestHome` 一致。当前 Profile 确认为默认 Home 下。因此启用现包可以验证导航、面板和预期 `FORBIDDEN`，不能通过成功的 `overview` 读取验收。配置同一路径也不能放行。 |

建议先选择范围：只验证第三方安装生命周期和 UI 时可用当前候选；若想一次完成正向 Remote 验收，**先另行批准发布一个明确支持当前 Profile 的只读候选**。新候选应以默认关闭、UI Testing 专属的显式 opt-in 替代隔离路径假设，继续要求真实 browser Peer、拒绝 API owner/缺失上下文/失效会话；只返回非敏感常量，不读取凭据、不引入任何写 Remote。完成权限回归、构建及新摘要后重走备份门禁。本方案不改现有代码，也不绕过旧门禁。

## 3. 实施计划（每一步需前置证明和适用授权）

### A. 备份与变更边界

1. 核对现有 Desktop 构建、Host PID/归属、Profile realpath、目标 tarball SHA-256、UI Testing 未声明/未启用/未挂载，以及 PoseWear 等原有 Bundle 的版本/选择和活跃状态。登记 M1-A 的历史模拟测试与当前实机检查分别记账。选没有关键任务的变更窗口；同一窗口禁止并发插件更新或编辑配置。
2. **经确认后先备份，再考虑安装。** 在 Profile 外创建本地私有备份目录（0700、文件 0600，不同步、不打包上传）。最小快照只含受影响配置原样字节：`package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`cordis.patch.yml`（记录缺失、权限、所有者、哈希，不展示原文）；如实际操作计划会写额外管理文件，先补清单。另留原有包版本及本地链接目标的只读清单，不复制/修改链接所指项目。绝不备份 Keychain、`.credentials.yaml`、`.env`、Cookie、账户、历史会话或整个 Home/`node_modules`。若备份范围有敏感内容风险无法核实，只能请用户在本机安全备份或停止；报告不输出内容。变更前再比一次基线哈希，若已有漂移重新取证，不能覆盖其它变更。
3. 确认恢复目标是原有依赖、启用列表、补丁及运行态，不承诺日志、缓存或包管理元数据字节都能一键复原。pnpm 可能留下下载缓存或写入 workspace；[管理服务:1038–1069](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1038-L1069>) 只在 `add` 明示 spec/registry 等参数，失败时甚至可能记录 pending builds。故 `enabled:false` 不意味着离线、无脚本或无写入。必须先确认实际调用的网络/依赖/lifecycle 策略不会运行未授权脚本；不能证明即停止，不发“试装一下”，不传 `approvedBuilds`，不临时覆盖正式 pnpm 配置以求通过。

### B. 安装但不启用

在用户**另行确认安装**后，只通过当前实例绑定且已确认能透传的 Plugin Manager。拟调用语义（不是执行结果）：`install_bundle(target=<已校验 tarball 绝对路径>, enabled=false)`，或同版管理服务 `installBundle(spec,{ enabled:false })`。不改 `package.json`、锁文件或 patch 手工伪造安装。记录返回 `application`、warnings、package version。核实 `installed=true`、`enabled=false`、配置无该启用项；活动插件清单没有 `ui-testing` Host fiber / Remote，并在现有 GUI 无新增入口。磁盘存在不等于运行态未加载：如缺活动清单或可用证据，标 **UNKNOWN**，不进入启用。对比原有 Bundle 未改变。

### C. 启用与验收

用户**单独批准启用**后，只执行 `set_bundle(target='dsh-ui-testing', enabled=true)`，或同版 `setBundleEnabled`。如只用现包，不写任何 `isolatedTestHome` 试图绕过；若用将来正向候选，单独确认所需的插件专属 opt-in，不覆盖或重排已有配置。安装版 [HMR与结果:1339–1396](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1339-L1396>) 明确 `applied`、`restart-required`、`failed` 等必须分别处理；保存状态不能代替已运行。遇待重启、覆盖、失败或 warning 涉及非目标插件，一律停下说明影响；不自动重启、另启动或切换 Profile。若需刷新现有 GUI，也先说明未保存 UI 状态影响，并与重启区别开。

获准后在**当前 Desktop**确认侧栏恰有一个 `UI Testing` 入口，点击进入中央面板，原对话、PoseWear 与原有导航正常；现包显示预期 `FORBIDDEN` 记录为拒绝分支，不能算成功 Remote；获批新候选才检查 `overview` 返回 `blocked:true` 以及未授权拒绝。只收集脱敏的版本/状态、必要截图，禁打印认证 URL、Cookie、Token、密码。旧 [M1-A 契约日志](../artifacts/m1a-verification.log) 不代替真实 GUI。

### D. 禁用、卸载与恢复

1. 经批准先 `set_bundle(...,enabled=false)`：检查活动 Host fiber、Remote、侧栏和页面撤除（偏好残留与活动注册分别记录），原插件仍正常。确认无残留后再经批准执行 `remove_bundle(target='dsh-ui-testing')`。源码 [移除机制:1147–1179](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1147-L1179>) 在 `stop-profile` 或 `bundle-in-use` 时拒绝；不得删除包目录、活锁或强停 Host 来绕过。
2. 安装取消/失败时先等待管理器结果；[取消接口:1125–1140](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1125-L1140>) 有 `too-late` 分支。不假定失败无写入，检查依赖、启用清单、patch、workspace 和运行态。正常卸载后与基线比对四文件及原有包清单；只保留经解释的非业务缓存/日志差异。清除本插件专属 opt-in 如有，也需确认。
3. 若正常撤销后仍有配置差异，先保留当前快照并做三方差异（原快照、该操作产生的差异、现在的文件）；只计划恢复本次引入的项，保护随后发生的用户变更。不把旧 manifest/lockfile 批量覆盖回正在运行的 Profile，不执行全量恢复或 `disableAllPlugins`。如必须停 Host 才安全恢复，先报告影响、拟改文件与恢复验证并等授权；复验依赖树、插件库存与用户 GUI，不以文件哈希单独证明已恢复。

## 4. 浏览器阶段独立设门禁

以后用同一个 Desktop 承载插件，**浏览器仍由插件的 Browser Manager 创建、监督和回收**。本机固定版本 Playwright/Chromium；启动受控的新浏览器进程，新的临时数据目录和 Browser Context，不 attach 个人 Chrome、默认 Profile 或 DSH Inspector，不读取/复用登录态。自动化只在受监督进程，不在 Host 执行任意生成脚本。首个运行仅本地 fixture，先具备持久独占租约、所有权验证和重启对账；异常、取消、关闭未确认时保留租约并拒绝新分配。[原 M1-B/C 技术门禁](06-plan.md#L26-L38) 仍适用；本轮未开始开发或运行，浏览器依赖与真实执行另行授权。

**当前暂停点：等待确认下一项行动。建议先核对备份范围与变更窗口；确认备份不等于批准安装，确认安装不等于批准启用、E2E、重启或浏览器。**
