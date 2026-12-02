# A2-0｜Playwright Core 官方归档完整性与静态检查

本次批准了方案 B，并仅授权获取和静态检查 `playwright-core@1.59.1` 官方归档。没有运行包的 JS、CLI 或脚本，没有解包到发布目录，没有改 Bundle、锁文件或正式 Profile，没有启动 Chromium。不把以前从开发目录做出的探针算作此次下载工件的运行验收。

| 门禁 | 判定 | 证据 |
|---|---|---|
| `PACKAGE_INTEGRITY_VERIFIED` | **通过** | 精确版本 Registry 记录、用户给定值、先前审计使用的开发锁记录、下载后读回的 SHA-512 原始摘要四方一致；Registry SHA-1 也一致。当次本地 SHA-256 仅作文件标识，不是发布者签名。 |
| `PACKAGE_CONTENT_VERIFIED` | **通过（仅静态）** | 465 个普通文件、10,466,611 字节，与 Registry 一致。内容、路径、manifest、许可证、关键入口及下载逻辑已检查；没有声明 npm 运行时依赖或生命周期钩子。不等同漏洞审计或运行兼容验收。 |
| `PACKAGE_RUNTIME_READY` | **未通过（未执行集成验证）** | 上游输入可供下一阶段封装；本轮未实现或运行私有解析器、未重建候选、未验证新版的 Host、Runner、Typert 和浏览器联通。 |

## 官方来源与摘要

