# UI Testing V1.0 总体设计

状态：三模式是用户确认的 V1 产品约束，不是已交付功能。M1-A 为只读构建候选；B1 与 Explorer 只通过非 Chromium 的契约、替身和底层验证；当前实物见[工程审计](25-current-implementation-audit.md)。依据：[原交付包](../reference-input/README-交付说明.md)、[M0 核对](07-compatibility.md)。

## 产品目标

给 QA、测试开发与 QA Lead 一个本机 Chromium 工作台。Explorer 产出观察与证据；Automation 产出可审核用例、脚本和执行结果；Visual 产出经过批准的基线和可解释差异。三者分别有独立入口，可选共享资产，不形成强制流水线。目标为企业官网、SaaS 后台、普通 Web、SPA、HTML 原型；不支持原生移动 App、Firefox/WebKit 或生产操作。

## 三种测试模式

- **Requirement-driven（有需求）**：从显式批准的资料提炼原子规则，由同一 Explorer 调查实现，以证据完成映射、差异、覆盖和用例。资料未获批准不能自动成为业务验收依据。
- **Discovery-driven（无需求）**：从授权入口发现系统，沉淀可复核观察、状态图和未知规则；无需 PRD，不生成虚构需求或缺陷。
- **Hybrid（混合）**：既有资料与当前观察并行使用，透明标记冲突、缺失和过期资料的影响范围，经有权人裁决后才确认预期。

三种模式决定输入、探索计划和结论口径；不是三个浏览器引擎，也不是工作台的 Explorer/Automation/Visual 三个功能区。[统一设计](26-dual-mode-test-design.md) · [验收矩阵](27-mode-acceptance-matrix.md)。

## 技术路线

采用用户确定的树外 Cordis Bundle、Host + Client、侧栏入口 + 中央 `main` 面板。Host Service 唯一执行业务，Remote 和 Agent Tool 是各自授权的薄层。Explorer 使用 Playwright Library，Automation 使用 Playwright Test 独立 Runner；Browser Manager 管理租约与关闭，默认独立上下文、不共享身份。SQLite 管结构化记录，本机 Evidence Store 存附件。本机基线为 Desktop 0.2.2-rc.5 / Cordis 4.1.0；不靠 `master` 或 PATH CLI 验收。

比较过的路线：① 自建租约 + Playwright（选定，可统一所有权，需自建回收和验证）；② 官方 Playwright MCP（可选 Explorer 适配，不交付 Runner 或统一租约）；③ Stagehand（额外模型与 Worker，不属于正式依赖）。不占用 `ctx.browserUse`；不提供裸 CDP、任意脚本入口或静默登录态继承。

## 阶段边界

- **P0**：审计与三模式架构同步 → 单独授权官方 Chromium 下载 → 封闭本地真实 Runner → 另行授权 fixture E2E。A 线 Desktop 安装继续暂停且不阻断 B。
- **P1**：自动发现、系统状态图、需求映射、覆盖与三模式完整工作流；不以 fixture URL 列表代替自动发现。
- **P2**：正式 Automation 和 Visual；两者仍可独立消费资产，不要求先跑完 Explorer。[实施门禁](28-next-development-plan.md)。

## 文档导航

[PRD](01-prd.md) · [架构](02-architecture.md) · [UI/UX](03-ux.md) · [数据与接口](04-data-api.md) · [测试与验收](05-test.md) · [开发计划](06-plan.md) · [兼容性](07-compatibility.md) · [ADR / 风险](08-adr-risks.md) · [独立审查与修订](09-independent-review.md) · [阶段交付记录](10-stage-report.md)
