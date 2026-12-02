# B3-A｜真实浏览器启动前安全审查

## 本轮补记：修订边界下放行本地三条验证

上次的 `B3_A_BLOCKED` 仍是旧约束下的历史结论。用户后来明确允许本次自有 Playwright pipe/控制连接及其拥有目标的兜底，回收证明限定已登记成员、可见子树、相应组及本次专属临时目录。此授权不涉及外站、个人浏览器或其它 Desktop/Host。

- [验收入口](../packages/dsh-ui-testing/scripts/b3-real-fixture.mjs) 校验 24 个已批准缓存文件，借助 SQLite 先提交启动意图，然后 fork/exec 固定 runner；通过 [Owned Runner](../packages/dsh-ui-testing/src/browser/owned-runner.js) 用 `leaseId` 和内核身份登记。IPC 用 advanced 序列化保持截图字节。浏览器仍由 Playwright `launchServer` 直接创建，控制端点必须匹配 runner 指定的回环端口，并且只连接自己的随机认证端点。未附加现有浏览器。
- [回环策略](../packages/dsh-ui-testing/src/browser/b3-fixture-contract.js) 限制 runner 及其子进程只使用 `localhost:41797` 的控制端口；[Node 负探针](../artifacts/b3-network-policy-probe.log) 对其它回环端口和保留用途的 `192.0.2.1:443` 均由系统返回 `EPERM`，本地控制 socket 实际连通。Fixture URL 不是监听中的业务服务，由 adapter 静态 fulfill；禁止回退到网络、隐藏外联、POST 或访问真实站点。对专用合成 fixture 使用继承的 macOS 外层网络 sandbox，不叠加 Chromium 内建 sandbox（本机独立纯 Node/系统工具测试显示嵌套 sandbox_apply 被拒绝）；此配置禁止推广为处理不受信任网页的方案，也不是全能文件/进程沙箱。
- [Runner entry](../packages/dsh-ui-testing/scripts/b3-owned-runner.mjs) 以 lease UUID 绑定私有 HOME/TMP，退出后用 `rmdir` 仅删除自有空根，证据和日志在另一个目录。异常或身份冲突不自动删持久锁。 [adapter](../packages/dsh-ui-testing/src/browser/playwright-adapter.js) 排空活跃路由和在途任务，按 Context→连接→自有 BrowserServer 关闭；真实路径允许已授权的 Playwright owned fallback，但仍需外层核验，不把信号/PID/端口本身当见证。实际三次浏览器退出全部 `code=0, signal=null`，未观测到强制结束。核验前后通过 [持久 Manager](../packages/dsh-ui-testing/src/browser/durable-manager.js) 的世代/revision CAS，未改写账本恢复规则。
- 边界：证据覆盖本次登记 runner/browser、可见的 3 个相关后代和两个进程组，以及本次私有运行目录。不能说明任意未知脱组后代不存在；本轮没有出现已知残留、身份冲突、失败或超时。受控观察失败不是浏览器崩溃；未对真实 Chromium 做强杀、超时或中途杀 Host 的故障注入。见[实际结果](34-b3-real-chromium-e2e.md)与[验收登记](35-b3-evidence-and-cleanup-report.md)。

## 历史：旧约束下的 B3-A 结论（保留）

**结论 `B3_A_BLOCKED`（不启动 B3-B）。** 授权仅为私有 Chromium、本机合成 fixture，且以安全审查通过为前提；本轮没有启动 Chromium、连接 CDP/个人 Chrome、执行版本命令、访问业务网络或修改 Desktop/Profile。对 [私有缓存 24 个文件](../artifacts/chromium-1217-static-files.json) 逐一复算 SHA-256 与长度，全部吻合；[监督相关测试](../artifacts/b3-a-synthetic-verification.log) 76/76，0 失败，使用替身、临时 SQLite 和合成 Node 进程，不是 Chromium。安装元数据为 Playwright 1.59.1、macOS arm64 Headless Shell 147.0.7727.15 / revision 1217；运行版本未测。

## 十项门禁