- 精确版本 [npm Registry 元数据](https://registry.npmjs.org/playwright-core/1.59.1) 于 **2026-12-01 11:53:37.748707+08:00** 获取；读取 `name=playwright-core`、`version=1.59.1`、`dist.tarball`、`dist.integrity`、`dist.shasum`、`dist.fileCount=465`、`dist.unpackedSize=10466611`。只对这两个官方 HTTPS 路径发起请求，校验 TLS，未跟随重定向。
- [官方原始 tarball](https://registry.npmjs.org/playwright-core/-/playwright-core-1.59.1.tgz) 于 **2026-12-01 11:53:42.150474+08:00** 获取，**2,458,529 字节**。来源记录、响应头和摘要见[采集证据](</Users/shishanshan/Library/Application Support/UI Testing Package Staging/playwright-core-1.59.1-j05qreb5/acquisition.json>)，原始响应保留为[版本元数据](</Users/shishanshan/Library/Application Support/UI Testing Package Staging/playwright-core-1.59.1-j05qreb5/registry-1.59.1.json>)。
- 比较时先核对 Registry 的 URL/SRI，再读取归档，计算原始 64 字节 SHA-512 并与预期 SRI 的 Base64 解码逐字节比较。锁记录是 A2-0 审计读取的[本机开发锁](</Users/shishanshan/package-lock.json>) 内 `packages["node_modules/playwright-core"]`，其版本、`resolved`、`integrity` 均相同；**不是 UI Testing 发布锁或正式 Profile 的锁**，本轮未写任何锁。
- 私有原件 [playwright-core-1.59.1.tgz](</Users/shishanshan/Library/Application Support/UI Testing Package Staging/playwright-core-1.59.1-j05qreb5/playwright-core-1.59.1.tgz>) 保存在 UI Testing 专用本地暂存根，父目录与此次随机子目录均为 `0700`，文件为 `0600`，排他创建，未覆盖项目/旧候选。

```text
SHA-512 SRI  sha512-HBV/RJg81z5BiiZ9yPzIiClYV/QMsDCKUyogwH9p3MCP6IYjUFu/MActgYAvK0oWyV9NlwM3GLBjADyWgydVyg==
SHA-256      22304c3d9106ed8372ff58656f645a93bc3a2b17df8567f1413079a730d8d6fa
SHA-1        d8a2b28bcb8f2bd08ef3df93b02ae83c813244b2  (仅与 Registry 的旧字段交叉核对)
```

## 静态内容清单

[465 项完整清单](</Users/shishanshan/Library/Application Support/UI Testing Package Staging/playwright-core-1.59.1-j05qreb5/static-inventory.json>) 含每个成员的路径、尺寸、SHA-256、归档权限；清单自身 SHA-256 `99e6d20ddee17528c72b912191eccc6e9986c45874b23fdfeef5dc508740017c`。本轮仅从归档读取成员，不创建成员文件。路径均在 `package/` 下，无重复（含大小写折叠）、越界、前缀冲突、链接或特殊项。数量：顶层 10，`lib/` 435，`bin/` 17，`types/` 3。未发现 `.node` 插件、匹配常见原生可执行文件头的成员或 Chromium/FFmpeg 可执行文件。

| 归档成员（节选） | 静态观察 |
|---|---|
| `package.json` | `playwright-core@1.59.1`、Microsoft Corporation、`Apache-2.0`、Node `>=18`、CLI `bin` 指向 `cli.js`；实际核对全部 exports 和 bin 目标存在。 |
| `LICENSE`、`NOTICE`、`ThirdPartyNotices.txt` | Apache License 2.0 原文；Microsoft 版权及 Puppeteer 派生声明；另有 180,351 字节的第三方声明集合。封装时均保留原始字节。 |
| `README.md` | 明示这是 Playwright 的 no-browser flavor。 |
| `index.js`、`index.mjs`、`lib/inprocess.js`、`lib/inProcessFactory.js` | CJS 入口走 `./lib/inprocess`；ESM 入口从 CJS 转出 `chromium` 等。运行时不是单文件，需要随原包保留相对模块及资源。 |
| `lib/client/browserType.js`、`lib/browserServerImpl.js`、`lib/server/browserType.js`、`lib/server/chromium/chromium.js` | `launchServer` 调用服务端浏览器启动；显式 `executablePath` 分支检查传入可执行路径，不等于下载安装。 |
| `cli.js`、`lib/cli/program.js`、`lib/server/registry/index.js`、`lib/server/registry/browserFetcher.js`、`lib/server/registry/oopDownloadBrowserMain.js` | **有下载代码**：CLI 的 `install` / `install-deps`，registry 的安装函数，fetcher 与独立下载进程。另有 `bin/` 的 shell/PowerShell 辅助脚本。它们存在于包中，不是 npm 生命周期钩子，本轮均未调用。 |
| `browsers.json` | Chromium Headless Shell `1217` / `147.0.7727.15`；FFmpeg 默认 `1011`；上游对 `mac12` / `mac12-arm64` 有 `1010` 覆盖。不要以默认值替代目标平台和现有缓存校验。 |

**npm 运行时依赖和脚本：**归档及 Registry 的 manifest 均无 `dependencies`、`optionalDependencies`、`peerDependencies`、`bundledDependencies` / `bundleDependencies` 字段，`scripts` 整项缺失，故没有 `preinstall`、`install`、`postinstall`、`prepare` 或其他 manifest 生命周期脚本。无已声明外部 npm 运行时依赖不等于内部没有打包第三方代码，也不等于不需要包内 `lib/`、资产、Node、外置浏览器或它所需的系统运行时。检查仅覆盖本插件计划采用的 Chromium API 路径，不为 Android、Electron 或其他未用功能作保证。

## 方案 B：后续封装设计（未实施）

1. **包与路径**：从已校验原件安全提取全套上游文件至 Bundle 内 `runtime/vendor/playwright-core/`，不放入公开的 `node_modules`，保持目录形状和相对资源。不添加 `playwright` wrapper，不把浏览器二进制、FFmpeg、缓存或用户依赖打入 Bundle。发布时依靠白名单收录私有目录及第三方清单；用新候选版本，保持旧 `0.2.0-b5.0` 不变。
2. **Host 与 Runner 共用验证规则**：从各自代码文件定位真实包根，通过同一解析模块派生 canonical 的 `…/runtime/vendor/playwright-core/index.js` 及相邻 `package.json`、`browsers.json`。先确认路径包含于该 Bundle、拒绝越界或符号链接、校对 manifest 名称与 `1.59.1`、核对输出的私有目录指纹，再按绝对路径载入。Host 在取得浏览器 lease 前校验，Runner 在接收启动指令前独立核验同一目录和摘要；可通过受信启动参数比对预期身份，但不能用其覆盖包根或注入任意模块。没有裸 `require('playwright-core')`、`NODE_PATH`、Home/全局 fallback、或 “找不到便下载”。集成测试须用错误版本、缺件、链接越界及 Home 中竞争模块验证拒绝。
3. **Typert**：由真正的 DSH Desktop 安装锚点和 installation-scope 项确定同一份 `@deepseek-ai/dsh-typert-protocol@0.2.2-rc.5`；验证实际 manifest 和绝对入口**位于运行安装树**再载入，并验证与已安装 Gateway/Cordis 兼容。不要在插件私有目录/vendor 引入 Typert、不要信任插件父目录的裸解析、也不要仅比对版本号。之前 [隔离探针](48-runtime-module-resolution.md) 已证明旧版可遮蔽共享包；不能靠实际安装试错。
4. **浏览器启动前**：对比 Core 的 `browsers.json` 和当前目标 macOS arm64 已批准的[外置缓存指纹](../artifacts/chromium-1217-static-files.json)，确保 Headless Shell `1217`、FFmpeg `1011`、私有目录、可执行文件路径及 SHA-256 全部一致。校验成功后才允许 Runner 传递固定的 `executablePath`、外置 cache 与既有 B3 网络/租约限制；缺失、漂移、平台不符即明确拒绝。后续若授权实际启动，再由 `browser.version()` 交叉确认 `147.0.7727.15`；不把静态指纹验算称为真实启动。CLI 下载入口和安装辅助脚本绝不由产品调用。
5. **许可证和发布证明**：保留未经修改的 `LICENSE`、`NOTICE`、`ThirdPartyNotices.txt` 和原始包信息。新增第三方清单记录包名/版本、上游 Registry 与 tarball URL、上游 SRI、本地 SHA-256、来源与获取日期、文件树校验、许可证/声明路径、是否修改。按发布白名单核对最终归档含上述声明且不含 staging、浏览器缓存或 Profile。卸载只移除随包私有 JS，不删除外置浏览器、证据和账本。

**余留风险与暂停点：**尚未验证从新版归档启动时的绝对路径加载、生产 DSH Typert 迁移、版本错误和缺失的实际诊断、Runner 受控启动及 Desktop 管理器的重组/网络行为。暂存通过只证明这份上游原件可用于下一阶段，不能保证运行时、安装或安全无缺陷；也没有独立验证发布者签名。等待下一步对封装和代码变更的单独授权。
