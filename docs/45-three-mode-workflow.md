# B5｜三模式工作流及验证

从工作台项目中新建 Run，选择独立 Explorer 或三种模式，输入 `fixture://library/`；Requirement/Hybrid 可粘贴少量文本/Markdown 规则（实际语法与合同见 [B4 Designer](../packages/dsh-ui-testing/src/explorer/b4-design.js)）。创建与启动分离；同一个 Explorer 对同一合成站点探索后，Host 才执行共用 Designer。独立 Explorer 不要求 PRD、不生成用例；Evidence、图和状态结构相同。模板候选保留来源、待确认状态和需求/证据引用，不批准或执行。

## 真实验收（非 Desktop 安装态）

最终 [日志](../artifacts/b5-host-final.log)、[结构化摘要](../artifacts/b5-host-vhuwAF/summary.json)、[任务账本](../artifacts/b5-host-vhuwAF/data/workflow.sqlite) 与 [浏览器账本](../artifacts/b5-host-vhuwAF/data/browser/browser-leases.sqlite)。在 Electron RunAsNode 实际运行已安装 Cordis/Typert/HostConnection 和真实 Chromium（合成 Browser Peer 与 Agent fixture、无 Desktop GUI 安装）。

| 模式 | 同一 Explorer 的实测 |
|---|---|
| 独立 Explorer | 3 页、5 状态观察、真实截图经授权读取及 SHA 校验；无候选。 |
| Discovery | 3 页、5 状态观察、覆盖 N/A、17 候选。 |
| Requirement | 5 条、4 已映射和验证、3 符合/1 差异/1 未验证、5 候选。 |
| Hybrid | 2 条映射且均验证，1 符合/1 差异，15 候选含未关联发现。 |
| Active cancel | 实际浏览器租约进入 active 后才取消，记录 `cancelled`，释放资源。 |

最终验收 5 次成功启动，最终账本 0 活跃、5 世代、无 `runtime-*` 遗留；另有早期开发两次套件：一次 Runner 序列化启动失败（无 Chromium 登记，证据/隔离锁保留），一次 4 模式完成但取消发生在 browser 登记、active 之前，保守保留锁；已只读确认相关进程/组不存在，未清账本。改为 JSON/PNG wire 后，最终 active-cancel 成功。不可将启动期隔离称为已恢复或宣称所有真实故障均测过。[脚本](../packages/dsh-ui-testing/scripts/b5-host-e2e.mjs) 供合规复现。

## 候选归档补验（2026-12-01）

将候选解至独立工作区目录，由 [同一脚本](../packages/dsh-ui-testing/scripts/b5-host-e2e.mjs) 指向归档内 Host，而不是工作区 Host。安装版 ToolsService 实际注册并取出受控 Tool，脚本直接调用登记定义验证合成 Agent 身份与所有权；系统提示服务和 Agent registry 仍为本地测试接缝，不涉及模型。再次真实执行 4 种入口及 active cancel，验收时对 Remote 返回的截图字节重新计算 SHA-256 并检查长度。见 [新日志](../artifacts/b5-archive-real-verification.log) 和 [结构化结果](../artifacts/b5-host-Rr6PF2/summary.json)；[账本](../artifacts/b5-host-Rr6PF2/data/browser/browser-leases.sqlite) 为 0 活跃、5 世代，无 `runtime-*` 目录。[非浏览器补验](../artifacts/b5-confirmation-regression.log) 同样是 150 Node + 7 组件契约。未改产品代码、未重打包、未安装或启用。测试工装使用解析钩子定位已安装 DSH 组件，不能替代装包后的 Desktop 解析和实际 UI 验收。

## DSH 模型与 Agent：B6 门禁

B5 接通有约束的实际 Agent Tool 注册和同一业务调用接口；RunAsNode 中使用合成 live registry，初次为 Tool 注册替身，候选归档补验使用安装版 ToolsService；两者均不冒称真实模型或用户 Agent 会话。模型调用 **0**；结果是 B4 确定性模板。安装版 `ctx.llm.stream(GenerateOptions)` 的 provider dispatch 与错误归一见 [llm:1185](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-llm/src/index.ts#L1185>)；Agent 通过 [registry `create`:410](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent/src/index.ts#L410>)、[Agent followup:252](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent/src/runtime-types.ts#L252>) 和 scoped Tool 能力衔接。B6 可提交最小结构化 envelope：run/version、source refs、requirement atoms、observations/evidence IDs、用户授权作用域与预算；Analyst 提归因、Designer 提候选、Reviewer 区分未验证和差异。不得把 PNG、原始密钥、任意文件路径或浏览器控制交给模型；模型输出须验证 schema 和来源，不自动确认预期。B5 未执行多 Agent workflow。
