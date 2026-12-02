# A2｜Playwright 依赖架构审计与发布

**已实施方案 B。** 新版仅携带官方 `playwright-core@1.59.1` 私有树，不携带 wrapper，不需从 Profile 安装 Playwright。Host 和独立 Runner 共用[绝对加载器](../packages/dsh-ui-testing/src/browser/runtime-dependencies.js)，宿主 [Typert 加载器](../packages/dsh-ui-testing/src/host/desktop-typert.js) 锚定运行中的 Desktop。许可证与 465 文件 fingerprints 见[第三方清单](../packages/dsh-ui-testing/THIRD-PARTY.json)，版本归档与结果见 [51](51-bundle-dependency-closure.md)。下文旧方案分析只作历史，不是目前发布状态。

## A2-0 初审记录（历史）

**当前阶段：只读审计及隔离探针完成；发布设计待确认，尚未改运行时代码或重打包。** 不改正式 Profile/应用，不安装、不执行第三方安装脚本，不启动 Chromium。

```text
DSH Desktop rc.5
  ├── Host / Cordis / Typert protocol / Gateway / Tools / Client React
  └── UI Testing Bundle
        ├── Host → workflow SQLite → Explorer + Evidence + B4 Designer
        └── Durable Manager → 独立 Node Runner → Playwright Chromium API
                                                ├── Chromium Headless Shell 1217
                                                └── FFmpeg 1011（缓存 pin，不表示本用例启动 FFmpeg）
```

## 实际源码与依赖角色

