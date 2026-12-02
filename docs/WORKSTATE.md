# UI Testing V1 — WORKSTATE

## 当前交付（V1.4）

正式 DeepSeek Harness Desktop 已安装并启用 `dsh-ui-testing@0.3.0-v1.4`。原装 Manager 在离线、禁生命周期脚本和禁 pnpmfile 的限制下更新精确候选。通过正式插件管理页切换 UI Testing 开关后，实际 Renderer 加载新版。应用未重启。514 个文件与归档逐字节一致。打包差异仅为 Client、两份语言文本和版本号。[候选归档](../artifacts/dsh-ui-testing-0.3.0-v1.4.tgz) · [安装收据和截图尺寸](../artifacts/v1.4-desktop/installation.json)

首页分成项目栏、开始入口和最近任务。新建任务抽屉固定操作，按用途裁剪参数。结果页统一导航。Explorer 支持截图、关系、控件、证据及窄窗详情。需求、用例、自动化、视觉和报告使用 Host 结果。[改动、正式验收矩阵及截图](03-ux.md#v14-正式工作台)

正式 Desktop 完成仅探索和仅需求。仅探索账本有 5 个状态和 20 件证据，报告从 Renderer 下载并与账本摘要匹配。仅需求 2 条规则均未验证，正式插件调用宿主模型生成 4 条候选。正式界面还验证了待启动取消、自动化阴性、视觉基线显式确认及窄窗证据。合成任务和合成基线保留在原有合成验收项目中。[账本读回](../artifacts/v1.4-desktop/ledger-readback.json) · [报告](../artifacts/v1.4-desktop/library-exploration-report.md)

114 项针对性检查通过。精确归档的隔离 Host/Chromium 检查覆盖获准 HTML、回环 HTTP、运行中取消、模型不可用及故意像素差异。正式 Renderer 未验收运行中取消、部分探索、工作流失败、模型不可用及单栏断点。外部业务目标未测。[回归日志](../artifacts/v1.4-desktop/regression.log) · [隔离实测](../artifacts/b5-host-TiCeHi/summary.json)

目标及授权：用户持续授权交付 Explorer、真实 DSH AI、仅需求、受控 URL/HTML、Automation、Visual；最终精确候选安装启用并实际 Renderer 验收。正式安装只能经原装 Manager、受控包管理／无未经许可脚本、写锁和非并发；不改 Harness/PoseWear、不触碰用户未保存工作。仅合成目标实测，真实业务未提供；不接受写入动作泛授权。无凭据记录。

| 既有规格 | V1 门禁与现有证据 |
|---|---|
| DSC-001/002、EXP-003/006/008/009 | [解包 Chromium](../artifacts/b5-host-VbUCDc/summary.json)：四模式共用 Explorer；[V1 目标实测](../artifacts/b5-host-T23L1f/summary.json)：静态 HTML、回环 HTTP、已登记浏览器取消和 Host 停用回收；正式 Desktop UI 未验。 |
| REQ-001–003、DSC-003、HYB-001/002、XMD-001 | [B5](45-three-mode-workflow.md) 三模式确定性设计；[现有 DSH Agent 真模型三模式](../artifacts/v1.1-real-agent-design-validation.jsonl)已通过精确 V1.1 校验。仅需求 0 验证且无浏览器；来源与人工确认状态分开。正式插件内 Host stream 待安装后实测，不预设新增密钥。 |
| AUT-001–009 / VIS-001–007 | [V1 候选](56-v1-release-candidate.md)：固定有界动作/断言，基线显式确认；M5 检查点不在当前取消恢复约定。 |
| PRJ-001–005 / 宿主 | [A3-1](55-a3-isolated-runtime-verification.md) 隔离 HTTP Peer/Native Tool；[V1](../artifacts/b5-host-T23L1f/summary.json) 隔离已验完成态非索引访问及活动 Runner 停用回收；均无正式 Renderer。 |

当前 [V1.1 候选](../artifacts/dsh-ui-testing-0.3.0-v1.1.tgz) SHA-256 `d2e0e3635b867d83a591a7dfbf2e595d6d3bfdcabe026ebd022ea2b900d1de4b`；514 文件与工作区发行内容逐字节一致。[本轮说明](57-v1-formal-install-gates.md)。原 [V1.0](56-v1-release-candidate.md) 与 A2 安装证据保留。正式 Profile 已通过原装 Manager 安装并实时启用 V1.1，最终 Renderer 与模型验收在做。

**最新：正式 V1.2 已安装并保持启用。** [V1.2 归档](../artifacts/dsh-ui-testing-0.3.0-v1.2.tgz) SHA-256 `eb9d9885a0952253bc979df84bd3c93d4da60a08bbe5d2f47c1b0392dffb8300`，514 文件逐字节匹配、实时 Manager `applied`。[最新正式记录](59-v1-formal-install-and-renderer.md)保留两版安装、缓存、Profile 和真实工作台项目证据。UI Testing 专用模型地址已写入其自身配置，没有改变其他配置。实际窗口近期前置及 AX 状态不稳定，正式任务运行和插件模型收据尚无，不标记 V1 完成。

**第 8 轮：**继续以原生 AXScrollToVisible 和准确命中区域验证当前 Desktop，仍会间歇失去标准 AX 窗口；未向不可见目标发送点击。[正式只读验收检查](../packages/dsh-ui-testing/scripts/v1.2-formal-model-validation.mjs)已备好并在实际账本上验证失败闭合：仅存在真实 UI 创建的合成项目，尚无已提交任务或模型收据。[本轮收据](../artifacts/v1.2-formal-install-evidence/renderer-run-round8.json)。保持 V1.2 启用；未读取凭据或绕开 Browser Peer。

**第 9 轮：**原生指针确认过正式 `创建运行` 按钮可命中并发送点击，但随后窗口从 AX 列表消失，持久化账本仍无调用对应任务；把它记为未提交而非成功或已证实的 Host 拒绝。[只读收据](../artifacts/v1.2-formal-install-evidence/renderer-run-round9.json)。未改变任何 Profile、插件启用状态或凭据。

**第 10 轮：**用精确 [V1.2 归档](../artifacts/dsh-ui-testing-0.3.0-v1.2.tgz)复验安装版 Host + 真 Chromium。[实测](../artifacts/b5-host-marKds/summary.json)通过仅需求无浏览器且 0 已验证、受控 HTML 和回环 HTTP、Automation 两次正例/故意差异/活动取消、Visual 0 像素稳定与 38,303 像素变化、活动 Host 停用回收。该隔离链未调用真实模型。正式还是 V1.2 已启用；第 8–10 轮不能稳定定位可交互的正式 Renderer，未得到任务、插件模型收据或截图；继续需用户将当前窗口前置并保持可见，无需重启或提供密钥。

## 当前工作台改造（V1.3）

[精确 V1.3 归档](../artifacts/dsh-ui-testing-0.3.0-v1.3.tgz) `83600041487382f2d5a03a2d0b8f591ca74d10238dbcb566a5f62a1cfe0da518`，已由原装管理器受控更新，实时调用返回 `applied`，保持启用。514 个文件逐字节匹配，只改变打包的 Client、两份语言文本和版本号；原 Host/Remote、数据、模型连接和 DSH 外壳未改。[正式安装收据](../artifacts/v1.3-formal-verification.json)。

[已更新 UX 说明](03-ux.md)并保留真实改造前截图和真实改造后首页截图。实际打开了新建任务抽屉；通过已确认的辅助功能标签和指针命中尝试提交，但正式账本无新增任务，未证明任务进入运行。仍需补齐正式任务启动/取消、结果/证据/报告、Explorer 和需求页、窄窗口截图及插件内真模型。针对性回归 71 项、[精确归档隔离 Chromium 实测](../artifacts/b5-host-MY73dh/summary.json)通过；隔离证据不得冒充当前桌面的结果。外部业务站未验证。

## 当前续作结论（在此前记录之上）

- 正式锁引用的缓存只读预检已完成，不再等待该许可：[正式 CAS 审计](../artifacts/v1.1-formal-store-audit-r2.json) 117 个包及 5,614 个去重基础 blob 一致，另 12 项是非 macOS arm64 可选项，必需旧件缺失为 0，前后无观察到并发变更。候选自身 SRI 行为 0，且无路径标记；禁止缓存修改条件下官方冷包安装必失败，未执行正式写入。
- 已复用现有 DSH Agent `magpie-anthropic` / `ai-lingxi/gpt-6.2-sol` 真实运行三种合成输入并用精确 V1.1 校验。[模型结果](../artifacts/v1.1-real-agent-design-validation.jsonl) · [路由和 usage](../artifacts/v1.1-real-agent-model-evidence/route-and-usage.json)。不需要先新建 Anthropic 或 OpenAI 凭据；Agent 路径不替代插件内无工具 Host stream。真实 Desktop/插件直接调用仍待安装，未做外部业务站。
- [续验详录](58-v1-formal-cache-and-live-model.md)：剩余的最小变更为仅对该精确候选的必要 CAS 导入例外和无其他写入窗口；绝不清理、修复、改绑或复制凭据。
- 自动续作第 5 轮：[隔离 CAS 差量](../artifacts/v1.1-isolated-candidate-store-delta.json)证明原装管理器冷导入精确 V1.1 只增加该候选 506 个去重内容块、1 行索引和 1 个路径完整性标记（私有合成 store 基准）；旧内容未改，原安装版本错配回退没有删除已入缓存条目，暖重试无新差量。未收到正式冷导入例外；未写正式缓存和 Profile。
- 自动续作第 6 轮：从精确归档单独重算 506 个内容地址，与隔离差量完全一致；[正式只读差量](../artifacts/v1.1-formal-candidate-blob-audit.json)证明 31 个复用块内容正确、475 个缺失、0 个损坏，索引行仍为 0。正式 store 与 Profile 未写；只读检查已足够，等待候选专用写入例外及独占维护窗口。
- 自动续作第 7 轮：精确归档 SHA 再核对一致，正式仍无已安装目标、包管理锁或运行标记（采样不是独占）。第 5–7 轮未收到放行候选冷导入的直接确认。保持未安装；停止重复只读扫描，不重复运行已经通过的模型和隔离测试。

- 用户已放行候选专用 CAS 冷导入。原装受控 install 在正式 Desktop 上成功，无联网、安装脚本或 pnpmfile；此前失败的候选缓存按授权保留。实时原装 `set_bundle` 返回 `applied`，实际侧栏出现 UI Testing；[正式验收收据](../artifacts/v1.1-formal-install-evidence/live-verification.json) 514 个文件逐字节匹配，当前保持启用，无管理锁。现有 Host 默认是 `deepseek-account/deepseek-flash`，需为 UI Testing 单独配置 `magpie-anthropic/ai-lingxi/gpt-6.2-sol`；不切换用户全局默认。

## V1 实施与历史证据

- 本地新增：受限模型调用和显式 `aiDesign` 开关；仅需求不建浏览器账本；静态配置目标（HTML 和数字回环 HTTP）；固定两例 Automation（先审阅后开始）；Visual 按已完成且同项目的截图建立、独立确认及复查基线。Client 显示未观察与 AI 待确认，不把暂停恢复声称为检查点。工作源码候选版本 `0.3.0-v1.1`。
- 安装版 Electron/Cordis/Typert、隔离 Host + 真 Chromium 已跑 Explorer-only、Discovery、Requirement、Hybrid 和已登记浏览器取消（非 AI）：[B5 回归](../artifacts/b5-host-OyO1uw/summary.json)。
- 同一真实环境 [V1 源码隔离实测](../artifacts/b5-host-hDNHcF/summary.json)：仅需求 0 验证、无浏览器；HTML 两页且未批准路径未执行；Automation 两次通过、一次故意断言差异、一次已登记浏览器取消并释放；回环 HTTP 只 GET 允许的 `/`，Visual 稳定 0 像素变化，故意局部改色 38,303 像素变化，旧基线保留且显式确认 v2。首次实测定位到原生折叠子内容不应被 `getClientRects` 当成可见，[原始 DOM](../artifacts/b5-host-jUmEVA/data/explorer-HkFDB9/page-0001-dom.txt)保留，修正后重跑通过。
- 正式安装：原装 Manager 支持约束环境 disabled install，运行中 Manager 可通过 native lock 做 enable/HMR，无需重启。**尚未执行**：正式 pnpm 已有 hoisted v5 树、版本 11.28.5、记录 v11 CAS store 在真实用户主目录。新的隔离 store 无法接管现有树，会触发 unexpected-store，强制重建可能牵连其他插件；不强制、不修改 metadata、不依赖未审查缓存。不点击 Plugins 全局 Refresh，它还会查询 registry。待现有 store 的安全范围与匹配 artifact 覆盖确认、其他写入停住，才可正式安装。
- 真模型：原装 Desktop 默认模型的 Host 接口有效已核对，修正迭代事件使用 `.text`。插件未挂正式 Host；该 Host-only 方法没有外部调用口。隔离需通过 launch env 单独投放一个测试 key，不读取/复制正式凭据，不从 Inspector 获取凭据；单测／合成 SSE 不能标为真实模型。复现开关 `V1_PROVIDER_SMOKE=1`，需 `DSH_UI_TEST_V1_PROVIDER`、`DSH_UI_TEST_V1_MODEL`、`DSH_UI_TEST_V1_API_KEY`，一次尝试三模式各一个合成任务。真实 Desktop Renderer 同样未验，不能用隔离 Typert 或组件合同替代。

- [V1 精确归档 warm-lock 隔离验收](../artifacts/v1-warm-install-evidence/summary.json)已过：既有 lock、本地 tarball、本地 `link:`、原装 Manager native lock；精确包安装、保持未选，514 个文件逐字节匹配；故意版不匹配触发真实 frozen-lock 恢复。是合成 warm 基线，未读取或复现正式 store 及依赖。
- [V1.0 验收](56-v1-release-candidate.md) 保留。V1.1 本轮经独立 UX 审查，增加模型数据出境的运行前提示、保存的目标与无浏览器标识、可恢复依赖说明、捕获顺序与真实报告目标。重新生成 Client，239 Node + 9 Electron + 2 合成模型合同均通过；[V1.1 解包 Chromium](../artifacts/b5-host-W4qz1h/summary.json)与[四模式](../artifacts/b5-host-khs77g/summary.json)重验通过。
- [安装态隔离 HMR 与官方配置编辑实测](../artifacts/v1.1-installed-lifecycle.log)：V1.1 启用和停用均 `applied`，匿名/已认证非 Browser Peer 拒绝，通过真实 HTTP 验证仅需求、非索引证据拒绝和工作流撤回，未调用 pnpm；隔离 Profile 五文件字节恢复。[精确 V1.1 warm-lock 安装](../artifacts/v1.1-warm-install-evidence/summary.json)及既有锁错误回退通过。正式五项摘要仍同 A1，目标不存在；正式 Renderer 未验。
- [正式最小预检范围](57-v1-formal-install-gates.md)：`store status` 与 dry-run/lockfile-only 不能证明只读覆盖；必须在获准范围内只读正式锁所引用的 CAS 索引及包内容、OS 禁止写入，并在隔离副本重建。正式 CAS 未触碰；独立 provider 测试输入仍未配置。
- 自动续作第 2 轮：[精确 V1.1 安装态活动回收](../artifacts/v1.1-installed-active-hmr-repeat.log)两次通过。原装 Manager 直接停用已登记的活动 Chromium，收回 Runner、浏览器和三个子进程、释放账本、取消且不发布结果；再次启用能读回状态，隔离五文件恢复、pnpm 未调用。只测隔离 Host；正式仍与 A1 摘要一致，未安装；待正式锁定 CAS 最小只读授权/非并发窗口，以及独立模型输入。
- 自动续作第 3 轮：[精确归档三种模型工作流合成响应复跑](../artifacts/b5-host-jfk7Rm/summary.json)通过，使用原装 DSH API、Typert、Host 和适配器；仅需求无浏览器，Discovery/Hybrid 用真 Chromium；HTTP 模型响应明确为合成，三次均未向外部提供方发送请求。[复跑工装](../packages/dsh-ui-testing/scripts/v1-synthetic-provider-workflow.sh)与[日志](../artifacts/v1.1-synthetic-provider-workflow.log)保留。三个独立模型输入仍未配置，未收到正式 CAS 只读核验及无并发窗口确认。候选 SHA 不变、正式仍未安装。
- 自动续作第 4 轮：已提供并通过 `bash -n` 校验的[本地隐藏输入启动步骤](57-v1-formal-install-gates.md#用户侧启动真实模型验收)，验证工装脚本语法，未执行真实请求。正式 CAS 只读范围及无并发窗口尚未得到确认；三个独立模型输入仍未投放。两项具体前置连续至少 3 个自动轮次未变化，停止重复运行已通过的隔离测试；正式 Profile/CAS 不写入。
