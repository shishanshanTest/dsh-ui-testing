# 数据模型与接口

所有签名都是**插件拟议契约**，不是 DSH 内建 API。关键 DSH 装载签名见 [兼容性](07-compatibility.md)。

## V1 三模式共享领域契约（未实现）

`RunPlan{mode, scopeId, environmentSnapshotId, sourceRevisionIds, acceptedBaselineId?, budget, policyVersion}`；`mode=requirement|discovery|hybrid` 仅影响计划，不建立平行数据仓库。`SourceRevision` 保留类型、版本、时效与批准适用范围，`SourceAnchor` 是可定位引用；`RequirementAtom` 表示独立义务（角色、前置、触发、可观测预期、例外、锚点与 review state）。`Observation` 是带环境/角色/时间/证据的事实；`SystemNode` / `SystemEdge` 分别表示页面、模块、组件、状态、动作和接口观察；候选与实测不合并。

`Mapping` 关联原子与系统节点/观察，关系、适用范围与证据保留；`CoverageSnapshot` 分开映射率与验证率，记录分母版本、排除和未知；`DifferenceFinding` 两侧来源/适用版本、差异类型、证据与裁决，`UnknownRule` / `Conflict` 独立实体，均不自动升级为需求或缺陷。`TestCase`、`ScriptVersion`、`VisualBaseline` 共用项目、证据和版本引用；测试断言须有 `expectedBasisRef` 或明确 `observation_only/pending`。完整字段、状态及工作流见[三模式设计](26-dual-mode-test-design.md)。没有资料时原子集可空，需求覆盖为 N/A，不伪造零或满覆盖。

## M1 外部契约（历史设计目标）

以下 Run/写操作是后续设计，不是现在的 wire API。目前 Host/Client 仅有 `uiTesting.overview({schemaVersion:1})`，合法隔离场景返回 `blocked:true`，没有 `status`、`startFixture`、`cancel` 或 `latest` 读取；默认 Home 拒绝。B1 实际 SQLite 仅存 lease 及 generation，不是下述完整 Run 模型；Explorer 证据为本地文件。[现状](25-current-implementation-audit.md)。

```ts
type RunId = string; // opaque UUID
interface RequestV1 { schemaVersion: 1 }
interface StartFixtureV1 extends RequestV1 { requestId: string } // opaque UUID
interface ByRunV1 extends RequestV1 { runId: RunId }
type StatusQueryV1 = ByRunV1 | (RequestV1 & { requestId: string }); // exactly one key, same owner only
type RunStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted';
type CleanupStatus = 'pending' | 'confirmed' | 'unconfirmed';
interface RunViewV1 {
  schemaVersion: 1; runId: RunId; revision: number; status: RunStatus;
  phase: 'queued' | 'launch' | 'navigate' | 'before' | 'click' | 'after' | 'persist' | 'cleanup' | 'done';
  cleanup: CleanupStatus; evidence: 'none' | 'partial' | 'complete';
  url?: string; title?: string; elements?: { role: 'button' | 'textbox'; name: string }[];
  artifacts: { kind: 'before_dom' | 'before_png' | 'after_dom' | 'after_png'; state: 'missing' | 'verified' | 'invalid'; id?: string }[];
  domSummary?: { before?: string; after?: string }; // plain text, max 512 chars each
  action: 'not_sent' | 'unknown' | 'confirmed_once';
  operationError?: ErrorCode; cleanupError?: ErrorCode;
}
interface UiTestingService {
  status(caller: TrustedCaller, query: StatusQueryV1): Promise<Result<RunViewV1>>;
  overview(caller: TrustedCaller, query: RequestV1): Promise<Result<{ schemaVersion: 1; blocked: boolean; latest?: RunViewV1 }>>;
  startFixture(caller: TrustedCaller, input: StartFixtureV1): Promise<Result<RunViewV1>>;
  cancel(caller: TrustedCaller, input: ByRunV1): Promise<Result<RunViewV1>>;
}
```

`Result<T> = {ok:true,value:T} | {ok:false,code:ErrorCode}`；`ErrorCode`：`INVALID_INPUT`、`NOT_FOUND`（同样用于不可见 Run）、`FORBIDDEN`、`BUSY`、`BROWSER_START_FAILED`、`BROWSER_DISCONNECTED`、`OPERATION_TIMEOUT`、`OPERATION_CANCELLED`、`EVIDENCE_INCOMPLETE`、`CLEANUP_UNCONFIRMED`。`TrustedCaller` 由 Host 适配器从 `this.ctx.invocation.peer.principal` 等已核实的 runtime 元数据构造，不出现在输入。M1 仅对单用户测试 Profile 的已验证本地 GUI 角色授予 fixture 权限；持久 `owner_key` 必须是跨重启稳定的 Host 测试主体映射，不能使用连接生命周期的 `peer.id`，也不得在重连后回退为任意已认证用户。无稳定可信来源则保留只读 smoke、阻断 M1 端到端。Remote 命名建议 `uiTesting.overview/startFixture/status/cancel`，M1 无 Tool 注册；后续 Tool 调用同一 Host 方法，不能自行签发权限。轮询按 revision 拒绝旧响应；重复 `(caller, requestId)` 返回同一 Run，不启动第二次浏览器。取消是幂等请求，不等价于清理已确认。

