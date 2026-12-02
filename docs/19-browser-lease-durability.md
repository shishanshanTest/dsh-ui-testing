# B1｜Browser Lease 持久化与进程监督

**状态：持久化与监督基础已实现、已用 SQLite 和合成 Node 进程验证；真实 Chromium 运行接线未放行。** A 线暂停；现有候选包仅代表 M1-A，不包含 Explorer。

## 增量设计

- [BrowserManager](../packages/dsh-ui-testing/src/browser/manager.js) 保留原单租约和 `acquire/observe/release` API；可选 journal 增加 reserve、active、closing、quarantine、release。真实用途必须走 [durable manager](../packages/dsh-ui-testing/src/browser/durable-manager.js)，不能用旧内存模式当跨进程防线。释放幂等；观察取消会隔离迟到结果，关闭超时会阻断尚未发出的关闭请求，不会把晚到的成功当作释放授权。
- [SQLite store](../packages/dsh-ui-testing/src/browser/lease-store.js) 以私有、规范化的 `0700` 根和 `0600` 账本/初始化锚为前提；首建需显式授权，账本丢失、换路径、损坏、版本不匹配、读写失败均拒绝，不默默新建。单一数据库中的全局槽通过 `BEGIN IMMEDIATE` 排他；生成 ID 不得重用，revision CAS 抵御旧快照。**互斥只覆盖被配置为同一个可信账本的参与者**，不是跨数据根的全机器锁。关闭 DB 句柄不会释放租约。
- [原生只读探针](../packages/dsh-ui-testing/src/browser/process-supervisor.js) 在 macOS 用固定系统 `/usr/bin/osascript` 的 JXA 调用 libproc；录入 PID、微秒启动时间、内核可执行路径、UID、PPID、PGID。录入时 runner 必须直属 Host，浏览器直属已录入 runner，两个已录入根各为独占组 leader，且与可信启动器锁定的可执行路径一致。对已录入身份复核 start/exe/UID/PGID，PPID 变化不当作新身份。树快照另校验归属，不能把组号或端口占用当成进程归属。
- [独立 runner 传输](../packages/dsh-ui-testing/src/browser/owned-runner.js) 用可信创建的 IPC ChildProcess，Host 写入持久启动意图后，先登记 runner 才允许发 `open`；浏览器登记之前不开放观察。固定 `open/observe/close`，没有脚本执行入口。父 IPC 消失触发 runner 的幂等 drain；浏览器与 runner 意外退出通知可让旧租约停止观察。活着的可信 IPC 句柄可请求优雅退出；没有通过 SQLite 的 PID、组号或端口发信号的实现。

## 故障、对账和边界

| 情况 | 行为 |
|---|---|
| 两个进程竞争 | 真实两个 Node 进程竞争同一 SQLite，恰有一个赢家，另一个 `LEASE_BUSY`；禁止直接用不同目录绕过。 |
| 启动中 Host 退出、记录不全 | 先提交 `acquiring`。即使 IPC EOF 使 runner drain，也不能由此替代退出见证；遗留意图不释放。 |
| Runner / 浏览器突然退出，或探针读不到 | 旧观察失效，清理时重新核验进程与组。进程出现在表中但不可读（包括 zombie）是未知，不是消失。 |
| 关闭失败/超时、身份冲突、孤儿仍存、产物清理不明 | 持久 `cleanup-unconfirmed`；新 acquire 返回 `CLEANUP_UNCONFIRMED`。如果 DB 本身不可写，当前 manager 在内存继续闭锁，其他实例仍面对先前持久保留或账本不可用。没有按 PID 自动终止、接管或绕过。 |
| 正常停止与证明后重启 | 先证明已经观察到的进程消失、组空、拥有的临时产物已清理；在 `closing` 持久提交见证，再以 CAS 释放。如果崩溃发生在见证与释放之间，重启调用 `reconcile()`；仅在旧 owner 确认不存在、已有见证、已登记进程/组复核为空时完成释放。无见证时即使所有已知 PID 消失也不释放。 |

**剩余门禁：**当前 IPC 只与 Node 合成 runner 接通；无真实 Playwright runner 入口或 Desktop 生命周期接线。不把 Playwright 适配器的主进程退出字段当作整树/临时目录证明。macOS 进程树按时点采样，若后代在两个快照之间脱离进程组并重新归属，无法反向枚举；因此真实接线前须核验 launch/close 实现、受控临时目录、后代范围和退出证明。不确定则永久保留闸门并人工排查，不自动清账本。此阶段不承诺断电、恶意同 UID 篡改或不一致备份的恢复安全。IPC/账本只接受插件自己传入的可信元数据，不是远程授权接口。

## 代码与测试

新增 [SQLite store tests](../packages/dsh-ui-testing/tests/lease-store.test.mjs)、[durable manager tests](../packages/dsh-ui-testing/tests/durable-manager.test.mjs)、[process supervisor tests](../packages/dsh-ui-testing/tests/process-supervisor.test.mjs)、[owned runner tests](../packages/dsh-ui-testing/tests/owned-runner.test.mjs)、[合成 runner](../packages/dsh-ui-testing/tests/fixtures/lease-runner.mjs) 与 [故障 Host](../packages/dsh-ui-testing/tests/fixtures/lease-host-loss.mjs)。真实 Node 退出、reparent/zombie/孤儿进程与 SQLite 竞争是真实底层测试；浏览器退出事件/身份差异和恢复分支注入是假浏览器，不是实际 Chromium 崩溃。最终 [B1 验证日志](../artifacts/browser-lease-durability-verification.log) 记录 **88/88**：保留原 52 项，新增 36 项（SQLite 14、durable manager 10、macOS 进程监督 6、IPC runner 6）；真实 Chromium / Desktop E2E 均 0 次。没有更新 M1-A Bundle 文件或 tarball。
