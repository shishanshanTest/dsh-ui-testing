# M1 实施计划（原始基线）

> **新版执行入口（2026-11-30）：** [下一阶段计划](28-next-development-plan.md) 优先，其次 [A/B 双线计划](17-explorer-core-dual-track.md)。A 线暂停；B2 已按授权下载并[静态核验](32-chromium-download-verification.md)。[租约 fencing](29-lease-fencing-fix.md)、[Runner 排水](30-runner-drain-and-cleanup.md)、[PNG 证据链](31-png-evidence-integrity.md) 已通过非浏览器回归。B3 旧安全审查保留；用户修订授权后，用有界 owned runner 完成 [真实本地 fixture 三条路径](34-b3-real-chromium-e2e.md) 和 [证据/清理验收](35-b3-evidence-and-cleanup-report.md)，边界见 [B3-A](33-b3-browser-runtime-safety.md)。A 线仍未授权；[B4 最小本地闭环](28-next-development-plan.md#b4-最小本地切片已实测不等于本节全部-p1) 已验证，B5 Host/工作流、本地三模式与新候选见 [42](42-host-explorer-integration.md)、[43](43-ui-workbench-implementation.md)、[44](44-remote-security-contract.md) 和 [45](45-three-mode-workflow.md)。未授权 Desktop 实际安装、真实业务或进入 P2。下文旧里程碑只用于追溯。

| 优先级 | 下一步 | 出口 |
|---|---|---|
| P0 | 实物审计 → 三模式设计同步 → 下载单独批准 → B3 真实 runner 接线 → 真实 Chromium fixture 单独批准 | 正常/故障/回收真机证据；不以 88 项非 Chromium 测试代替。 |
| P1 | B4 入口自动发现 → 页面状态图 → Mapper → Coverage / Difference → 三模式共享 Workflow 与 Test Designer | [验收矩阵](27-mode-acceptance-matrix.md) 全部关联到单一 Explorer/资产结构。 |
| P2 | 正式 Automation → Visual | Runner 隔离、预期回链、可批准基线/环境可比。 |

以下为原始计划。已有实现以[工程审计](25-current-implementation-audit.md)为准。

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development or executing-plans once the user approves M1. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 在真实的独立 DSH Desktop 测试环境安装插件，单次执行本地 Chromium fixture，得到可验证的探索记录及关闭结果。
**Architecture:** 树外 Cordis Bundle，Host Service 与最小 Typert Remote，Client 插槽，受监督 Playwright Library、独占租约、本机 SQLite 与 Evidence Store。
**Tech Stack:** Desktop 0.2.2-rc.5 / Cordis 4.1.0 / Electron Node 24.21.0 / pnpm 11.28.5 / Chromium；Playwright 精确版本待预检后锁定。
**Spec:** [总体](00-overview.md)、[架构](02-architecture.md)、[接口](04-data-api.md)、[验收](05-test.md)。

## Global Constraints

只改本插件工作区；远离两棵 Harness 核心树、DSH 应用和正式 Profile；只用本地 fixture 和独立用户目录，禁止读取凭据、连接个人 Chrome、Host 任意代码、发布。先报告每个需执行的安装构建脚本包名、版本、脚本内容与风险，获得明确的逐项授权后再执行；不得用通用「继续」代替。另行记录真实 Desktop 启动方案、目标测试 Profile、安装/激活、Chromium 下载（如需）及真实执行的授权；未授权不执行。记录包源、版本、完整性和目标路径，不因已有缓存省略核验。用户确认 M1 之前不执行以下步骤。M1 无 Tool 注册、Runner、视觉引擎或完整 Explorer。

## Review Focus

Profile 路由至旧实例（D1）、第三方 Remote 授权（D2）、并发重复启动（S1）、中止时浏览器仍活（B2）、跨 Context 访问合成身份（B3）。

### M1-A：Bundle、Host、Client、Remote

目标根内预留一个最小生成工作区：根 `pnpm-workspace.yaml`、`tsconfig.host.json`，发布单元为 `packages/dsh-ui-testing/`（下文 `src/`、`tests/` 均相对此单元）。拟新增 `package.json`、`cordis.patch.yml`、`src/host/{index,service,remote}.ts`、`src/client/{index.ts,Workbench.tsx}`、`src/shared/contracts.ts`、`tests/contract/desktop.test.ts`。提供 [Host 契约](04-data-api.md) 与 `sidebar.panellist` + `main`。先用最小 `overview` 验证 Typert 生成与 Client 装载，不先为未知生成器改 DSH 或绕过授权。

- [ ] **启动前门禁**：优先独立 macOS 测试用户/VM。先核对实际应用 build、两个独立绝对根的 realpath 与权限、实例边界、用户身份、测试数据及外部网络策略；不能证明不会路由回正式应用/用户状态即停止。不得拿启动后观察作启动前授权。只有预检通过，才在获准环境启动并确认实际 Test Host Profile、Electron userData、窗口/进程及日志范围；禁止 PATH `dsh` 或当前 GUI 代替。选择精确 Playwright 与构建工具版本，确认脚本授权。
- [ ] 先写失败断言 `registers_one_panel`、`rejects_untrusted_remote`、`unmounts_on_disable`；实现最小读取与页面。真实 Remote 的授权链无实证前不挂载写操作。
- [ ] 先核对 tarball 文件闭包：Host/Client、`./typert`、`./remote`、patch、fixture、locale/icon、生产依赖；验证包名等于 factory ID，不重复加载 React。Bundle 先按 `enabled:false` 安装并读库存，再经明确批准启用，记录四种状态（安装未启用、启用、停用、移除）。A 仅验证只读 smoke 与首次面板：不能标最终 D2，也不能真跑 fixture。面板配对字段分别为 `main.key` 与 `sidebar.panellist.id`。

### M1-B：Browser Manager、租约、Fixture

拟新增 `src/host/browser/{manager,lease,supervisor}.ts`、`src/fixture/index.html`、`tests/{unit/lease,integration/fixture}.test.ts`。提供 `acquire(owner,purpose,signal)`、`release(id,reason)`、`status(id)`；由 service 调用，不暴露给 Client。

- [ ] 先写 `reserves_until_exit_confirmed`、`does_not_replay_cancelled_click`、`isolates_synthetic_cookies`。只准访问本地固定 fixture；只执行一次指定按钮操作。按 [测试矩阵](05-test.md) 校验 Title、状态与 DOM/PNG 顺序。
- [ ] 本阶段只做不启动 Chromium 的开发与假 adapter 验证。**真实启动前**必须集成 M1-C 的 SQLite、持久占用与重启对账；随后按 B1/B3 真实验证浏览器版本、退出范围与失败原因。未确认关闭不得释放。

### M1-C：持久化、回收和已安装态收尾

拟新增 `src/host/storage/{sqlite,evidence,recovery}.ts`、`tests/{unit/storage,e2e/installed}.test.ts`。完成 [SQLite 与文件约束](04-data-api.md)。

- [ ] 先写 `duplicate_start_is_idempotent`、`missing_file_is_not_complete`、`recovery_keeps_unknown_process_locked`；补事务、对账和 fail-closed 卸载。
- [ ] 完成持久占用、启动意图、恢复锁、闭锁、异步停用及证据四项断言后，方可在真实测试 Profile 放行 fixture 并重打包按 D1/D2/B1–B3/S1 验收，记录原始日志、截图、如采集则留 Trace。拟议脚本包括 `pnpm run typecheck`、`pnpm run build`、`pnpm test`、`pnpm pack`、`pnpm run test:e2e`；**当前均未定义、未运行**。每个阶段交付路径、命令输出、结果、剩余 UNKNOWN、风险及是否有 Git Commit。

## 后续里程碑

M2 Explorer 正式开发；M3 Automation（先 Runner 安全验证）；M4 Visual；M5 增量、恢复和性能。每阶段独立设计与验收，不自动接着执行。
