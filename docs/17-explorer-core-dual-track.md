# A/B 双线执行计划

这是 [原实施计划](06-plan.md) 的顺序更新，不放宽 [备份与安装门禁](16-m1b-backup-and-install-preflight.md)，也不改 M1-A 运行接口和候选包。

| 工作线 | 现在可做 | 依赖真实运行 / 用户确认 |
|---|---|---|
| **A：Desktop 插件验收** | 复用已完成的 M1-B0 基线和回滚设计；无需挡住 B | 备份、`enabled:false` 安装、启用、当前 Desktop UI/Remote、停用及卸载/恢复依次授权。默认 `~/.dsh` 继续拒绝现有候选；正向 Remote 须另批新候选或已获准的受控环境。 |
| **B：Explorer 内核** | Standalone Browser Manager / Lease、fixture-only Playwright Chromium 适配、URL/Title、DOM/ARIA 与控件、截图契约、稳定状态指纹、导航图、证据文件；单元/本地 fixture 以替身跑 | Chromium 启停、实际 DOM/ARIA/PNG、进程退出及独立 Context 需真实运行；先完成持久启动意图/占用、监督和重启对账，固定兼容浏览器来源，必要的安装/下载及真实运行另经授权。 |
| **后续集成** | 用同一适配接口准备，不在本轮加入 Bundle 导出 | Desktop Host/Client 接线、权限及真实工作台验收依赖 A；不把 B 的模拟结果当 A 安装态证据。 |

不运行第二个 Desktop；不安装、启用或修改正式 Profile，不访问业务站点、不点击提交、不接管个人 Chrome。Explorer 只处理本地自带 HTML，导航关系来自发现的链接及实际成功观察，不执行页面写操作；不提供用户脚本和 `eval` 入口。实体文件证据先用于本地验证，不代表 SQLite 持久租约已完成。

## A 线：旧基线已漂移，不能复用备份哈希

本轮只读检查与 M1-B0 报告相比，当前 Profile 的 `package.json`、`pnpm-lock.yaml`、`cordis.patch.yml` 哈希已不同；直接依赖已多出 `@local/dsh-plan-advisor`，选中 Bundle 数从 17 变为 18。未发现 UI Testing 的已安装包、启用项、锁条目或用户补丁；本轮未执行任何 Profile 写入。漂移来源未调查，勿恢复历史快照；A 线获授权后先建立**新**基线，再备份与检查其余插件。

## B 线真实浏览器门禁（本轮未执行）

- 只读探针：当前 Node `24.15.0` 能解析用户环境已有的 Playwright `1.59.1`；其 Chromium 修订是 `1217` / `147.0.7727.15`，`chromium.executablePath()` 指向的文件不存在。M0 发现的其它修订不是匹配证明。不调用下载，不用系统 Chrome、其它缓存版本或 Python 包冒充本 adapter 的验证。
- 先实现持久化启动意图和所有权账本、跨重启闭锁、受监督独立运行进程和 owned 进程树/临时目录退出确认。单个 JS 管理器的内存租约以及浏览器主进程退出证据，不能替代上述门禁。
- 确认固定 Chromium 来源和匹配版本。获准后在项目外的临时专用数据根做真实 launch/connect/close，验证两个新 Context 隔离、无外联、URL/Title、DOM/ARIA、按钮/输入框/表单、PNG 有效及哈希、两个样本之间的边；加入启动失败、崩溃和中途取消负例。无完整实证则继续标注未验证。
- 只有 A 的实际 Host/Client/权限门禁和 B 的真实运行门禁均过，才设计 Bundle 接入。当前不是产品发布包，不重打已交付的 M1-A tarball。
