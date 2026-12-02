# P0-01｜租约清理见证 fencing

**`LEASE_FIX_VERIFIED`（SQLite + 合成进程身份层；非 Chromium E2E）。** 本轮修复属于三种测试模式共用的浏览器生命周期，不改 M1-A bundle 或产品范围。

## 修改与证据

- [Durable Manager](../packages/dsh-ui-testing/src/browser/durable-manager.js) 捕获清理开始时的 `id / revision / owner / state / processes`。更新观察到的清单时 CAS 使用起始快照；进入 `closing` 后派生唯一的待证 revision。进程树及私有产物的异步证明通过后只提交该快照，不重新读取一个较新 revision 当作证明。释放要求该快照的见证版本 `revision + 1`，重启对账同样使用被核验的快照。
- [SQLite store](../packages/dsh-ui-testing/src/browser/lease-store.js) 在 `BEGIN IMMEDIATE` 内对世代/版本和适用的 owner / phase / 进程清单进行匹配，见证更新 SQL 同时限制 ID、revision、owner、`closing` 和尚未写入；删除同样限定已匹配条件。重复见证拒绝，迁移/进程列表改变会使见证失效。正常生产接线只能经 `DurableManager` 的 `requireWitness` 路径释放；原低层受信 API 仍保留旧合约，不能向 Client/Runner 暴露，也不得当作无见证自动恢复接口。
- 未确定归属或发生变更时当前 manager 返回 `CLEANUP_UNCONFIRMED`。同所有者的陈旧证明可将仍持有的记录闭锁；若 owner 已改变则不篡改其记录，也不释放，其占用依然存在。通过 CAS 的证据只针对原世代和清单，不是整棵真实 Chromium 子树已消失。

## 测试

[Manager 故障注入](../packages/dsh-ui-testing/tests/durable-manager.test.mjs) 先复现旧实现错误成功：在核验阻塞时写入新 revision / 在同 revision 更换 owner，两个用例均应拒绝释放。修复后两者绿。复用既有迟到结果、超时、双 `release` 测试，新增 [SQLite](../packages/dsh-ui-testing/tests/lease-store.test.mjs) 的跨句柄竞争见证、重复见证、替换清单/版本后禁止释放及 uncommitted transaction 中断。**28/28** 集中测试通过，[全量证据](../artifacts/b2-p0-verification.log)。

B3 仍须实证 owned runner、树/临时目录完整退出；严禁用期望版本、裸 PID、端口或真实浏览器主进程退出代替清理见证。
