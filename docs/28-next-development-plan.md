# UI Testing 下一阶段实施计划（待授权）

> **For agentic workers:** use test-driven-development plus the approved execution method. No item below authorizes execution by itself.

**目标：**先证明同版受监督本地 Chromium，可观察、可收尾，再构建三模式共用的 Explorer 与资产分析。**架构：**沿用 B1、Explorer 与 Evidence，Runner 接线不改写生命周期权威；A 线独立。**技术基线：**当前 macOS arm64、Node 24、Playwright 1.59.1 / Chromium rev 1217。**规格：**[审计](25-current-implementation-audit.md) · [三模式](26-dual-mode-test-design.md) · [矩阵](27-mode-acceptance-matrix.md)。

## 执行与阶段检查

开始前逐任务记录：PRD ID、服务模式、复用 vs 重复、变更文件、依赖、测试、M1-A/B1 影响。完成时记录：实际变更、实际执行、Mock 与真 E2E 数、设计偏差、债务、目标偏移；发现范围或契约偏移即停该任务、保留正确代码、提出修订。不得删除旧测试，不自动批准高风险动作，不把观察当需求。

上轮为工程审计与架构纠偏（88 项非浏览器复跑）。本轮 B2 和三项 P0 已交付，见 [下载](32-chromium-download-verification.md)、[fencing](29-lease-fencing-fix.md)、[排水](30-runner-drain-and-cleanup.md)、[证据](31-png-evidence-integrity.md)；总计 118 项非浏览器通过，真实 E2E 0。三模式（XMD-001、REQ-001–003、DSC-001–003、HYB-001–002）不变；不新增 npm 依赖、不安装 Bundle 或改 Profile。

## P0：审计 → 模式纠偏 → B2 申请 → B3 Runner/E2E

### B2：已批准并静态核验（下表保留申请基线）

