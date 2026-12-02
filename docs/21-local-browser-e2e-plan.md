# B3｜本地真实 Chromium Fixture E2E 计划（未执行）

## 执行门禁

1. 先批准 [B2 官方组件下载及私有缓存](20-chromium-compatibility.md)，安装后核验路径、版本、来源和摘要；下载不等于批准运行。
2. 获准开发真实 runner 接线：以项目内固定入口启动独立测试 runner，使用 [持久租约与归属检查](19-browser-lease-durability.md)；验证固定浏览器路径、临时根受控、进程组/树监督、退出与产物证明。不能只看 Playwright `close` 或端口是否空闲。A 线安装并非 B3 前置。
3. 另获真实 launch / 本地探测及**唯一合成安全点击**授权。运行固定 fixture，不允许任意 URL、任意选择器执行、用户脚本、业务站点或个人 Chrome。网络范围默认不出本地，只允许 fixture 路由；Playwright 拦截只是应用级边界，真实零外联须用独立证据确认。不得接入 DSH Inspector 或当前业务 GUI。

## 样本与机制设计

重用现有 [首页](../packages/dsh-ui-testing/tests/fixtures/explorer/index.html) 和 [详情页](../packages/dsh-ui-testing/tests/fixtures/explorer/details.html) 的导航、输入框、按钮和表单，加一个**专用 E2E 固定样本**，用 HTML 原生 `<details><summary>` 切换状态。无需开启 JavaScript；既有 Explorer 适配器仍无通用 click API。E2E 单独的受限 runner 只允许在确切样本 URL 定位唯一 `summary`、断言初始关闭、执行一次原生展开，不执行 form submit、不发送任何修改请求。后续若要经插件暴露该能力，另行设计授权。点击意图落盘后才派发；回执未知永久标记未知，不自动重放；只记录合成页面计数或单次调用与状态的证据，不把观察到的最终状态单独当作次数证明。

## 验收矩阵

| ID | 操作与可判定证据 |
|---|---|
| R01 启动与导航 | 同版二进制在独立 runner 启动，建立新 Browser Context。持久账本先于 spawn；记录 Host、runner、Chromium 的 PID/启动时间/路径/归属。只导航两个显式本地合成页面；验证 URL、Title、双向导航关系与零外联证据。 |
| R02 DOM / AX | 样本 `UI Testing Fixture`；读 DOM 中已知 heading/表单，Playwright ARIA snapshot 含可访问名称。识别 `Show details` 按钮、`Sample input` 输入框与 `Demo form` 表单；校验不记录值。 |
| R03 状态变化 | 点击前 DOM/ARIA/PNG，`details.open=false`；仅执行一次 `summary` 原生展开，`open=true`、URL 不变，采点击后 DOM/ARIA/PNG；状态 SHA-256 不同。3xx、POST、非 fixture 或许可外动作被拒绝且不触网。 |
| R04 文件证据 | 四类证据逐项校验类型、大小、PNG framing、SHA-256；独立记录浏览器版本、两个状态、故障信息和证据索引。只有资源释放已确认才生成最终结果；断电/部分文件不算完成。 |
| R05 清理与排他 | 通过 runner 关闭，不依赖裸 PID 信号；实证已登记的进程/组、隔离临时根消失才持久作证并释放。另一进程在清理前不能获取租约。重复释放不重复关浏览器。两个独立 Context 用合成数据验证不共享。 |
| R06 故障 | 正常路径之外，以受控合成流程测中断/启动异常、浏览器崩溃、runner 异常和关闭超时；出现已登记孤儿或身份不一致，记录保留、拒绝新租约，不误伤对照进程。若不能安全注入某分支，标 `BLOCKED` 而非跳过计通过。 |

## 结果统计与产品方向

`PASS_UNIT`、`PASS_SYNTHETIC_PROCESS` 与 `PASS_REAL_CHROMIUM` 分开统计。本轮真实 Chromium **0 次**，以上全部 `NOT_RUN`。后续验收报告单列：版本/二进制指纹、fixture 内容摘要、浏览器启动和结束时间、结果 JSON、PNG、泄漏检查与必要日志（不输出凭据）；M1-A 旧 11 文件 tarball 绝不能代称包含 Explorer 的新包。

完成真实 Chromium 验证后，再做 **Web System Explorer**：在用户明确授权的提测环境，由 URL 开始发现页面、模块与组件；分层建模交互、状态和网络接口，把观察证据与推断区分，产出可审核系统地图。测试用例/自动化脚本生成是可选输出，不是 Explorer 的前置或主要目标。开放业务环境前另定义授权 URL/深度/网络范围、写动作控制、隐私和证据生命周期；本轮不实现、不访问用户提到的示例站点。
