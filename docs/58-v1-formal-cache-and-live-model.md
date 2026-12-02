# V1.1 正式缓存与真实模型续验

## 正式缓存：原有依赖覆盖充足，新归档未入缓存

[只读审计收据](../artifacts/v1.1-formal-store-audit-r2.json)由 Desktop 自带 pnpm 11.28.5 的 worker 和 SQLite 的 `immutable=1` 索引读回，在系统拒绝网络和文件写入的进程中产生。只处理正式锁引用的独立键和它们的 CAS 内容，没有启动 `pnpm install` 或复制整份缓存。129 项中，有 117 个索引命中且包内容核验通过；独立重算了 5,614 个不同的基础 blob（525,051,922 字节）的 SHA-512。缺失的 12 项全部是当前 macOS arm64 不适用的可选平台包。三个本地 `link:` 与其声明和投影一致。检查前后无已见包管理进程、索引持有者、操作锁、WAL/SHM；Profile 输入摘要与索引 inode/时间戳未变。采样不是未来写入期间的独占锁。

[精确候选](../artifacts/dsh-ui-testing-0.3.0-v1.1.tgz) SHA-256 为 `d2e0e3635b867d83a591a7dfbf2e595d6d3bfdcabe026ebd022ea2b900d1de4b`。独立查验正式索引没有任何一行匹配该归档 SHA-512 SRI，预定路径的 tarball-integrity 标记也不存在。这不是旧依赖缺件。pnpm 冷导入会写该归档的 CAS blob、索引和路径绑定的完整性标记；换本地路径不会绕过，`--frozen-store` 也不能免去扩包写入（见[冷缓存反例](../artifacts/v1-frozen-store-evidence/negative.log)）。`link:` 会变成外部符号链接，不能冒充原装管理器按固定校验归档安装。遵守本轮不改缓存的约束，未尝试安装、启用、重绑、清理、修复或重启。需明确允许原装管理器在无其他 Profile/共享 store 维护的窗口，为**这个精确归档**作一次必要的冷导入；否则继续维持未安装。

**补充：限定写入量的隔离复验。** [原装管理器复跑](../artifacts/v1.1-isolated-candidate-store-replay.log)在全新私有 Profile/CAS、系统断网并拒绝真实 Home 读取的环境，将精确候选首次导入已有合成依赖的 store。比对[实际缓存变化](../artifacts/v1.1-isolated-candidate-store-delta.json)：新增 506 个内容文件、1 个候选索引行、1 个 tarball 完整性标记；原有内容与索引行保持不变，现有合成项目登记链接不变。故意错版拒绝恢复 Profile 和锁，但不撤销已经导入的这些缓存；随后的暖缓存安装没有再次增加或更改缓存内容。正式 store 可能已有相同 blob，506 不是正式写入的确定数量。此试验是拟申请例外的范围依据，不等于正式写入已授权或执行。[工装](../packages/dsh-ui-testing/scripts/v1-isolated-cold-import-delta.sh)。

**正式差量只读核验。** 从精确归档的 514 个普通成员独立计算出 [506 个 CAFS 内容地址](../artifacts/v1.1-candidate-derived-cafs.json)，与隔离冷导入差量逐项相同。在操作系统拒绝网络及写入的进程中，只读取这些明确候选地址：[正式收据](../artifacts/v1.1-formal-candidate-blob-audit.json)显示 **31 个已存在且摘要一致、475 个缺失、0 个损坏**，候选索引行为 0；正式锁摘要和索引状态前后不变。这是本次采样下的候选内容差量；仍要算上索引和归档路径标记，不把采样当作写入许可证。

## 已验证现有模型对有限合成任务可用

当前会话可见的模型 ID 含斜杠；宿主普通 Agent 的实际 `request/header` 和生成事件确认 `provider=magpie-anthropic`、`model=ai-lingxi/gpt-6.2-sol`、effort=`high`。原装 Host 的 `llm.stream()` 并不局限于某些 provider；插件取 `agentDefaultModel.currentSelection()`，它是 Host 默认选择，不能假定等于当前会话选项。只给隔离工装的 [provider bootstrap](../packages/dsh-ui-testing/scripts/v1-provider-bootstrap.mjs) 暂限 Anthropic/OpenAI 是试验辅助策略，不是产品的 provider 限制。现有路由已实际通过普通 DSH Agent 生成；没有证据表明它缺凭据、权限、网络或额度。不读取、复制或输出模型密钥。隔离 Host 没有配置相同的宿主路由，不能把无配置当凭据故障。只获取了有限的活路由元数据，未确认完整文字模型目录；全目录加载可能联络提供方。`llm.stream()` 不开放 Remote，当前正式插件未装载；不附加已有调试端口来绕过。待正式就绪，通过原装工作台调用插件的 Host 流；核对真正取用的默认模型及不记录凭据的运行条件。

用 [四模式测试留下的实际 Chromium 证据](../artifacts/b5-host-khs77g/summary.json)（所有被引用文件重算摘要）和 [合成需求](../packages/dsh-ui-testing/tests/fixtures/b4-site/requirements.md)生成三个受限输入。通过普通 DSH Agent 获得真实模型 JSON，由从精确 V1.1 解包的设计流水线重新校验。 [三模式结果](../artifacts/v1.1-real-agent-design-validation.jsonl) · [实际路由和生成步骤 usage](../artifacts/v1.1-real-agent-model-evidence/route-and-usage.json) · [复验脚本](../packages/dsh-ui-testing/scripts/v1-model-acceptance-dataset.mjs)。

| 模式 | 测试点 / 候选用例 / 分析笔记 / 评审问题 | 可追溯性与结论 |
|---|---|---|
| 仅需求 | 5 / 4 / 3 / 3 | 仅引用需求，未启动浏览器，0 已验证；5 项未验证。 |
| Discovery | 16 / 1 / 2 / 2 | 仅引用已有观察与证据；需求覆盖不适用。 |
| Hybrid | 16 / 2 / 2 / 3 | 同时引用需求与观察；确定性验证保持 3 符合、1 差异、1 未验证。 |

生成的候选和所引用观察没有被提升为已批准规则。这是**普通 Agent 路径真实模型三种输入通过**，不是正式插件的单次、无工具 Host stream 已通过。模式模型响应与[此前合成响应链](../artifacts/b5-host-jfk7Rm/summary.json)分开；真实 Agent 有读/写/回执与宿主辅助步骤，usage 表仅记录实际承载 JSON 的生成事件，不推断整次账单。

## 实际交付状态

- 当前正式 Desktop 未安装；侧栏、生产 Renderer 及插件内三模式模型流尚未验收。没有证据宣称满足保持启用的最终状态。
- Chromium、Automation 和 Visual 继续以 [V1.1 解包实机证据](../artifacts/b5-host-W4qz1h/summary.json)为准；[原装隔离安装态 HMR 活动回收](../artifacts/v1.1-installed-active-hmr-repeat.log)通过。外部业务站未验证。
- 首次进程盘点中的系统 `comm` 字段对某些不相关进程实际含完整命令标题，可能包含敏感启动参数；不复制该输出到交付物，不把它用于筛选依据。复核只输出 pnpm 匹配计数、锁/索引状态，不输出其它进程标题或任何参数。
