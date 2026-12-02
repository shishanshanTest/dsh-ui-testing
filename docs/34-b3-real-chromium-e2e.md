# B3-B/C｜真实 Chromium E2E 执行记录

## 本轮真实运行记录：3 次，有界 fixture 验收通过

环境：经校验的 macOS arm64 私有 Headless Shell rev `1217`，实测运行版本 **147.0.7727.15**，Playwright **1.59.1**。命令 `node packages/dsh-ui-testing/scripts/b3-real-fixture.mjs --run-approved-local-fixture`，退出 0；[实际运行日志](../artifacts/b3-real-execution.log)。固定 [fixture](../packages/dsh-ui-testing/tests/fixtures/explorer/b3-owned.html)，只提供合成回环 URL，不访问业务站点。受控运行范围及 macOS 外层 sandbox 见[启动前审查补记](33-b3-browser-runtime-safety.md)。

| 实际运行 | 操作与结果 | 收尾证据 |
|---|---|---|
| 正常 | 创建独立 Context、打开 fixture、读 URL/Title/DOM/ARIA/按钮/输入框/表单；唯一一次原生 `<summary>` 展开，同 URL，`false → true`；保存两份真实截图和两组观察。 | [正常](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/host-cleanup.json)、[操作](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/interaction.json) |
| 主动取消 | 确认真实导航标记后，主动取消在途观察；远端测试 hook 接收 abort，未点击，报告预期取消。 | [结果](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/cancel/outcome.json)、[取消清理](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/cancel/host-cleanup.json) |
| 受控运行失败 | 在真实导航结束后、采集和点击前注入观察 hook 错误；上报 Runner 操作拒绝，未点击、未重放。不是浏览器崩溃。 | [结果](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/failure/outcome.json)、[失败清理](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/failure/host-cleanup.json) |

三次 teardown：浏览器 `exitCode=0, signal=null`，Runner `exitCode=0`；各核查 5 个已登记身份、2 个组和本次私有 temp root，均消失、空组、目录已删除，核验的 closing revision 为 8；三个租约均正确释放。未调用自行终止，也未实际注入真实 Chromium 崩溃、Host 崩溃或关闭超时；这些仍由 Node/替身回归覆盖。证据路径与哈希见 [35](35-b3-evidence-and-cleanup-report.md)。

## 历史：旧约束下未执行的记录（保留）

**`BLOCKED_BY_B3_A`；真实 E2E 执行数 0、通过 0、失败 0。** 安全门禁未通过，不把未执行写成失败测试或验收通过。具体阻断见 [B3-A 安全审查](33-b3-browser-runtime-safety.md)。

| 必需记录 | 本轮结果 |
|---|---|
| 实际运行浏览器版本 / revision | 运行版本未测；B2 已验证安装物标识 Headless Shell `147.0.7727.15` / rev `1217`，私有缓存 24 个文件复算无漂移。 |
| Playwright | 本机已安装 `1.59.1`，源码审查使用其真实安装副本。 |
| Fixture | 现有 [index.html](../packages/dsh-ui-testing/tests/fixtures/explorer/index.html)、[details.html](../packages/dsh-ui-testing/tests/fixtures/explorer/details.html) 只作为后续目标；本轮没有在浏览器打开它们。用于唯一原生 `<summary>` 展开的专用 fixture 与测试接线尚未交付。 |
| 实际运行步骤 | 无 launch、Context、导航、点击、DOM/ARIA 采集、截图、关闭、清理或真实 lease 分配；唯一点击执行数 0。 |
| 实际证据 | 无真实 DOM、ARIA 或 PNG；无真实浏览器进程树、临时目录和 SQLite 释放记录。未生成“模拟的真实截图”或空白占位。 |

## B3-C 异常执行记录

正常关闭、用户中途取消、Runner 超时、浏览器异常退出、重复释放、Host 异常退出及资源清理失败，**真实 Chromium 路径均未执行**。同名 Node 合成用例不计入。后续只有 B3-B 成功并继续满足隔离条件，才逐项运行故障用例；若无法安全注入则明确 `BLOCKED`，不在个人或其它浏览器任务附近注入。释放不明保持 `CLEANUP_UNCONFIRMED`，不能删账本解锁。

## 重开条件

先证明不含未受控强杀、覆盖整树的所有权/回收、可信临时目录和本机无网络外联的接线，且符合禁止 CDP 的要求。需要豁免或更换环境时另获授权；不把本次条件授权当作事先同意。后续执行顺序和证据要求见 [原 E2E 计划](21-local-browser-e2e-plan.md)、[验收与证据登记](35-b3-evidence-and-cleanup-report.md)。
