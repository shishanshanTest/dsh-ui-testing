# B5｜Remote 安全契约

## 边界与权限

保留 [overview](../packages/dsh-ui-testing/src/shared/remote.js)，新增 `uiTestingWorkflow/workflow`。严格解析 op/字段及大小，严禁请求提供权限、owner、文件系统路径。服务默认不启用；启用的作用域由可信 Host 配置和实际 Profile 路径绑定，不从请求接受。原 M1-A 隔离门禁仍生效；新 B5 专属 opt-in 独立控制 capability。Host 管理员须了解当前授权是**本机 Host 所有者群体**，不是按浏览器窗口或独立用户隔离。

| 能力 | op | 校验 |
|---|---|---|
| 项目/状态查询 | listProjects, listRuns, status, graph, pageDetail | 身份许可 ∩ SQLite 项目所有权/Run 归属 |
| 创建/执行 | createProject, createRun, startRun, resumeRun | 独立 op 权限、已获准目标、CAS 与资源租约 |
| 暂停/取消 | pauseRun, cancelRun | 独立 op 权限、Run 所有权、持久停止意图及排空 |
| 证据 | evidence | 独立权限、所有权、只读索引中唯一白名单文件、大小/hash 复核；Agent 不授予 |
| 候选与导出 | design, report | 独立许可、所有者、仅按 Run 读取 |

[身份适配器](../packages/dsh-ui-testing/src/host/actors.js)：Browser Peer 必须是 DSH 已认证浏览器的**同一个对象**，还需 owner principal 且未失效。已安装 rc.5 的 [Connection:128–137](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-connection/src/rpc-host.ts#L128-L137>) 将同一 Host 的浏览器请求给共享 Peer，不承诺按窗口分配安全身份。非 Browser 的 owner Peer 仍拒绝。Agent Tool 要求 `exec.agent` 与 live registry 精确对象相同且 Session ID 被管理员批准，使用自己的独立所有权分区，不借用 UI 项目。Agent 工具是约束操作集，不提供 Shell、任意文件、浏览器实例或 CDP。读取到的合成页面数据仍作为数据。

仅接受 `fixture://library/`，拒绝外部域名/地址、任意 loopback 端口、`file:`、用户选择的本机路径；内部从服务端固定包内 HTML 入口打开自建数字回环 origin，仅接受 token 请求，禁止 POST/重定向/SW/外部请求；Runner 仍受 B3 外层网络限制。Client 输入需求只接受粘贴文本，未交付路径导入。工作台证据和报告仅通过 Host 查询读回，不承诺适用外站安全策略。

测试： [输入与身份单元](../packages/dsh-ui-testing/tests/b5-boundary.test.mjs)、[任务权限与所有权](../packages/dsh-ui-testing/tests/b5-workflow.test.mjs)、[真实 Gateway 路径](../packages/dsh-ui-testing/scripts/b5-host-e2e.mjs)。最后者使用安装版 ToolsService 和 Gateway，以 RunAsNode 和合成 Peer/Agent 条件复验（[候选归档日志](../artifacts/b5-archive-real-verification.log)），没有宣称 Desktop 实际安装态准入已验收。