| 项目 | 待批准值 |
|---|---|
| Playwright 来源与版本 | 本机已有 [Playwright manifest](</Users/shishanshan/node_modules/playwright/package.json>) 与 [playwright-core manifest](</Users/shishanshan/node_modules/playwright-core/package.json>) 均 `1.59.1`；[browsers.json](</Users/shishanshan/node_modules/playwright-core/browsers.json>) 与本轮 `install --dry-run --only-shell chromium` 均为 macOS arm64 Headless Shell `147.0.7727.15`、revision `1217`，外加 FFmpeg `1011`。未在默认缓存发现两个 `1217` 目录。不修改项目依赖或共享缓存。 |
| 官网归档与本轮只读 HEAD | Headless Shell [Playwright CDN](https://cdn.playwright.dev/builds/cft/147.0.7727.15/mac-arm64/chrome-headless-shell-mac-arm64.zip) → [Google CfT](https://storage.googleapis.com/chrome-for-testing-public/147.0.7727.15/mac-arm64/chrome-headless-shell-mac-arm64.zip)，96,491,915 B；终点 200，MD5 `+bzUsfZ2wgIyqSu7gL9Oiw==`、CRC32C `0Fs52w==`。FFmpeg [Playwright CDN](https://cdn.playwright.dev/dbazure/download/playwright/builds/ffmpeg/1011/ffmpeg-mac-arm64.zip) → [Microsoft](https://playwright.download.prss.microsoft.com/dbazure/download/playwright/builds/ffmpeg/1011/ffmpeg-mac-arm64.zip)，1,097,141 B、终点 200。总计 **97,589,056 B / 93.07 MiB**，建议留 ≥1 GiB。CDN HEAD 本轮遇一次 TLS 失败，官方终点复核正常；不关闭 TLS、不改镜像。 |
| 拟目标目录（尚未创建） | `/Users/shishanshan/Library/Caches/dsh-ui-testing-playwright-1.59.1/`，独立 0700，预检真实路径、所有权、容量及不存在共享链接。安装落到 `chromium_headless_shell-1217` 与 `ffmpeg-1011` 子目录。不写正式 Profile 或共享 `ms-playwright`。 |
| 命令（仅申请，未执行） | `PLAYWRIGHT_BROWSERS_PATH=/Users/shishanshan/Library/Caches/dsh-ui-testing-playwright-1.59.1 node /Users/shishanshan/node_modules/playwright/cli.js install --only-shell chromium`；不会用 `npx` 或 `--with-deps`，不授权装 npm 包，不允许退回系统 Chrome、完整浏览器或外部自选地址。 |
| 下载后不启动的检查 | 同一环境复核 CLI 清单/预期 revision、安装完成标记、架构（arm64）、可执行 realpath/权限、文件 SHA-256 与签名状态；完整 app 才用相应深校验，shell 按可得签名证据处理，不能验证来源时先停。已知 CRC/MD5 不是强签名；实地 hash 是变化基线，不等于证明真实性，没有独立强摘要就标未知。 |
| 风险与限制 | 网络访问官方 CDN/允许的 Google/Microsoft 终点，解压写盘、执行 Playwright 下载器及其解压逻辑、原生 Shell/FFmpeg、潜在代理错误、缓存垃圾回收与空间。拒绝非预期重定向或候选漂移；失败先报告。下载批准不授权 launch、连接浏览器、B3 点击或 A 线安装。 |

### B3：Runner、组合契约与真实运行，分别把关

**ID：** EXP-003/006/008/009、XMD-001，三模式共用能力。复用现有 Browser Manager、lease store、IPC、adapter、Explorer 和 Evidence。拟修改 `src/browser/{durable-manager,lease-store,owned-runner,playwright-adapter}.js` 及相应现有测试；新增固定 runner bootstrap 与独立 B3 fixture/E2E 文件。项目是否需锁依赖/新增 dev 工具须在批准前查明；不把用户级 Playwright 假装为发布依赖。A 线 M1-A Host、Client、Remote 及旧包不动。

- [x] **P0 非浏览器修复**：按证明快照 CAS、合成 IPC 排水/超时、同一 Buffer 的证据组合与读回校验。详见 29–31；这不是实际 Chromium 路径验证。
- [x] **真实 runner 接线及启动前复核（本地 fixture 专用）**：在用户修订允许自有 Playwright 内部通信与 owned fallback 后接线；回收限定已登记/可观察集合。见 [B3-A](33-b3-browser-runtime-safety.md)。
- [x] **本轮已授权的真实启动与唯一点击**：合成 fixture，采集 DOM/ARIA/PNG，唯一原生 `<summary>` 切换，真实截图链读回验证；无业务外联。
- [x] **本轮约定的清理验收**：正常、主动取消、受控观察失败均真实执行并核验目录、身份、进程组与租约。真实 Chromium 强杀、崩溃、Host 崩溃或关闭超时未执行，不扩大声明。见 [34](34-b3-real-chromium-e2e.md)、[35](35-b3-evidence-and-cleanup-report.md)。

## P1：B4 自动发现与三模式融合（B3 真实门禁通过后）

1. **入口自动发现与状态图**（DSC-001/002、REQ-002、XMD-001）：扩展现有 `src/explorer/engine.js` 和受控 adapter，不另起浏览器。入口派生菜单/路由/页面及候选动作，发现与授权分离；统一版本化页面/状态/导航边、网络观察、未探索原因和证据。探索守预算，暂停/取消/恢复不重放不明动作。先在标注 fixture 验收 DSC-A1/A2；业务环境/低风险交互另审范围。
2. **分析与三模式共用规划**（REQ-001–003、DSC-003、HYB-001/002、XMD-001）：先以合成材料验证 Source Intake 和 Requirement/System Model，逐步加真实授权格式；再做 Mapper、Coverage、Difference、Workflow 与 Test Designer。按[矩阵](27-mode-acceptance-matrix.md)用同引擎验证三模式，采冻结分母、时间/角色差异、原文与证据；无 PRD 不造断言，冲突部分阻断。先干跑模型组合，后真机。
3. 评估新版发布闭包：独立新版本、Browser/Explorer 源码、固定依赖、runner bootstrap、证据和 scope 策略全部验收，生成新 tarball 与 SHA。旧 11 文件候选只留历史。**A 线不纳入 B**：当前授权前不重采写入、备份、安装、启用、重启；适用流程见[备份预检](16-m1b-backup-and-install-preflight.md)。

### B4 最小本地切片（已实测；不等于本节全部 P1）

从项目根执行 `node packages/dsh-ui-testing/scripts/b4-local-explorer.mjs explorer-only`。可替换为 `discovery`、`requirement` 或 `hybrid`。后两种读取 [完整](../packages/dsh-ui-testing/tests/fixtures/b4-site/requirements.md) 或 [部分](../packages/dsh-ui-testing/tests/fixtures/b4-site/partial.md) 合成需求。格式为 `REQ-1: /path contains "literal"` 或 `not-contains`；比较已采集 DOM，不将该结论当作完整业务验证。`explorer-only` 不读需求、不生成用例。`--budget-demo` / `--cancel-demo` 用于只读运行/取消验收，不是通用配置入口。

[执行日志](../artifacts/b4-shared-ledger-acceptance.log) 中四种入口均以 Playwright 1.59.1 + 私有 rev 1217 实际运行：从 `/` 到目录和帮助页；帮助链接在原生菜单打开后才可见，目录还打开一个原生 popover。每种 3 页、5 个状态观察、2 个动作。真实浏览器总计 13 次（早期验收 7 次，最终共享账本验收 6 次），模型调用 0。最终 6 次均验证已登记进程/组、私有目录和租约释放（共享 SQLite 0 活跃、6 历史世代），不声称证明未知脱组后代不存在。实际截图只在有证据的运行发布；取消在导航后生效、未提交结果图，预算运行仅首页、`partial`，有未探索原因。另见 [134 项非浏览器回归](../artifacts/b4-final-regression.log)（127 Node 含替身及真实 IPC/SQLite/IO，7 安装版框架契约，无 Desktop E2E）。

| 运行 | 报告与结构化产物 | 判定 |
|---|---|---|
| Explorer-only | [报告](../artifacts/b4-explorer-only-30d6d9a0/report.md)、[系统图](../artifacts/b4-explorer-only-30d6d9a0/system-graph.json) | 独立使用，不生成测试设计。 |
| Discovery | [报告](../artifacts/b4-discovery-c56374c4/report.md)、[设计](../artifacts/b4-discovery-c56374c4/test-design.json) | 覆盖 N/A，17 个待确认观察、测试点及候选用例。 |
| Requirement | [报告](../artifacts/b4-requirement-f056355c/report.md)、[设计](../artifacts/b4-requirement-f056355c/test-design.json) | 4/5 映射、4/5 有验证结论：3 符合、1 明确差异，另 1 未验证；5 个候选。 |
| Hybrid | [报告](../artifacts/b4-hybrid-f4dfcdfd/report.md)、[设计](../artifacts/b4-hybrid-f4dfcdfd/test-design.json) | 2 条中 1 符合、1 差异；另 13 条未关联发现待确认、共 15 个候选。 |
| 预算 / 取消 | [预算](../artifacts/b4-explorer-only-f2f21fbd/report.md)、[取消](../artifacts/b4-explorer-only-4c90ee4c/outcome.json) | 预算部分输出与清理；取消无用例/状态图，租约释放。 |

**剩余：**只有本地合成目录、原生菜单展开和 popover 打开；Tab、关闭、搜索/筛选、任意站点、完整组件/网络审计、复杂文档、模型生成、Automation/Visual 及 Desktop 工作台接入不算完成。下一步通过 Host 注入持久 runtime，以带身份授权的结构化只读结果和受控本地启动/取消接工作台；由同一 Explorer 驱动，不开放任意脚本。用例可另接用户明确调用的 DSH 模型/Agent，并保留需确认预期与来源。A 线前按新版白名单打包、固定依赖，备份和安装另授权。旧 M1-A 包与 B3 历史证据未改。

## P2：Automation 与 Visual（P1 稳定后）

AUT-001–009：独立受控 Playwright Test Runner，可信脚本、生成/编辑、Locator/fixture、Assertion/Trace/分类/复跑与稳定性；不得在 Host 任意执行。VIS-001–007：状态关联、多分辨率、像素 diff/热区/遮罩、版本基线与人工审批。无 Explorer 资产也能各自启动，校验环境可比、权限与共享契约，不能让 P2 倒逼产品只做脚本。

**暂停：**B5 已接通 Host / Remote / 工作台，完成限定本地真实 RunAsNode 工作流验收与新版候选；见 [Host](42-host-explorer-integration.md)、[工作台](43-ui-workbench-implementation.md)、[授权](44-remote-security-contract.md) 和 [三模式](45-three-mode-workflow.md)。下一步需单独批准 A 线安装或 B6 模型；不自动进入真实业务、Automation 或 Visual。
