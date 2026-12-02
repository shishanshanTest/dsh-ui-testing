# 当前实现审计｜UI Testing V1.0

**裁决：M1-A 是只读构建候选，B1 是经过非浏览器验证的底层，Explorer 是 fixture-only 原型；真实 Chromium、已安装的 Desktop 工作台及三模式产品均未通过验收。** 本轮复跑现有测试，不更改应用代码、配置、依赖、旧包或测试；没有下载、启动或连接浏览器，没有安装或启用。当前工作区无 Git 元数据，证据锚定源码路径、tarball 摘要、测试文件和本轮日志，不虚构提交。

## 范围与测试来源

盘点 `packages/dsh-ui-testing/` 的 manifest、Cordis patch、README、locale/icon、构建脚本、生成 Client、Host/Client/shared、Browser/Explorer 全部源文件，以及 10 个 `*.test.mjs` 与 4 个 fixture。交叉读取正式设计、[M1-A 记录](12-m1a-development.md)、[B1 记录](19-browser-lease-durability.md)、[原验证日志](../artifacts/browser-lease-durability-verification.log)、[浏览器核查](20-chromium-compatibility.md)及[B3 专案](21-local-browser-e2e-plan.md)。B1、Explorer 子系统独立只读交叉审查，关键差异复核到代码。测试名中的 “actual Playwright ARIA” 不是浏览器证据。

| 当前重跑 | 数量 | 真实边界 |
|---|---:|---|
| [Bundle](../packages/dsh-ui-testing/tests/package.contract.test.mjs)、[Client](../packages/dsh-ui-testing/tests/client.contract.test.mjs)、[Host](../packages/dsh-ui-testing/tests/host.contract.test.mjs) | 1+6+7=14 | 文件/manifest 实读；Client 模拟 hooks/slots；Host 使用真实 Cordis、Typert 与 Gateway，Peer、Loader row、unary carrier 有替身。Desktop 已安装态 0。 |
| [BrowserManager](../packages/dsh-ui-testing/tests/browser-manager.test.mjs)、[DurableManager](../packages/dsh-ui-testing/tests/durable-manager.test.mjs) | 10+10=20 | 管理器状态和错误真实执行；浏览器资源、进程证明为替身；后者真实 SQLite。 |
| [SQLite](../packages/dsh-ui-testing/tests/lease-store.test.mjs)、[macOS 进程](../packages/dsh-ui-testing/tests/process-supervisor.test.mjs)、[IPC](../packages/dsh-ui-testing/tests/owned-runner.test.mjs) | 14+6+6=26 | 两个真实 Node 进程竞争 SQLite，真 libproc 探测、合成进程 reparent/zombie/orphan，Node IPC 子进程退出；不是 Chromium 或真实 DSH Host 故障。 |
| [Adapter](../packages/dsh-ui-testing/tests/playwright-adapter.test.mjs)、[Explorer/证据](../packages/dsh-ui-testing/tests/explorer.test.mjs)、[fixture 集成](../packages/dsh-ui-testing/tests/explorer-fixture.test.mjs) | 10+17+1=28 | Adapter mock Playwright；引擎观察替身，fixture 实读本地 HTML，部分证据实写临时盘。没有实际 DOM/AX/截图。 |