| 项 | 真实源码证据和判定 |
|---|---|
| 1. `BrowserServer.close()` | 安装的 [BrowserServerImpl:85–100](</Users/shishanshan/node_modules/playwright-core/lib/browserServerImpl.js#L85-L100>)：先启动浏览器再开放 Playwright 协议 listener、返回 server；`close()` 委托 `browserProcess.close()`。此承诺不是整树退出证明。 |
| 2. 内部强制终止 | [browserType:218–251](</Users/shishanshan/node_modules/playwright-core/lib/server/browserType.js#L218-L251>) 的 `closeOrKill` 在正常关闭异常/超时执行 `kill()`；[启动失败分支:266–275](</Users/shishanshan/node_modules/playwright-core/lib/server/browserType.js#L266-L275>) 同样走此路径。[processLauncher:173–205](</Users/shishanshan/node_modules/playwright-core/lib/server/utils/processLauncher.js#L173-L205>) 还可能在底层关闭异常或重复关闭时对进程组发 SIGKILL。adapter 不显式调用 `kill()` 并不能消除这些路径；外部 Promise deadline 也不能撤销已派发操作。**阻断。** |
| 3. Runner 父子关系 | 安装 [processLauncher:105–118](</Users/shishanshan/node_modules/playwright-core/lib/server/utils/processLauncher.js#L105-L118>) 在 macOS 直接创建 detached 浏览器进程；如果把 Playwright 实际放进受控 runner，则预期是 Host → runner → Chromium，不能以源码预期当作实际观察。[DurableManager:80–103](../packages/dsh-ui-testing/src/browser/durable-manager.js#L80-L103) 校验同 UID、父身份、内核路径、PGID、自有记录。现有 [owned-runner fixture](../packages/dsh-ui-testing/tests/fixtures/lease-runner.mjs) 是合成进程，未发现生产 bootstrap 把它与真实 adapter、data root 接通；adapter 仅提供观察/关闭。**实际拓扑未知。** |
| 4. 进程组监督 | `detached` 意味组 leader，不等于资源容器；[process-supervisor:145–156、196–215](../packages/dsh-ui-testing/src/browser/process-supervisor.js#L145-L156) 的 macOS 内核探针和组查询是时点采样、非原子；只能用可信身份核验已知集合、发现可见子树及数值组占用。 |
| 5. 脱组/重挂靠 | 同一 [探针契约:150–156](../packages/dsh-ui-testing/src/browser/process-supervisor.js#L150-L156) 明确无法追溯两次采样之间重新归属且脱组的后代。没有证据声明本版 Chromium 一定脱组，也没有证据证明它不可能。**不能证明完备，阻断。** |
| 6. 取消与排水 | [owned-runner:163–230](../packages/dsh-ui-testing/src/browser/owned-runner.js#L163-L230) 拒绝新工作，按 ID 取消并等待 hook；[adapter:147–178](../packages/dsh-ui-testing/src/browser/playwright-adapter.js#L147-L178) 等待实际派发 promise，然后 Context→连接→BrowserServer。合成测试通过；真实协议监听器、路由回调与浏览器后代的排空未验证，超时不能冒充已停止。 |
| 7. 整树退出证明 | [DurableManager:122–138](../packages/dsh-ui-testing/src/browser/durable-manager.js#L122-L138) 所有者校验覆盖已登记的进程/组，并要求拥有产物证明；与第 5 项相同，主进程/已知 PID 消失和组空都不能覆盖未登记后代。**阻断。** |
| 8. 私有临时根 | Playwright [processLauncher:119–126、154–161](</Users/shishanshan/node_modules/playwright-core/lib/server/utils/processLauncher.js#L119-L126>) 的清理会记录单目录删除错误，但正常退出回调仍可结束。当前 adapter 没有接好按租约登记、拥有和只在安全时移除的全部 profile/temp 项；已校验浏览器缓存是安装物，不是临时目录。**阻断。** |
| 9. Lease Version | [DurableManager:61–71、122–138](../packages/dsh-ui-testing/src/browser/durable-manager.js#L61-L71) 只使用被核验的快照及下一 revision 的见证释放；[回归](../packages/dsh-ui-testing/tests/durable-manager.test.mjs) 实证版本/owner 发生变化不继承见证。非浏览器契约通过；没有真实运行生成的清理见证。 |
| 10. 清理不明闭锁 | [Manager:134–165](../packages/dsh-ui-testing/src/browser/manager.js#L134-L165) 超时/失败后保留 `cleanup-unconfirmed`；[DurableManager:151–171](../packages/dsh-ui-testing/src/browser/durable-manager.js#L151-L171) 重启只在可信见证加已知成员核验下释放。替身与 SQLite 测试通过，未初始化或修改真实浏览器租约。 |

## 直接拥有 Chromium 的候选：仅研发方向，不放行

- `chromium.launch()` / `launchPersistentContext()`：同一个 Playwright `_launchProcess`/`closeOrKill`，只是跳过外层 Playwright listener，不解决强制终止、完整进程集合或临时目录证明。`handleSIGINT/SIGTERM/SIGHUP:false` 不能禁用 `closeOrKill` 或子进程启动错误路径，不采用。
- 独立 runner 直接拥有预先核验的绝对二进制、专属数据根和进程句柄，先持久化启动意图，使用不会退化为按 PID/组强杀的 cooperative shutdown，并在完整可归属集合终止后释放：可作为所有权设计方向，**尚无完整隔离或受支持的无 CDP Playwright 控制接线**。当前安装 [Chromium 默认参数:263–274](</Users/shishanshan/node_modules/playwright-core/lib/server/chromium/chromium.js#L263-L274>) 的内部控制默认是 Chromium 调试管道；[外部 Chromium 接入:74–132](</Users/shishanshan/node_modules/playwright-core/lib/server/chromium/chromium.js#L74-L132>) 暴露 CDP/调试 transport 的实现。管道不是 WebSocket 端口，但仍是 Chromium 调试协议；不把独立进程/CDP 或私有管道桥解释成本轮“不得连接 CDP”的例外。Playwright 公共 `connect` 所用的是 Playwright 服务端协议，不能直接接入裸浏览器代替这个所有权层。未验证的新控制方式不得运行。
- 恢复评审的前置条件：审查启动、异常、停止全路径（包括依赖内部 fallback），有清晰且不越界的控制方案、可追踪且能覆盖脱组后代的进程约束、可证私有目录清单、独立出站阻断/证据、与被核验 Lease Version 绑定的清理见证。还需要实际 runner/二进制 IPC 组合和弱点负例先用合成进程验证。任何权限变化、放宽本轮 CDP 禁令或变更运行环境必须另行确认；不得默认采用。没有批准且可行的替代方案，不进行“先启动一次看看”。
