# P0-02｜Runner 取消、排水与闭锁

本轮只验证合成 Node 子进程与 Playwright 替身；未启动浏览器、连 CDP、在浏览器打开 HTML、下载或安装。浏览器不可重新分配，除非持久租约层对同一份经核验的租约版本写入见证并释放。Runner、adapter、IPC 一律不读账本找 PID/端口终止进程，不解锁、不接管或重放。

## 契约

- Launcher 会话从 `active` 开始。观察只允许一项在途；调用方取消会立即拒绝其本地等待，并向同一专用 IPC 对端发送带原请求 ID 的 `cancel`。远端 `observe(payload, { signal })` 收到可观察的 abort，双方不再接受观察（`cancelling`）。挂起的底层调用不因等待拒绝而算结束。握手截止涵盖 runner/browser 身份准入，也向准入回调传递 `{ signal }`；回调在写入前必须重新检查该信号。
- `close()` 同步拒绝新工作（`draining`），重复调用不重复做清理；父 IPC 失联复用同一远端 drain。先停止派发、abort 当前 hook 并等它实际结束，再执行关闭。Adapter 单独跟踪底层 Playwright promise，包括可能晚到的启动句柄，按 context → browser connection → owned BrowserServer 顺序关闭；用前一项实际完成作为下一项的前置，不用新的关闭请求去中断仍在途的调用。清理 hook 再核验所属产物，未完成不可回报 `artifactsGone:true`。
- Runner 父端在其期限内同时看到肯定的产物回执和**所持有的** IPC 子进程零退出，才进入 `closed` 并返回 `confirmed:true`。握手失败会断开所持 IPC，远端仍尽力在界内做同样的清理；父端不将其视为可释放证据。清理/等待超时、产物不明或退出无法确认进入 `cleanup-unconfirmed`：不把迟到的结果升级为证明，不开始后续步骤，不重试。超时承诺的是有界等待，不代表不合作的资源停止；此时持久所有权必须继续闭锁。
- Adapter 的单个进程退出状态不是整棵树、进程组或私有临时目录的证据。`killed` 标志、强杀信号、断开连接与 `close()` resolve 单独均不能作证。持久账本/版本 CAS 仍由 Manager 管理。

## B3 尚需证明

1. 经单独授权接线实际固定 bootstrap：固定二进制与哈希、lease 与私有数据根，验证实际进程/树/组身份，以及 Context、BrowserServer、私有目录和其它产物的消失。真实 Playwright `BrowserServer.close()` 并非纯粹 cooperative：已安装版本的 [browserServerImpl.js:91](</Users/shishanshan/node_modules/playwright-core/lib/browserServerImpl.js#L91>) 下调 [browserType.js:233–251](</Users/shishanshan/node_modules/playwright-core/lib/server/browserType.js#L233-L251>) 的 `closeOrKill`，可退化为内部 kill。等待超时不撤销这条内部路径。不能用本轮替身合格来授权运行当前 backend；B3 需选择并核验只通过受控、归属可证明且不退化为 PID/端口强杀的机制，然后验证真实清理与故障隔离。
2. 实证真实 fixture 的浏览器/进程/产物链、PNG IPC 与 round-trip、Context 隔离、独立网络出口证据、实际中断和父失联、启动/关闭异常、进程树逃逸及外部无关进程不受影响。回执或退出不明时记录 `BLOCKED` 并保留账本。
3. 按 [B3 验收](21-local-browser-e2e-plan.md)分开记录合成与真实结果；不把合成计入真实门禁，也不代替旧版 Desktop 验收。
