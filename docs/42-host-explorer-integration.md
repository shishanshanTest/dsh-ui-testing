# B5｜Host Explorer 集成

B5 把本地闭环接入 DSH 插件 Host，不复制浏览器引擎。现有 [Explorer](../packages/dsh-ui-testing/src/explorer/engine.js)、[Adapter](../packages/dsh-ui-testing/src/browser/playwright-adapter.js)、[Owned Runner](../packages/dsh-ui-testing/src/browser/owned-runner.js)、[Durable Manager](../packages/dsh-ui-testing/src/browser/durable-manager.js)、[Evidence](../packages/dsh-ui-testing/src/explorer/evidence.js) 和 [Designer](../packages/dsh-ui-testing/src/explorer/b4-design.js) 保持共同来源。B3 CLI 与 Host 共用抽出的 [启动器](../packages/dsh-ui-testing/src/browser/local-runtime.js)；[Host 执行器](../packages/dsh-ui-testing/src/host/fixture-runtime.js) 按 Host root 持有同一 Manager、一个持久 browser ledger，证据目录每次新建。Electron 与独立 Node 用有界 [JSON/PNG codec](../packages/dsh-ui-testing/src/browser/fixture-wire.js)，避免 V8 clone 版本不匹配。

[工作流服务](../packages/dsh-ui-testing/src/host/workflow.js)：单一 SQLite 管项目、Run、状态与最终图/设计/报告索引；浏览器账本仍只管理资源所有权，不另建第二个任务库。先 CAS 领取任务，再调用 Explorer；重复启动不重复执行。暂停排空并释放后可继续，继续执行开启新 generation 并从入口重新探索，不是页面状态断点恢复。取消必须等到可信清理；Host 失联只标 `cleanup-unconfirmed`，不自动重放或查 PID 杀进程。证据通过 run 记录中的索引、路径限制和 SHA-256 读回。

[Host 集成](../packages/dsh-ui-testing/src/host/service.js) 为现有 overview 添加可选 capability，接入同一业务对象的 Typert workflow 和 session allowlist Agent Tool。默认关闭，只有 Host 管理员明确配置本机作用域和私有根才开启。未改正式 Profile。

## 候选包与验证

[候选 `0.2.0-b5.0`](../artifacts/dsh-ui-testing-0.2.0-b5.0.tgz)，33 个文件 / 62,025 B；SHA-256 `b4a5b1bfe6052425e0c6fc193b191466219ca081f39268ff9c3602b5aefe4fed`，[完整文件清单](../artifacts/b5-bundle-files.json)。离线 `npm pack --offline --ignore-scripts`；只读逐成员校验与工作区一致。安装态的可选 peer/路径解析和启用仍待验收。保留未改旧 M1-A 候选。回归 [157/157](../artifacts/b5-regression.log)：150 Node（有替身/真实 SQLite、Node 进程），7 Electron 框架契约。浏览器独立计数见 [45](45-three-mode-workflow.md)。补验：直接从该 tarball 解包后的 Host 在真实 DSH ToolsService、Typert 与 Chromium 上通过四入口和 active cancel（[日志](../artifacts/b5-archive-real-verification.log)）；未安装到实际 Desktop。

## 安装验收准备（未执行）

先复核 [A 线备份与安全门](16-m1b-backup-and-install-preflight.md)，重新记录当前 Profile 字节哈希/库存；用新版候选、`enabled:false`、验证未加载，再另批启用。本机 `1.59.1` 是可选 peer，启用前必须核验安装态可解析，不装依赖或执行脚本来试错。准备 0700 私有目录（不在 DSH Home 内），由无凭据模板配置 `localFixtureWorkflow:{enabled:true,profileDirectory:<真实绝对Profile>,dataRoot:<私有绝对目录>,nodeExecutable:<已验证真实Node路径>}`。本机构建仍固定已验证的缓存及其哈希清单；其他主机需重做供应链/配置验收。调用者映射是该 Host 内的单所有者工作台，不是多租户隔离产品。

验证实际工作台导航、HMR/重启需要、Remote 跨页面及 Agent 注册；数据库清理失败停止；卸载走已批准回滚，保留证据。不得把本轮 RunAsNode 契约称作安装态 GUI。
