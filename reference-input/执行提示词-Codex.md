# UI Testing V1.0 — Codex 执行总控提示词

你现在负责在 DeepSeek Harness Desktop 的实际开发环境中，为 UI Testing 插件完成设计、M1 POC 和后续开发准备。

## 一、工作目录

用户希望在 `deepseekharness_globle` 目录下开发。建议创建：

`deepseekharness_globle/dsh-ui-testing/`

它应与 `dsh-posewear` 同级。

先检查该路径是否存在：
- 不存在：创建。
- 已存在：先盘点内容，禁止覆盖。
- 不得在 `dsh-posewear` 内开发。
- 不得在 Harness 核心源码树内开发。
- 不得修改现有两棵 Harness 源码树。
- 不得修改正式 Desktop Profile。

该目录是插件源码工作区。插件安装必须使用独立临时 Profile 或独立测试 Profile，不等于直接把源码放进 DSH 安装目录。

## 二、唯一技术基线

以用户提供的 M0 本机审计报告为准：
- DSH Desktop 0.2.2-rc.5
- Cordis 4.1.0
- Profile desktop
- Desktop Electron Node 24.21.0
- Desktop 工具链 pnpm 11.28.5

本机 PATH 上的 DSH CLI 指向另一棵 0.1.0-rc.5 dirty 源码树，不可作为 Desktop 验收依据。

官方 master 不可作为接口基线。所有 Cordis、Tool、Agent、Client、Slot、Remote、Bundle 接口必须以 0.2.2-rc.5 实际源码为准。

## 三、用户已确定的产品范围

第一版包含：
1. Explorer：页面探索、页面地图、DOM、交互、状态、网络、证据。
2. Automation：UI 用例、Playwright 脚本、执行、Trace、失败分析。
3. Visual：截图、基线、差异、遮罩、视觉报告。

运行方式：本机浏览器。
目标：企业官网、SaaS 管理后台、普通 Web 应用、SPA、HTML 原型。
首版正式浏览器：Chromium。

三种能力可独立使用，不强制完整工作流。

## 四、技术决策

- 独立 Cordis Bundle。
- Host + Client。
- 侧栏入口 + 中央面板。
- Host Service 是业务逻辑唯一来源。
- Agent Tool 和 Client Remote 调用同一 Host Service。
- Explorer 使用 Playwright Library。
- Automation 使用 Playwright Test Runner。
- Browser Manager + Browser Lease 自建。
- Explorer 与 Runner 默认独立 Browser Context，不共享 Cookie。
- SQLite + 本地 Evidence Store。
- 官方 Playwright MCP 暂不作为 M1 必需依赖。
- Stagehand 暂不作为正式依赖。
- 不使用 `ctx.browserUse` 注册第二个 Provider。
- 不修改 DSH 核心源码。

## 五、先做设计，不要直接开发

读取项目内所有 docs 文档，先建立任务清单。

核对 M0 报告和实际目标目录，记录任何不一致。

完成以下文档：
- 总体设计
- PRD
- 技术架构
- UI/UX
- 数据模型和接口
- 测试方案
- 开发计划
- ADR 和风险清单

进行独立架构审查，至少找出 10 个潜在问题并修订。

## 六、M1 POC 范围

M1 只做：
1. 独立 Bundle 安装。
2. Host 加载。
3. Client 加载。
4. Sidebar UI Testing 入口。
5. 中央工作台。
6. 最小 Remote。
7. Browser Manager。
8. Browser Lease。
9. 启动本机 Chromium。
10. 打开本地 Fixture。
11. 读取 URL、Title、DOM。
12. 识别按钮和输入框。
13. 点击一个安全按钮。
14. 采集前后 DOM 和截图。
15. 保存探索记录。
16. 关闭浏览器并确认清理。

M1 不开发完整页面爬取、复杂 Agent 探索、任意脚本执行、完整视觉引擎。

## 七、执行约束

- 先检查工作区和目录，不覆盖用户内容。
- 不修改 DSH 核心源码。
- 不修改正式 Desktop Profile。
- 不操作真实业务网站。
- 使用本地 Fixture。
- 不读取或打印真实 Cookie、密码、Token。
- 不使用个人 Chrome 默认 Profile。
- 不在 Host 主进程执行任意脚本。
- 浏览器清理未确认时不释放租约。
- 所有安装和 E2E 在临时 Profile 执行。
- 如需执行安装构建脚本，先报告包名、脚本内容和风险，等待用户明确授权。
- 任何无法核实的接口标记 UNKNOWN。
- 不得将模拟测试写成真实测试通过。

## 八、交付报告

每个阶段输出：
- 完成内容
- 代码路径
- Git Commit（如果有）
- 构建命令及结果
- 测试命令及结果
- 测试日志
- 截图和 Trace
- 未完成事项
- 风险
- 下一阶段建议

## 九、当前立即执行

现在开始：
1. 检查 `deepseekharness_globle`。
2. 确认 `dsh-posewear` 位置，只读检查，不修改。
3. 创建或检查 `dsh-ui-testing`。
4. 读取并核对 M0 审计报告。
5. 完成设计文档和独立审查。
6. 向用户汇报设计审查结果和 M1 计划。
7. 在用户确认 M1 开发后，再实施安装和真实浏览器 POC。

不要因为用户要求“继续执行”就跳过安全授权或正式 Profile 隔离。