- [Bundle manifest](../packages/dsh-ui-testing/package.json) 只列 Typert 和可选 Playwright peer；没有插件自供 JS 依赖。[Patch](../packages/dsh-ui-testing/cordis.patch.yml) 插入一条 Host row，不提供依赖。[Service](../packages/dsh-ui-testing/src/host/service.js#L1-L16) 的 Typert 为裸 ESM import；Cordis 配置、Agent/Tools 和 Client React 由 DSH 提供。Desktop Typert 自有依赖 `dsh-brand@0.2.2-rc.5`、`zod@4.6.6` 和 Cordis peer `~4.1.0`，不应在插件重复打包。见 [Desktop Typert manifest](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-typert-protocol/package.json#L40-L49>)。
- [Host fixture worker](../packages/dsh-ui-testing/src/host/fixture-runtime.js#L36-L75) 用 `createRequire` 读 wrapper 和 core 的 manifest；目前只检查版本，不核对来源。真实调用是 [Runner](../packages/dsh-ui-testing/scripts/b3-owned-runner.mjs#L14-L38) 的 `require('playwright').chromium`。它不加载 Typert；[启动器](../packages/dsh-ui-testing/src/browser/local-runtime.js#L12-L27) 使用独立 Node 和明确 env，清除 `NODE_PATH` 不能阻止 Node 按**脚本路径**向上找 `node_modules`。 [Browser Manager](../packages/dsh-ui-testing/src/browser/manager.js)、[持久管理器](../packages/dsh-ui-testing/src/browser/durable-manager.js)、[Owned Runner IPC](../packages/dsh-ui-testing/src/browser/owned-runner.js)、[Adapter](../packages/dsh-ui-testing/src/browser/playwright-adapter.js) 不直接引入第三方 Playwright；Adapter 接收 `chromium` 对象，负责 `launchServer` / `connect`。本轮不改其探索、动作或清理语义。
- [B3](../packages/dsh-ui-testing/scripts/b3-real-fixture.mjs#L20-L39) 和 [B4](../packages/dsh-ui-testing/scripts/b4-local-explorer.mjs) 同样以发现到的开发环境依赖验收；[B5](../packages/dsh-ui-testing/scripts/b5-host-e2e.mjs) 曾给 Typert 添加测试 resolver hook，不能当作正式安装契约。Host 自用 `node:sqlite`、Runner/监督工具依赖独立 Node 和 macOS 工具，不由 npm peer 解决。
- [管理器 `pnpm add`](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1028-L1069>) 对真实 Profile 包工程解析依赖；本机 hoisted、`autoInstallPeers:false`。当前候选不自带 Playwright，安装亦不能从可选 peer 自动推论出可运行实例；安装器不强制离线或忽略脚本。DSH [安装/私有解析表](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-app-boot/src/profile.ts#L386-L418>) 与 [插件包服务](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-app-boot/src/profile-resolution/service.ts#L114-L129>) 只建 Host 解析；独立进程不继承。实测插件本地旧 Typert 可以让 Host resolver 选择旧包。

## 方案比较

| 方案 | Host/Runner | 安装、产物和回滚 | 判定 |
|---|---|---|---|
| A：固定 `dependencies` | 必须用受约束的真实目录 resolver；pnpm hoist 位置不保证固定在插件，而 Runner 不继承 DSH hook。 | Profile `node_modules` / lock 会变，缺 store 时可能联网；wrapper 依赖 `playwright-core@1.59.1`，有 `fsevents@2.3.2` 可选依赖。当前两份 1.59.1 manifest 均无生命周期脚本；不能据此给整个 Profile 放行。Typert 不应作为普通 dependency 安装，避免双实例。卸载可能重新解析既有依赖。 | 可行，但与本轮闭包、禁止安装和减少 Profile 副作用的目标不匹配。 |
| B：私有目录随包 | Host 与 Runner 使用同一绝对文件入口；可用 `playwright-core@1.59.1` 独立提供实际 API。探针验证 wrapper 的 Chromium 与 core 是同一对象。也可把 wrapper 同版本私有发布（额外体积和闭包）。 | 建议 `runtime/vendor/playwright-core/` 非 `node_modules` 路径，普通 files 白名单收录。实测 core 466 文件、10,472,759 B，独立 gzip 约 2.50 MB；加 wrapper 600 文件、13,805,945 B，gzip 约 3.27 MB，均不含浏览器。Apache-2.0，保留全部原始 `LICENSE`、`NOTICE`、第三方声明和完整性记录；独立包无 core 自身 npm runtime deps，插件只用 Chromium 序列。由 Bundle 管理卸载随包的 JS，不删外置 Chromium/证据。可与其它插件版本隔离，代价是可能多一份磁盘副本。 | **推荐**，域名及交互边界不变。须确定可证明来源后才发布。 |
| C：外置独立 JS 工件 | 与外置浏览器类似，Host 管理员配置可信绝对目录，二者同守文件树/version 指纹。 | Bundle 轻、可分开验签；增加第二项部署和清理工序，未配置时应不可执行，不从 Home 回退。 | 若不能接受 vendoring，则选 C；本轮不能把现有主目录直接当部署工件。 |

## 推荐发布设计（待批准）

1. 以 `playwright-core@1.59.1` 作为运行晶核；若产品合同要求 `playwright` 这个 npm wrapper 本身也必须部署，则将同版本 wrapper 一并放入私有目录，并核对它实际引用私有 core，不混用外部模块。外置 Chromium/FFmpeg 继续走现有只读指纹，不修改缓存内容。产品三模块、三模式不变。
2. 从**可验证来源工件**提取，不使用安装后开发目录直接做分发源。本机 Home lock 有 wrapper/core 的 npm SHA-512 SRI，当前已查 npm 对应内容地址无 tarball；pnpm 常见路径未发现相应记录。已安装字节只用于隔离探针。需使用用户提供原始 tarball（不运行脚本）或另批下载仅这两个固定版原始归档并按 SRI 校验；不下载浏览器。core 原始 SRI `sha512-HBV/RJg81z5BiiZ9yPzIiClYV/QMsDCKUyogwH9p3MCP6IYjUFu/MActgYAvK0oWyV9NlwM3GLBjADyWgydVyg==`，wrapper 原始 SRI `sha512-C8oWjPR3F81yljW9o5OxcWzfh6avkVwDD2VYdwIGqTkl+OGFISgypqzfu7dOe4QNLL2aqcWBmI3PMtLIK233lw==`（现有 lock，不等同已取得归档）。
3. Host 以启动器拥有的 installation anchor / installation-scope package table 为信任来源；先验证从指定安装根获得的 Typert manifest、版本及入口，再 import 绝对文件。明确拒绝可被插件私有目录遮蔽的旧版。不得硬编码用户 Home 或把 Runtime 测试钩子当产品依赖。Host 和 Runner 在租约前/加载时分别校验 core 证据和路径，错误明确区分缺失、版本漂移、越界。继续单独验证组合实际 Cordis/Typert service 身份；不更改 Remote 边界。
4. 经批准后做负/正回归、生成**新版本**（建议 `0.2.0-b5.1`）、输出成员/SHA-256、替代旧候选准入。详见 [隔离结果](48-runtime-module-resolution.md) 和 [安装门禁](49-bundle-install-readiness.md)。
