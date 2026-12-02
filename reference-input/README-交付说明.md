# UI Testing V1.0 设计交付包

## 目录说明

- `docs/00-总体设计说明.md`：项目定位、范围、关键决策和总体路线。
- `docs/01-产品需求规格说明书.md`：用户、场景、功能需求和验收条件。
- `docs/02-技术架构设计.md`：DSH 插件架构、浏览器运行时、Agent、工作流和安全边界。
- `docs/03-UI-UX交互设计.md`：工作台信息架构、页面和交互要求。
- `docs/04-数据模型与接口规范.md`：实体、关系、DTO、Remote 和 Tool 约定。
- `docs/05-测试方案与验收标准.md`：功能、集成、安全、AI 评测和发布门禁。
- `docs/06-开发实施计划.md`：M0-M7 里程碑、任务和完成定义。
- `执行提示词-Codex.md`：交给 DeepSeek Harness Desktop 内的 Agent/Codex 执行的总控提示词。

## 使用说明

1. 将整个 `dsh-ui-testing` 项目目录放在 `deepseekharness_globle` 下，与 `dsh-posewear` 同级。
2. 先把本次 M0 本机审计报告原文放入 `docs/reference/M0-本机审计报告.md`，不要只保留摘要。
3. 在 DeepSeek Harness Desktop 中打开 `dsh-ui-testing` 作为工作目录。
4. 先执行文档核对和 M1 POC，不要直接安装到日常使用的 Desktop Profile。
5. 所有 DSH 版本和接口以 M0 审计的本机证据为准；无法核实的标记 `UNKNOWN`。

## 重要边界

这里的 `dsh-ui-testing` 是插件源码工作区，不是 DSH 主程序源码目录，也不是已安装插件目录。开发期间不要改动 `dsh-posewear`、两棵 Harness 源码树或正式 Desktop Profile。
