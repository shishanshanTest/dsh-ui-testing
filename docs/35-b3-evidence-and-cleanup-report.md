# B3｜证据与清理验收登记

## 本轮（修订范围）：`PASS_REAL_CHROMIUM_LOCAL_FIXTURE`

真实 Chromium 3 次：正常、主动取消、受控 hook 失败均符合预期，后两项是负路径验收通过，不是测试执行失败。只有正常流程有一次点击及前后截图。测试未触碰 A 线或真实业务环境。

| 项 | 状态 / 实物 |
|---|---|
| `BROWSER_START_VERIFIED` | 3/3 独立 Context，Headless Shell 实际版本 `147.0.7727.15` / rev `1217`，Playwright `1.59.1`；[启动身份](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/runtime-start.json)。 |
| `REAL_DOM_CAPTURE_VERIFIED` | [前 DOM 提纲](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/explorer-hyaJv1/page-0001-dom.txt)、[后 DOM 提纲](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/explorer-hyaJv1/page-0002-dom.txt)、[控件](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/explorer-hyaJv1/page-0001-controls.json)。 |
| `REAL_ARIA_CAPTURE_VERIFIED` | [展开前](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/explorer-hyaJv1/page-0001-accessibility.json)、[展开后](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/explorer-hyaJv1/page-0002-accessibility.json)。 |
| `REAL_INTERACTION_VERIFIED` | [单次 native summary](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/interaction.json) 前 `false` 后 `true`，同 URL，且未提交表单。 |
| `REAL_SCREENSHOT_VERIFIED` | [展开前 PNG](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/explorer-hyaJv1/page-0001-screenshot.png)：1024×768 / 16,921 B，SHA-256 `3271f22d1e89bd8ea8bd2c3dc399084ab7dfc9e71acdcc17a9536061f556620b`；[展开后 PNG](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/explorer-hyaJv1/page-0002-screenshot.png)：1024×768 / 20,938 B，SHA-256 `4a184e05f60242177299e3c561f7cfce26fbb530a1406fbacde07f31edc13e03`。 |
| `EVIDENCE_CHAIN_VERIFIED` | 真截图 Buffer 经 adapter → advanced IPC → Manager → Explorer → Store；读回 [索引](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/explorer-hyaJv1/result.json) 与实际文件，PNG 解码/CRC/字节/SHA 与私有清单匹配，[实测验证记录](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/evidence-verified.json)。 |
| `PROCESS_TREE_CLEANUP_VERIFIED` | 仅针对三次会话已登记和可观察集合；每次 5 个身份（Runner/Browser/3 后代）确认 gone，2 组 empty，两个主进程零退出，无该次 runtime root。[正常](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/normal/host-cleanup.json)、[取消](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/cancel/host-cleanup.json)、[失败](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/failure/host-cleanup.json)。不是未知后代不存在的证明。 |
| `LEASE_RELEASE_VERIFIED` | 三次清理证据绑定 closing revision 8，经同 owner/世代的见证 CAS 才释放；最终[账本](../artifacts/b3-2026-11-30T12-48-58.326Z-54dc69/browser-leases.sqlite) 只读复查 0 活跃、3 世代。 |

**本轮测试分层：**[回归日志](../artifacts/b3-post-integration-regression.log) 共 119/119，112 项 Node（含模拟浏览器/PNG，另含真实 Node/IPC 进程、真实 SQLite 竞争和实际文件 I/O），7 项 Electron RunAsNode 的 Cordis/Typert 框架契约。另有系统 sandbox 负探针与 3 次真实 Chromium；这些不混入 119。没有 Desktop 安装态 E2E，未对真实 Chromium/DSH 注入强杀、崩溃或关闭超时。未授权启动下一里程碑。

## 历史：首次安全审查时的验收登记（保留）

总状态 **`B3_BLOCKED`**。B3-A 审查已执行，但没有满足可安全启动的前置条件；B3-B、B3-C 均未执行。没有生成真实浏览器证据。下面的名称是验收项，不表示已取得 `VERIFIED` 状态。

| 验收项 | 本轮状态 | 实际证据 / 尚缺 |
|---|---|---|
| `BROWSER_START_VERIFIED` | `NOT_RUN` | 24 个安装文件重哈希一致，**只**证明静态文件无漂移；没有 PID、运行版本或 Context 证据。 |
| `REAL_DOM_CAPTURE_VERIFIED` | `NOT_RUN` | 无真实页面、URL/Title、DOM 或控件证据。 |
| `REAL_ARIA_CAPTURE_VERIFIED` | `NOT_RUN` | 测试里的 ARIA 来自替身，不是本机浏览器的 AX。 |
| `REAL_INTERACTION_VERIFIED` | `NOT_RUN` | 实际本机 `<summary>` 点击 0 次；无前后状态。 |
| `REAL_SCREENSHOT_VERIFIED` | `NOT_RUN` | 没有真实 PNG；不使用合成文件代替。 |
| `EVIDENCE_CHAIN_VERIFIED` | `NOT_RUN`（真实链） | PNG 的解码/CRC/大小/SHA-256/索引在替身输入 + 真实文件 I/O 的非浏览器套件中通过；尚无真实截图可供验证。 |
| `PROCESS_TREE_CLEANUP_VERIFIED` | `BLOCKED` | [审查](33-b3-browser-runtime-safety.md) 证实依赖存在强制结束分支；组/树采样不足以覆盖脱组后代，真实临时根不具有完全核销证据。 |
| `LEASE_RELEASE_VERIFIED` | `NOT_RUN`（真实租约） | SQLite 和 revision CAS 合成回归通过，未取得真实浏览器 lease 或写入真实清理见证。 |

## 实际验证与保留物

- 本轮重跑 [监督、SQLite、IPC、adapter 与证据测试](../artifacts/b3-a-synthetic-verification.log)：**76/76**（含参数子项），0 失败、0 跳过。存在真实 SQLite/Node 进程及落盘 I/O，但浏览器操作均为替身；这是针对性复验，不把前一轮的 118 项称为本轮全量复跑。历史 [118 项日志](../artifacts/b2-p0-verification.log) 仍保留。
- 真正 Chromium：`executed=0, passed=0, failed=0`；没有实际浏览器版本、前后 DOM/ARIA/PNG、浏览器树或临时目录报告。完整空缺见 [B3-B/C 执行记录](34-b3-real-chromium-e2e.md)。未启动即没有新的孤儿进程、临时 profile 或浏览器租约需要本轮回收；这不是执行过整树退出校验。
- 未启动第二 Desktop、访问外部业务站点、打开个人 Chrome、安装/启用 Bundle、修改正式 Profile/PoseWear/Harness。现有 M1-A tarball 保持原状，不作为含 Explorer 的发布包。

**暂停点：**先决定并验证符合 CDP 和安全约束的受控启动方式。即便取得审批，仍须以证据重过 B3-A；不降级退出证明，不自动进入 B3-B/C 或 A 线。
