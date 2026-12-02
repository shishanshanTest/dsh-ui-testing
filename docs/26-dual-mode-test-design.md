# V1｜三种测试模式与统一测试设计

**文件名保留 `dual-mode` 是交付约定，产品是三种正式模式。** [用户决策] Requirement-driven、Discovery-driven、Hybrid 同等正式；不为模式创建不同浏览器引擎。下文是目标协议，不是现有产品。现状见[工程审计](25-current-implementation-audit.md)，可测性见[矩阵](27-mode-acceptance-matrix.md)。

## 1. 用户流程与输出

| 模式 | 启动条件 / 用户流程 | 必须形成的资产 |
|---|---|---|
| 有需求 `requirement` | 导入 PRD、Word、PDF、Markdown、HTML 原型、Figma 资料、历史用例及目标环境；检查材料覆盖、规则拆解和例外，批准本次适用基准；由原子规则引导页面与功能探索，再做存在性、实施行为和覆盖核验；审核测试设计。 | 带出处的原子需求和业务规则、规则到页面/功能的对应、附证据的偏差与未验证项、需求覆盖、场景/测试点/用例/脚本候选。 |
| 无需求 `discovery` | 输入 URL 或本地 HTML，登记目标范围、授权账号引用和预算；由入口发现页面、菜单和路由，读取 DOM/ARIA、控件，并在显式授权下执行经筛选的低风险动作；观察状态变迁、网络元数据和页面边；审查未知规则。 | 带证据的系统图、未探索范围、未知规则、观察型测试点/用例/脚本候选。无需 PRD；没有批准需求基准则需求覆盖 N/A，既不造需求也不造缺陷。 |
| 混合 `hybrid` | 登记部分 PRD、原型、历史用例/缺陷、目标环境及当前观察；确认版本/环境/角色，比较适用性、冲突、需求空白及实现偏差；只阻断受冲突影响的结论，允许其它范围继续，人工裁决后生成综合设计。 | 多源关联与裁决历史、原型与实现差异、过期/不可比较标记、未知规则清单、综合场景与可追溯预期。历史缺陷不是当前缺陷证明。 |

## 2. Source Intake、需求与系统模型

- `SourceRevision{id, kind, version, fingerprint, capturedAt, applicability, authority, accessState}` 与 `SourceAnchor{revisionId, locator, excerptRef}`：快照可重读，定位可到页/段、标题、Frame/节点、用例/缺陷 ID 或合成观察。Word/PDF 首选保留结构与图表定位；不可读页面、无可访问 Figma 导出及历史版本缺失标 `partial/unavailable`；不能静默补文。Figma 只处理获准快照、导出或获准接入，不假定连接器或权限存在。账户只用短期授权引用，不存密码、Cookie 或 Token 到资产。
- `RequirementAtom{id, revision, subject, prerequisites, trigger, observableExpected, exceptions, anchors, reviewState}`：一项独立义务可单独验证，未明确的业务规则写 `UnknownRule`。`AcceptedBaseline` 冻结规则版本、适用角色/环境/版本、批准者与裁决；升级通过新版本，旧观察可复现。否定、边界、前置分别建锚；来源不清或复合规则不直接产生执行断言。
- `SystemNode{kind, canonicalKey, observedScope}` 支持模块、页面、路由、组件、状态、交互及接口观察；`SystemEdge{from,to,relation,outcome,evidenceRefs}` 描述导航、包含、触发、状态转换或接口关联；`Observation` 保存 run、环境/版本、角色、时间、采集策略版本、出处、截断和证据引用。发现候选不等于已访问；仅观察到网络相关性不推导后台因果；页面身份、可版本化的状态指纹与视觉 identity 分开。
- 可信度不是权威。类型 `source/prototype/history/observed/inferred/confirmed` 分开，记录 provenance、复核状态、适用性与匹配置信度。只有批准的依据能用于业务断言；权威文档也可能过期。不再比较的材料保留 `not_applicable` 及原因；强冲突登记两侧锚点与适用范围，不能靠模型打分、来源时间或默认优先级自动裁决。

## 3. Mapping、Coverage、Difference 与 Test Designer

- `RequirementMapper` 产出候选 `Mapping{atomRevisionId, systemNodeIds, relation, evidenceRefs, review, applicability, confidence}`；映射可多对多，接口观察是可选关联。只有目标版本、角色、前置和证据都匹配才记入已验证；发现 UI 入口只证明可见或已映射，不证明规则满足。未匹配先区分未探索、受阻、未验证和有充分范围证据的缺实现。
- `CoverageAnalyzer` 在冻结基准上分开计算要求映射率与验证率；分母＝经批准且适用的原子数，排除项列 ID/依据并另计冲突、阻断和未验证。不用零分母算 0% 或 100%。系统维度分别报页面、组件、交互、状态；未标注预期全集时只报已发现/已观察计数及未知区域，探索预算不是系统分母。每项记录分母版本、权限范围、取样与证据；再跑不覆盖历史报告。
- `DifferenceAnalyzer` 比较 PRD↔UI、原型↔UI、规则↔观察、历史系统↔当前快照；`DifferenceFinding{id, kind, leftRefs, rightRefs, applicability, affectedAtomIds, reviewState}`。双方保留；无同范围证据、环境不同或一侧缺失，不宣称缺陷。每项需有比较条件与影响；未裁决冲突阻断相关断言，裁决必须可审计。
- `TestDesigner` 共用场景、测试点、用例、自动化候选。每条预期绑定 `expectedBasisRef`，或标记 `observation_only` / `pending`，待确认断言不进入业务回归门禁。生成器不自动改变已批准预期；Automation 只有可信/已隔离 Runner 可执行，Visual 有显式基线审批、版本与环境可比性。

## 4. 单一 Workflow 与资产结构

```text
Source Intake → 冻结输入/资格与授权 → Exploration Plan → 同一个 Explorer Engine
     → Evidence Store + System Model → Mapper / Difference / Coverage
     → Test Designer → 人审 → 可选 Automation / Visual
```

输入差异由 `RunPlan.mode` 选择计划权重：需求规则导向、入口/BFS 导向、或两类队列合并去重；权限、主机策略、Runtime、Evidence 和资产流水线不分叉。无源时 Source Intake 仍登记目标/授权快照，Requirement Model 可空，Mapper 无规则时不伪造结论。共同状态 `draft → scoped → planned → running → reviewed → finalized`，可 `paused/canceled/blocked/partial`；检查点、断线与不确定动作不自动重放。业务结果、证据完整度、资源清理独立；高风险操作任何模式不得自动批准。外站自动探索要按获准范围限制导航/资源/重定向，发现越界只记录脱敏原因，不执行。

共享资产都挂 `projectId`、版本和 provenance：`sources`（快照/规则/冲突）、`system`（版本化图与观察）、`runs`（计划/预算/审批/检查点）、`evidence`（不可变 ID/哈希/脱敏权限）、`analysis`（映射、覆盖、差异、未知）、`test-assets`（用例、脚本、执行、视觉基线/对比）；逻辑分组不是新目录承诺。Automation 可独立运行已有可信资产，Visual 可独立建基线；关联 Explorer 或用例都是可选，禁止共享浏览器状态。

## 5. 交付边界

用户已明确三模式和共同引擎，无需再确认其是否正式。输入解析格式细节、Figma 权限、正式生产连接策略仍须在具体工作包确认；只阻断受影响验收，不改变三模式承诺。本轮只修文档，不实现 Source Intake、Mapper、Coverage 或工作流。验收按[模式矩阵](27-mode-acceptance-matrix.md)和[P0/P1/P2](28-next-development-plan.md)。
