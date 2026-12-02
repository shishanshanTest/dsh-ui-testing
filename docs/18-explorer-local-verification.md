# Explorer 本地开发：验证方式

不启动 Desktop、无需安装依赖的本地测试（从项目根执行）：

```sh
node --test packages/dsh-ui-testing/tests/browser-manager.test.mjs \
  packages/dsh-ui-testing/tests/playwright-adapter.test.mjs \
  packages/dsh-ui-testing/tests/explorer.test.mjs \
  packages/dsh-ui-testing/tests/explorer-fixture.test.mjs
```

## 模块边界

- [`BrowserManager`](../packages/dsh-ui-testing/src/browser/manager.js)：`acquire({signal})` 返回临时 `BrowserLease`（`id` / `observe(url,{signal})` / `release()`）。同一 manager 排他；中止不会误释放；仅 adapter 的显式关闭确认可释放，失败或超时保持闭锁。内存状态不是跨重启账本。
- [`createPlaywrightAdapter`](../packages/dsh-ui-testing/src/browser/playwright-adapter.js)：接收 `{chromium, fixturePages: Map<URL, HTML>}`，由 `launchServer` 和独立 Context 承载。静态样本由路由在浏览器内满足请求，不连接一个实际 HTTP 站点。禁止外部 URL、用户脚本执行入口、点击、表单提交、个人 Chrome 连接；固定页面侧代码只处理合成样本的 DOM 与表单值遮蔽。源码调用 Playwright 的 ARIA 与 PNG API，但本轮只检验替身边界，不能据此保证真实环境无外联或完整进程树清理。
- [`explore`](../packages/dsh-ui-testing/src/explorer/engine.js)：限定同源和明确 URL 列表，按有界 BFS 产出独立页面、共享状态指纹和发现的链接边；边不代表目标已成功观察。调用方提供单次 evidence store，结束前确认释放租约；同时失败时保留两个原因。
- [`createEvidenceStore`](../packages/dsh-ui-testing/src/explorer/evidence.js)：将 DOM、ARIA、控件、PNG 与 SHA-256 等元数据写入已有的可信私有根内；成功清理后另记录 `result.json` 导航图与证据索引。尚无 SQLite、长期持久性承诺或业务数据脱敏保证。
- [首页 fixture](../packages/dsh-ui-testing/tests/fixtures/explorer/index.html) 和 [详情 fixture](../packages/dsh-ui-testing/tests/fixtures/explorer/details.html) 是合成数据。[文件样本集成测试](../packages/dsh-ui-testing/tests/explorer-fixture.test.mjs) 真实读取 HTML 和操作证据磁盘文件；使用替身观察者与合成 PNG，不证明 Chromium 可启动或截图有效。

## 本轮结果

[完整日志](../artifacts/explorer-core-verification.log)：B 线 38 项（Manager 10、Playwright 替身 10、Explorer/证据 17、HTML fixture 文件集成 1）；原 M1-A Node 7 项与安装版框架进程内契约 7 项也通过，合计 52 项、0 失败。没有 Desktop E2E、真实浏览器截图或 Trace。本轮没有 Git 提交（目录不是 Git 仓库）。原候选包哈希不变，包内 11 个源文件与当前对应文件一致；没有安装、启用或写 Profile，既有 Profile 漂移单列于 [A/B 计划](17-explorer-core-dual-track.md)。

真实运行门禁与 Desktop 安装线见 [A/B 计划](17-explorer-core-dual-track.md)。不使用当前业务 GUI、远程调试端口或个人 Chrome。