### 授权与提交规则

| 主体 / 状态 | overview/status | startFixture/cancel |
|---|---|---|
| 当前激活世代、独立测试 Profile 的已验证本地 GUI 测试主体 | 本人记录；`overview` 另含全局闭锁布尔值，不显示其他主体信息 | `startFixture` 仅固定输入且未闭锁；`cancel` 只对本人 Run |
| 无 principal、未知/非 GUI 角色、旧世代或非测试 Profile | 拒绝 | 拒绝且无副作用 |
| Agent / 其他进程 | M1 无入口 | M1 无入口 |

SQLite 使用 `BEGIN IMMEDIATE` 或等价的单写入事务：认证 → 查 `(owner_key, request_id)` 旧记录 → 恢复/闭锁检查 → 抢占唯一活跃 `resource_key` → 原子提交 Run、租约、意图与 revision → 才可 spawn。BUSY 或验证拒绝不消耗键；同键即便已闭锁仍返回原记录。Client 在发送前记住 requestId；重连后仅查询，同 Run 用 revision 及本地连接世代拒绝迟到结果。

三条轴分别结算：内容 `succeeded` 必须有 `confirmed_once`；证据只在四项校验后为 `complete`，损坏可降级；清理 `pending/unconfirmed` 永不放行。内容成功但证据缺失为部分成功；内容或证据无论成功与否，只要清理未确认仍显示闭锁。取消可以与已点击并存；未知回执不在重启后补成成功。

## M1 SQLite / 文件

| 表 | 持久字段与约束 |
|---|---|
| `runs` | `run_id` PK；`owner_key`、`project_id`、`request_id`、`state`、`phase`、`revision`、起止 UTC、错误代码、URL/Title 与控件摘要；unique `(owner_key, request_id)`。 |
| `leases` | `lease_id` PK，`run_id` unique FK，`resource_key`、`generation`、进程所有权凭据（仅 Host）与 status；独占 quota 核验和租约写入同事务。 |
| `evidence` | `artifact_id` PK、`run_id` FK、`kind`、`ordinal`、相对内部键、字节数、SHA-256、MIME、时间、capture/redaction 状态；每 Run 固定 kind+ordinal 唯一。 |

测试环境专属绝对数据根由可信启动预检绑定独立 Profile，不放在已安装插件、源码或正式 Profile。使用 `db/`、`evidence/`、`runtime/<lease-id>/`，权限按单用户收紧；实际路径、归属标记和路径边界同时满足才访问或清理，拒绝链接越界。SQLite 迁移前核对旧租约。`SQLITE_BUSY` 仅限时重试；只读、磁盘满、损坏或账本丢失时阻止新启动，不静默建空库。既有 worker 只按验证所有权尝试关闭，未能持久记录确认则保持闭锁。每个 Run 应含 `before_dom`、`before_png`、`after_dom`、`after_png`。在同一专属文件系统暂存四件产物，校验哈希、大小与格式，再原子更名到最终内部键；仅在后续 SQLite 事务一次提交完整清单及 `evidence=complete` 后对读者可见。中断前已产生的安全产物可另提交为显式 `partial`，绝不伪造缺失项。启动后对账孤儿文件、DB 引用和哈希：仅处置确认归属的路径，缺失或损坏降级为 `partial`，不得自动补造。文件更名和 DB 事务不是跨介质原子提交。M1 保证进程崩溃后可对账并拒绝无效证据，不承诺突然断电后的物理持久性。提交前文件无引用，提交后缺件或哈希不符降级；对账需先取得独立数据根恢复锁，不能与合法 writer 同时清扫。证据以授权 ID 访问，不向 Client/Agent 发送磁盘路径或任意内容型响应。审批、证据导出 URL 与持久用户身份在真实接口核验前为 UNKNOWN。

V1 增加 Project、Page、Component、PageState、Interaction、NetworkRequest、TestCase/Review、ScriptVersion、Execution、VisualBaseline/Comparison（细目见[原始数据稿](../reference-input/docs/04-数据模型与接口规范.md)）。页面/状态证据留通用 Run 归属；Automation Runner 使用项目自有 ScriptVersion，Case 与 Explorer Run 只是可选来源，不是外键前置；Visual 可用独立项目/目标/场景/环境键建基线，不要求 Explorer Page 或 State。验收须各走一条无 Explorer 数据的流程：运行预置脚本、采基线并比较。Run 的执行结果与租约状态独立；即使任务完成，也不能推导资源已释放。
