# UI Testing V1｜候选交付与实际验收

**交付状态：候选包和隔离运行已验证；尚未装入当前 Desktop，尚未调用真实模型。** 这是供本机 DeepSeek Harness Desktop `0.2.2-rc.5` 安装的独立插件，不是另外一个桌面应用。浏览器实测只用了合成页面。

## 交付物

- [dsh-ui-testing-0.3.0-v1.0.tgz](../artifacts/dsh-ui-testing-0.3.0-v1.0.tgz) · 2,592,839 字节，514 个归档成员 · SHA-256 `ad8c6c77b1ded80c32dc2663f86c5b0b5a2da78b645493b586a1dd482f23e7e3`。
- [归档清单和 SRI](../artifacts/v1-pack-manifest.json) · [配置和工作台使用说明](../packages/dsh-ui-testing/README.md) · [验收工装](../packages/dsh-ui-testing/scripts/b5-host-e2e.mjs) · [持续工作记录](WORKSTATE.md)。
- [隔离已有锁安装](../artifacts/v1-warm-install-evidence/summary.json)：原装管理器和 pnpm 11.28.5 在合成已有 lock、本地 tarball 和 `link:` 基线上离线保存了精确归档，安装但未启用。[514 个安装文件核对](../artifacts/v1-warm-install-evidence/installed-file-verification.json)；[故意错版恢复](../artifacts/v1-warm-install-evidence/rejection.json)实际触发 `install --frozen-lockfile`，回读旧 manifest、锁和受测依赖，全部复原。它不是正式依赖图，也未验正式 store。
- 保留原 [A2 候选](../artifacts/dsh-ui-testing-0.3.0-a2.0.tgz)；新包内无浏览器二进制、SQLite、执行证据、私有数据、安装脚本或模型凭据。私有 Playwright Core 和外部 Chromium 指纹机制继承 A2。不以候选包替代正式 Profile 锁与依赖的验证。

## 哪些实测已经完成

| 能力 | 证据 | 边界 |
|---|---|---|
| 共用 Explorer | [四种模式解包隔离 Host 回归](../artifacts/b5-host-VbUCDc/summary.json)：Explorer-only、Discovery、Requirement、Hybrid，真 Chromium、截图摘要读回、已登记浏览器取消 | 真实安装版 Cordis/Typert/Gateway，不是正式 Desktop 页面；三种设计用本地规则，不是模型结果 |
| 仅需求 | [解包验收](../artifacts/b5-host-T23L1f/summary.json#L2-L7)：无目标、未创建浏览器账本、0 条验证 | 候选本身可工作，模型未启用 |
| 安全目标 | [解包验收](../artifacts/b5-host-T23L1f/summary.json#L8-L13)：配置的本地 HTML 观察两页，未获准路径只记录、不访问；回环 HTTP 合成源仅收到 `GET /` | Host 预先配置，HTTP 仅数字 `127.0.0.1`，无真实业务、外网站点、登录、跳转或脚本 |
| Automation | [解包验收](../artifacts/b5-host-T23L1f/summary.json#L14-L50)：两次正例全部通过、一次故意预期不匹配被分类为差异；校验标题/DOM 证据读回、拒绝未索引文件；开始后取消，租约释放 | 仅两条版本化 fixture 用例；先审阅后创建，再单独启动，不自动执行 AI 生成用例 |
| Visual | [解包验收](../artifacts/b5-host-T23L1f/summary.json#L51-L66)：稳定复跑 0 变化像素，局部改色 38,303 变化像素；[差异 PNG](../artifacts/b5-host-T23L1f/data/visual-b77a535e18fb6a0e5f23a07bd5c534d5c6c83960897681a0f7a18029b98fd05a/comparison-0002/explorer-iDJ0Dl/page-0002-screenshot.png) SHA-256 读回一致、跨项目拒绝、两版分别确认 | 只基于同项目的已提交截图；差异不自动升级基线，未承诺字体指纹一致 |
| 停用回收 | [解包验收](../artifacts/b5-host-T23L1f/summary.json#L67-L72)：隔离 Host 活动 Runner 已登记时卸载插件 fiber，Run 持久化为 cancelled，租约释放 | 不是正式实时管理器停用，更不是正式 GUI 证明 |
| DSH AI 接口 | [安装版适配器合同](../artifacts/v1-provider-design-contract.log)：原装 DSH runtime、默认模型服务及 provider adapter，系统断网下验证合成响应 | 没有真实请求；模型生成内容永远待人工审查，不能变更确定性覆盖 |

回归共 **245** 项：[234 个 Node 回归](../artifacts/v1-node-regression.log#L236-L243)、[9 个安装版 Electron/Cordis/Typert 合同](../artifacts/v1-electron-regression.log)、[2 个安装版模型适配器合成合同](../artifacts/v1-provider-design-contract.log)。[归档 Chromium 执行日志](../artifacts/v1-archive-chromium.log)另计。组件合同验证了工作台输入、动作、状态和预览的逻辑，不代表当前 Desktop Renderer 已加载。

## 复跑合成案例

从仓库根执行；先装具备指纹清单所要求的外置 Chromium，使用已经下载且验证的私有 cache，不能换成私用 Chrome 或自带 profile。命令不会将插件装入正式 Profile。

```sh
ROOT=$(mktemp -d /private/tmp/dsh-ui-v1-archive.XXXXXXXX)
tar -xzf artifacts/dsh-ui-testing-0.3.0-v1.0.tgz -C "$ROOT"
APP='/Applications/DeepSeek Harness.app/Contents'
ELECTRON_RUN_AS_NODE=1 V1_SMOKE=1 \
  B5_BUNDLE_DIR="$ROOT/package" \
  DSH_INSTALL_DIR="$APP/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh" \
  B5_NODE_EXECUTABLE="$(node -p 'process.execPath')" \
  "$APP/MacOS/DeepSeek Harness" --no-global-search-paths \
  packages/dsh-ui-testing/scripts/b5-host-e2e.mjs
```

## 未验收的两项

1. **正式 Desktop 安装、保持启用及实际 Renderer。** 原装管理器可先保存禁用的包，再在运行中的 GUI Host 由官方管理器启用。现有正式 pnpm 安装树记录了用户主目录中的 v11 store；注入不同的私有 store 不兼容。未证明可用原来的 store 同时满足离线、禁脚本、依赖覆盖、非并发和不牵连现有插件，不能通过 force、重建、修改 metadata 或另启动 GUI 绕过。启用还需要明确的工作流 opt-in，只有裸包的侧栏与拒绝不足以验收。真实 Renderer 需要当前认证窗口合法验证；不读会话令牌、不自行刷新或重启。
2. **真实 DSH 模型三模式。** 用单独的 Anthropic 或 OpenAI 测试 key，经启动环境注入 `DSH_UI_TEST_V1_API_KEY`；另设 `DSH_UI_TEST_V1_PROVIDER`、`DSH_UI_TEST_V1_MODEL`，把同一命令的 `V1_SMOKE=1` 换成 `V1_PROVIDER_SMOKE=1`。工装只发送三个合成任务，一个模式一次，不复制桌面凭据。记录仅为模型标识、事件统计及安全的 JSON 校验结果；不在聊天、文档或证据中放 key。使用单独测试 key 时可以在隔离 Host 完成此项，仍不等于验证正式 Desktop 选中的账户。
