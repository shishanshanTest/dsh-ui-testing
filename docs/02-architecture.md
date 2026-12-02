# 技术架构

```text
Client (sidebar.panellist / main) -> Typert Remote ----┐
Agent (后续，M1 不注册) -> Tool -----------------------┤
                                      UiTestingService
                                      ├─ caller policy / run controller
                                      ├─ Browser Manager / Lease
                                      │  └─ supervisor -> Playwright Library -> owned Chromium
                                      └─ SQLite / Evidence Store
```

## DSH 边界

Bundle 配置只插入树外插件行；Host 入口注册服务、卸载先拒绝新工作再清理；Client lazy factory 使用宿主 React，按包名注册。源码工作区不借用 Harness checkout。M1-A 用手写同版 Typert descriptor 与原生 ESM，非 TS 生成器产物；外部生成不是当前实物。A 线有效计划为 [当前 Desktop 方案](15-m1b-same-desktop-development.md) 与 [备份预检](16-m1b-backup-and-install-preflight.md)，仍暂停；M1-A Remote 现有默认 Home 拒绝保留，不伪造 `sessionId`。V1 再把权限绑定 Workspace、Session/activation、project，不能从 JSON 声明信任身份。Remote 的生成、发布和注销使用已安装版的 Typert 接口；外部构建与授权链尚须验证（[兼容性](07-compatibility.md)）。

## 三模式共享架构（V1 目标，非现状）

模式在边界选择输入和优先级。`Source Intake → Requirement Model / 待确认问题 → Exploration Plan → 同一个 Explorer Engine + Evidence Store → System Model → Requirement Mapper / Difference Analyzer / Coverage Analyzer → Test Designer → 可选 Automation / Visual`。[工作流与模型](26-dual-mode-test-design.md) 定义统一资产，三模式运行同类权限、预算、状态机和审计轨迹。无需求模式共享 Requirement Model 但初始为空，不从页面自动写入权威规则；混合模式不覆盖冲突资料。

Host 服务是写入与授权权威；Runner 和浏览器只接收受限命令，不掌握审批；数据来源、观察、推断、裁决分别存档。未完成既有 Run/Evidence 事务与权限契约前不把本地 file store 宣称为已安装数据服务。

## M1 浏览器与资源所有权

Browser Manager 不使用 `ctx.browserUse`。由受监督子进程负责 Playwright Library；Host 只发送固定命令（启动 fixture、观察、唯一点击、结束），不执行页面提供的脚本。每次 Run 一个租约、一个新的独占浏览器进程和临时 Context，隔离后才考虑进程池。一条租约串行，M1 全 Profile 最多一个活动租约。必须能在测试中确认 owned 进程树退出、临时目录回收；Playwright `browser.close()` resolve 仅是第一个信号。如 Library 直接启动不返回足够所有权证据，改用同版 Playwright 受监督的 BrowserServer 路径后再验收，连接信息留在进程内。

启动前用 SQLite 事务写入排他占用与启动意图（generation、随机所有权标记、专属路径）；监督器补记进程身份。若 spawn 后身份未提交即崩溃，意图仍持有占用；重启时只在有可信、交叉验证的所有权信号后回收，否则保持闭锁。禁止用 PID、进程名或端口单独授权回收。

停止顺序：拒绝新动作 → abort 并排空 → 通过已验证 owned 句柄有界地正常关闭 → 确认退出并清理 → 绑定被证明的租约 revision 记账释放。B3 不实现从账本按 PID/端口强杀或接管孤儿；无法证明则闭锁。启动部分失败、取消与自然结束共用一个幂等清理流程。若不满足任何关闭确认，进入 `cleanup_unconfirmed`，阻止再分配，不杀未经确认的进程。重启先读租约账本；未知 PID/进程身份保持隔离，从不接管旧浏览器。Playwright/owned Chromium 退出、Fixture server 停止、临时目录与证据落盘分别记录。监督器通过父进程通信通道/生命期监控捕捉失联，停止后续动作并执行相同的有限回收；账本独立于服务装载与包文件。停用、移除或 Host 退出均按排水顺序，须实测 Loader 是否等待异步 disposer；若不等，受控监督器必须在服务注销后仍能负责清理，否则阻断 M1。停用不等于清理成功；未确认也不能销毁回收账本。

## 作用域与未来能力

- B3 只使用内容摘要已固定的本地 HTML fixture，由拦截器满足导航（不启动真实网站）；无任意目标、文件或 selector 输入。只允许显式合成导航，拒绝重定向、外部资源、代理与额外页面；真实无外联须有独立验证，不能靠拦截器声明。保留请求拒绝/放行摘要与进程清理证明。
- 在点击前持久化 intent（唯一 action token + lease generation）；每个 token 至多派发一次。成功须观察固定 fixture 独立点击计数等于 1、同 URL、状态从 collapsed 到 expanded。若事件可能触发但回执丢失，标 `action=unknown`，不重放或自动补发，并继续清理。
- M2：导航、重定向、资源请求与连接目标分别执行范围校验；在可证明的隔离做好前不扩大到非 fixture。探索按预算队列；SPA 状态签名随版本变化，哈希只能辅助匹配，原始观察不覆盖。
- M3：Runner 独立进程，Context 每次新建，不接 Explorer 的 Page 或 Cookie。生成/编辑的 JS 是不可信代码；单独进程不是安全沙箱。开放此功能之前应实证文件、网络及进程能力隔离；未通过只运行项目预置可信测试。
- M4：像素比较是独立引擎，绑定环境签名、遮罩版本及基线审批；不因失败自动更新期望。
