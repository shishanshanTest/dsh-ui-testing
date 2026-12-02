# A2｜Bundle 安装准入与回滚

**最终归档依赖门禁通过，A2-1 尚未授权。** 新候选 [0.3.0-a2.0](../artifacts/dsh-ui-testing-0.3.0-a2.0.tgz) 含 501 文件、2,554,363 字节，SHA-256 `c013c4d0551fca5685e620b61525575d3076b561cae9eba87641ccd6e2d91c0d`。见 [最终验收](51-bundle-dependency-closure.md)。以下“初审”保留为旧归档历史，不能用它替代新版准入证据。A2-1 只批准安装不启用；管理器可能重新解析 Profile 和 HMR，网络/脚本边界不能保证即停，不重启。

## A2-0 初审记录（历史）

**未批准进入 A2-1。** 保留 A1 基线、B3–B5 原始记录；本轮只读源码与实际系统，写隔离验证和文档。已核对 [A1](46-a1-current-profile-baseline.md) 的五个 Profile 源文件哈希及 mtime 未漂移。暂未修改发布文件，因此没有把同一个旧归档重打包或标成新的 A2 候选。

| 门禁 | 当前实际状态 |
|---|---|
| `DEPENDENCY_ARCHITECTURE_VERIFIED` | **通过（审计）**：真实源码、Profile 解析、插件和 Runner 路径，备选架构/许可证/体积均有 [事实依据](47-playwright-dependency-architecture.md)。不代表发布完成。 |
| `HOST_RESOLUTION_VERIFIED` | **未通过（产品）**：真实安装版 DSH resolver 在干净隔离树中能加载 Host，业务执行缺 Playwright；没有新版绝对加载器可验。 |
| `RUNNER_RESOLUTION_VERIFIED` | **未通过（产品）**：从 B5 归档运行的真实子进程缺 Playwright；私有 core 可直接装入只证明可行。浏览器 pins 实物路径都已静态核验。 |
| `TYPERT_VERSION_VERIFIED` | **通过（仅 Desktop 来源）；未通过（产品防混用）**：真实安装固有包 `0.2.2-rc.5` 确认；旧包遮蔽可复现，B5 未 fail-closed。[实测](48-runtime-module-resolution.md) |
| `BUNDLE_DEPENDENCY_READY` | **未通过**：待确认版本契约与私有打包、取得可验证来源、产出并验新归档；安装网络/脚本边界仍需独立说明。 |

## 下一步与停止条件

- 先确认 [方案 B 发布设计](47-playwright-dependency-architecture.md) 与上游来源：无需 `npm/pnpm install`；如本机缺原始归档，用户可提供固定原始 tarball，或者另批**仅下载指定 JS tarball、不执行任何脚本、不升级、不下载浏览器**。首次导入需校验内容、清单和许可证，不把私下残留的 npm 已安装树作为分发根源。
- 通过预检后，根据实施发布实际新版本、成员指纹和卸载说明；再次运行隔离的 Host、Runner、Typert 否定用例。只有全部放行后才申请 **A2-1**，不挪用旧 B5 包。
- A2-1 另行授权的预案：重新核验正式 Profile、[基线和回滚](46-a1-current-profile-baseline.md)、批准的新 TAR 哈希和管理锁；使用官方入口的 `enabled:false`，不默认安装再禁用。管理器仍可能 `pnpm add` 和重新合成；若无法明确限制网络/脚本或有 Profile 漂移、意外 pending build、异动或 `restart-required`，停止，不自动升级、批准脚本或重启。仅接受指定版本可见但未选中、无活动 Host/Remote/Client/Runner、其他 Bundle 和 PoseWear 无变化，记录实际 Profile 文件差异。
- 停用、卸载、回滚分别另批。官方卸载仅目标包，核对依赖和插件库存与 A1；源文件回滚仅按批准的四文件及权属，`cordis.yml` 只对比，不能覆盖其他合法变更。方案 B 随包 JS 由包管理器卸载；保留证据、任务账本、外置浏览器及原备份，未获批不删除或重启。

程序仍按 Explorer / Automation / Visual 与 Requirement / Discovery / Hybrid 的规划演进；A2-0 不扩大产品范围。