**本轮 81 + 7 = 88 通过、0 失败、0 跳过；真实 Chromium 0、实际插件安装/E2E 0。** 见 [本轮非浏览器复跑日志](../artifacts/implementation-audit-verification.log)。默认 `test:unit` 不等于全量，见 [manifest:18–20](../packages/dsh-ui-testing/package.json#L18-L20)。

## 实物模块与不一致

| 模块 / 判定 | 实物与剩余缺口 |
|---|---|
| M1-A：已实现只读 Bundle/Host/Client；装载未验收 | [Bundle patch](../packages/dsh-ui-testing/cordis.patch.yml) 只插入一个 row；[Host:27–45](../packages/dsh-ui-testing/src/host/service.js#L27-L45) 检查受信 Peer，隔离根检查 [12–24](../packages/dsh-ui-testing/src/host/service.js#L12-L24) 拒绝默认 Home；只返回 `blocked:true`；[共享 descriptor](../packages/dsh-ui-testing/src/shared/remote.js#L20-L36) 和 [Host Typert](../packages/dsh-ui-testing/src/host/typert.js) 无写方法。[Client:23–70](../packages/dsh-ui-testing/src/client/plugin.js#L23-L70) 装配现有侧栏/main/locale，仅状态页。无 Run API、模式选择器、业务读取或探索触发。不能通过删除默认门禁获得验收。 |
| 发布与依赖：旧包封存 | [manifest:7–20](../packages/dsh-ui-testing/package.json#L7-L20) 不将 Explorer/Browser 放入 `files` 或 exports，也无 Playwright 依赖；[构建器:15–16](../packages/dsh-ui-testing/scripts/build.mjs#L15-L16) 只序列化首个 Remote；[生成 Client](../packages/dsh-ui-testing/lib/client.js#L94-L99) 是源码产物不是另一套实现。当前 [旧 tarball](../artifacts/dsh-ui-testing-0.1.0-m1a.0.tgz) 只读复核 11 文件及 SHA-256 `736eba272fbecf7de5c34acea233b6f068ef26f1fbcb2bd5df915694d22653a0`；仅代表 M1-A。用户级 Playwright `1.59.1` 不是项目发布依赖（[B2](20-chromium-compatibility.md)）。新包需新版本、文件闭包、依赖与安装态门禁。 |
| B1：本地账本和关闭基础；不完整整树收尾 | [Manager:42–59](../packages/dsh-ui-testing/src/browser/manager.js#L42-L59) 先 reserve，再调用适配器；[Manager:124–166](../packages/dsh-ui-testing/src/browser/manager.js#L124-L166) 幂等/超时闭锁。[SQLite:88–151](../packages/dsh-ui-testing/src/browser/lease-store.js#L88-L151) 私有根与版本校验，[竞争测试:222–255](../packages/dsh-ui-testing/tests/lease-store.test.mjs#L222-L255) 实证同一 DB 排他；不同数据根互不排他。 [durable:76–105](../packages/dsh-ui-testing/src/browser/durable-manager.js#L76-L105) 校验身份再开放，[探针:145–156](../packages/dsh-ui-testing/src/browser/process-supervisor.js#L145-L156) 仅采样，不是整棵树证明；[runner fixture:4–12](../packages/dsh-ui-testing/tests/fixtures/lease-runner.mjs#L4-L12) 浏览器 PID 是合成值。 |
| Explorer：显式列表，不是自动发现 | [引擎:59–99](../packages/dsh-ui-testing/src/explorer/engine.js#L59-L99) 同源精确 URL 集合、一次/页、有界 BFS 和导航边；不能从入口探索未知可授权路由，没有菜单分析、交互、网络关系、暂停/恢复和覆盖。[hash:35–50](../packages/dsh-ui-testing/src/explorer/engine.js#L35-L50) 是 title/DOM/AX/控件/链接的提纲 hash，不是可版本化业务状态，不处理同 URL 多状态或动态值。保留此骨架给全部模式；不要另写三套引擎。 |
| Adapter：实现调用接口，没有实际 Chromium 证据 | [适配器:14–31](../packages/dsh-ui-testing/src/browser/playwright-adapter.js#L14-L31) 仅特定数字回环 fixture map；[145–174](../packages/dsh-ui-testing/src/browser/playwright-adapter.js#L145-L174) 精确顶层 GET 虚拟响应、CSP/禁 JS 和外联防御；[196–227](../packages/dsh-ui-testing/src/browser/playwright-adapter.js#L196-L227) 仅 `observe/close`、限长 DOM 提纲/ARIA/控件和视口 PNG，固定页面侧整理会更改部分字段，仅限合成证据。未证明真实限制，无 click 操作；[原 fixture](../packages/dsh-ui-testing/tests/fixtures/explorer/index.html#L5-L12) 只有静态按钮。 |
| 证据：文件落盘可验；产品数据模型不完整 | [Evidence:47–120](../packages/dsh-ui-testing/src/explorer/evidence.js#L47-L120) 固定命名、`wx`、0600、限额、SHA、CRC；存页面、hash 引用和边，未持久化 states/来源/环境/截断/授权读取或断电恢复，不检查传入根权限/属主，假设可信祖先。[Engine:105–118](../packages/dsh-ui-testing/src/explorer/engine.js#L105-L118) 可在最终写入后因取消抛错；目标需要明确结果提交点/三轴状态（[契约](04-data-api.md)）。 |
| 三种模式 / Automation / Visual：未实现 | [Host 入口](../packages/dsh-ui-testing/src/host/index.js) 不引用 browser/explorer 或任何模式组件。源码盘点无 Source Intake、Requirement Model、正式 System Model、Mapper、Coverage、Difference、Test Designer、统一 Workflow、Test Runner、视觉对比；PNG 附件不是 Visual。此前正式 PRD 只有功能区和无 PRD 场景，缺三模式的输入资格、版本裁决、共用流水线和验收；本轮已通过[统一设计](26-dual-mode-test-design.md)同步，未添运行代码。 |

## 方向偏移、修订与未决项

- [原设计] [PRD 交付稿](../reference-input/docs/01-产品需求规格说明书.md) 已允许无 PRD 的探索；旧正式文档把 Explorer/Automation/Visual 作为功能面，未给出三模式的组合口径。[用户决策] 本轮明确三正式模式并共用组件；已在 [总体](00-overview.md)、[PRD](01-prd.md)、[架构](02-architecture.md)、[UI/UX](03-ux.md)、[契约](04-data-api.md)、[测试](05-test.md)、[计划](06-plan.md) 与 [ADR](08-adr-risks.md) 同步，没有覆写交付包材料或删 M1 协议参考。
- [实现] 当前只付出 fixture 限定观察，尚未驱动需求映射或自动系统发现；定位为共同引擎的底层试验，不把观察作为目标需求或将产品收窄为爬虫。此前关于独立 Desktop 或完整 M1 已启用的说明不再作为执行指令。
- [待确认] 只需要先确认 B2 官方下载边界；控制实际 fixture 启动、唯一点击及未来业务范围的批准独立。资料连接器可用性、Figma/历史适用范围与正式访问权限在具体工作包审查，不阻碍本轮设计验收。无自主业务预期假设，未建立正式 QA Run。

## 阻断与技术债（不是已复现的生产事故）

1. **P0｜退出证明与 revision 没绑定到底。** [durable-manager:116–131](../packages/dsh-ui-testing/src/browser/durable-manager.js#L116-L131) 异步核验旧记录后只返回 `confirmed`；[60–64](../packages/dsh-ui-testing/src/browser/durable-manager.js#L60-L64) 解锁前重读新 revision。同世代记录若在两者间改变，证明可能落到未核验的新清单；底层 [SQLite:238–253](../packages/dsh-ui-testing/src/browser/lease-store.js#L238-L253) 的 `release` 本身允许受信调用路径对 `closing/quarantine` 无见证删除。上线前限制权限入口，把世代/revision/已观测清单作为同一证明，新增故障并发负例；不能拿账本 PID 或端口杀进程。
2. **P0｜Runner 未接真实 Chromium，取消不等于排空。** [IPC:38–65](../packages/dsh-ui-testing/src/browser/owned-runner.js#L38-L65) Abort 只结束本地等待，身份核验不受握手超时完全约束；[93–130](../packages/dsh-ui-testing/src/browser/owned-runner.js#L93-L130) drain 不 join 在途 observe。IPC 收发尚无限定 schema、上限和截图 `Uint8Array` 编码校验。 [adapter close:56–62](../packages/dsh-ui-testing/src/browser/playwright-adapter.js#L56-L62) 只证明主进程退出，而 durable launcher 还需要已登记树/组和 `verifyOwnedArtifactsGone`。关停/等待语义分散，不是三套引擎，但须明确 Manager 负责持久释放、Runner 负责排水、adapter 负责自身生命周期，不叠加独立释放权威。
3. **P0｜恢复保守，非完整回收。** [reconcile:144–164](../packages/dsh-ui-testing/src/browser/durable-manager.js#L144-L164) 无见证绝不自动释放，遇证据不充分可能保持永久隔离；一次探测未知也可使 closing 降级而失去见证。正向测试 [114–127](../packages/dsh-ui-testing/tests/durable-manager.test.mjs#L114-L127) 手写见证、清空 Map，真实 Node [Host-loss fixture](../packages/dsh-ui-testing/tests/fixtures/lease-host-loss.mjs#L6-L16) 的监督为空。不能宣称真实 Chromium/整树/临时目录恢复。保留闭锁；先实证两个不同 Host 身份、同一持久账本、临时根和实际归属，不能确认不清理不解锁。进程和文件按路径检查有 TOCTOU，限定可信本机根，不承诺抵抗同 UID 篡改。
4. **P0｜测试组合有实证缺口。** [adapter 测试:10](../packages/dsh-ui-testing/tests/playwright-adapter.test.mjs#L10) 的替身 PNG 经本轮独立 Python 复算，IDAT CRC `ef9a639b` ≠ `efa2a75b`，若落入 [Evidence:25–39](../packages/dsh-ui-testing/src/explorer/evidence.js#L25-L39) 将被拒绝；单体测试没跨入存储。 [文件集成:17–49](../packages/dsh-ui-testing/tests/explorer-fixture.test.mjs#L17-L49) 使用另一合法合成 PNG 和空 ARIA/控件。先补适配→持久管理→引擎→存储组合，覆盖二进制编码和错误态，不删除旧测试。
5. **P1｜重复规范化导致语义漂移。** [Engine:8–31、94–99](../packages/dsh-ui-testing/src/explorer/engine.js#L8-L31) 会记录部分同源未执行边，然而 [adapter:116–126](../packages/dsh-ui-testing/src/browser/playwright-adapter.js#L116-L126) 先丢弃未配置链接；B4 应共用 URL/发现数据约定、区分发现与允许执行，并保留执行端独立授权复查。证据提交/读取复核和状态指纹版本化同属债务。
6. **外部门禁。** Playwright 匹配的 `1217` 不在默认缓存，只读 metadata 不是下载或运行成功；B3 须另获下载、接线及启动/点击同意。[下一阶段与申请](28-next-development-plan.md)。A 线继续暂停，不触碰 Profile；新版本需要全链后再打包，不更新旧 tarball 标签。
