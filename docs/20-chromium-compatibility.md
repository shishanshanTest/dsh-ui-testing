# B2｜Chromium 兼容性及下载前只读核查

**未下载、安装、启动或连接任何浏览器。** 使用解析 manifest、读取已有缓存元数据、Playwright 自带 CLI 的 `install --dry-run` 和 CDN HTTP HEAD（无响应正文）。

## 实际环境与版本

- macOS `26.3.2` (`25D2150`)、arm64、Node `24.15.0`。项目解析到用户级 [Playwright manifest](</Users/shishanshan/node_modules/playwright/package.json>) `1.59.1`，只依赖同版 [playwright-core](</Users/shishanshan/node_modules/playwright-core/package.json>)；用户级 [npm lock](</Users/shishanshan/package-lock.json>) 记录两包来自 `https://registry.npmjs.org` 同版 npm tarball及 SRI。这不是该项目的已锁定生产依赖，也未重新下载验签。
- 安装实物 [browsers.json](</Users/shishanshan/node_modules/playwright-core/browsers.json>) 指定两种 Chromium 为 revision `1217`、Chrome for Testing / Headless Shell `147.0.7727.15`。默认根 `~/Library/Caches/ms-playwright` 没有两类 `1217`。缓存的完整 Chromium `1181` 是 `139.0.7258.5`（约 295 MiB），`1234` 是 `151.0.7922.34`（约 356 MiB）；对应 headless 目录约 177 / 196 MiB，**未启动它们核对版本**。同根有 FFmpeg `1011`（约 2.5 MiB）。
- [系统 Chrome](</Applications/Google Chrome.app/Contents/Info.plist>) 为 `158.0.8127.37`，Mach-O universal 包含 arm64，`codesign --display` 报 `com.google.Chrome` / `EQHXZ8M8AV`（该探针只读签名元数据，不等同验证签名或版本兼容）。[Playwright 浏览器文档](https://playwright.dev/docs/browsers#google-chrome--microsoft-edge) 有 branded channel， [launch API](https://playwright.dev/docs/api/class-browsertype#browser-type-launch) 强调捆绑 Chromium 兼容性优先。系统 Chrome 可作**未来另批**的辅助比较，不是本适配器的兼容证明；版本更新、企业策略与用户状态改变结果。不要用系统 Chrome/个人 profile 替代，也不要将 1181/1234 的二进制符号链接伪成 1217。

## 推荐组合与官方归档

**B3 首选 Playwright `1.59.1` + 同版 arm64 Headless Shell `1217`**，保持 `headless:true` 且不指定外部 `executablePath`、Chrome channel、用户数据目录或个人 Chrome。Playwright 的 [registry 逻辑](</Users/shishanshan/node_modules/playwright-core/lib/server/registry/index.js>) 与 `install --dry-run --only-shell chromium` 都能核对下载项；若锁定的测试证明需要完整/headed，再单独批准完整组合。

| 实物 | 官方 dry-run 地址 | HEAD 压缩体积 | 默认目标目录 |
|---|---|---:|---|
| 完整 Chromium | [Playwright CDN](https://cdn.playwright.dev/builds/cft/147.0.7727.15/mac-arm64/chrome-mac-arm64.zip) → [Google CfT](https://storage.googleapis.com/chrome-for-testing-public/147.0.7727.15/mac-arm64/chrome-mac-arm64.zip) | **173,508,376 B**（165.47 MiB）；HEAD MD5 `RMPwNxnMm7HkkriqT74Xrg==`、CRC32C `JFEheA==` | `~/Library/Caches/ms-playwright/chromium-1217` |
| Headless Shell | [Playwright CDN](https://cdn.playwright.dev/builds/cft/147.0.7727.15/mac-arm64/chrome-headless-shell-mac-arm64.zip) → [Google CfT](https://storage.googleapis.com/chrome-for-testing-public/147.0.7727.15/mac-arm64/chrome-headless-shell-mac-arm64.zip) | **96,491,915 B**（92.02 MiB）；HEAD MD5 `+bzUsfZ2wgIyqSu7gL9Oiw==`、CRC32C `0Fs52w==` | `~/Library/Caches/ms-playwright/chromium_headless_shell-1217` |
| FFmpeg `1011` | [Playwright CDN](https://cdn.playwright.dev/dbazure/download/playwright/builds/ffmpeg/1011/ffmpeg-mac-arm64.zip) → [Microsoft 分发](https://playwright.download.prss.microsoft.com/dbazure/download/playwright/builds/ffmpeg/1011/ffmpeg-mac-arm64.zip) | **1,097,141 B**（1.05 MiB）；本轮未确认独立强摘要 | `~/Library/Caches/ms-playwright/ffmpeg-1011` |

仅 shell + FFmpeg 冷缓存预计 **97,589,056 B（93.07 MiB）**；默认 Chromium 全组合去掉重复 FFmpeg 后 **271,097,432 B（258.54 MiB）**。HEAD 的网络代理可能限制个别跳转：Shell 首次跟随发生 TLS 失败，直接 HEAD 官方 Google 对象后 200。解压准确体积未下载所以 **UNKNOWN**；用相邻版本大小估算，建议下载卷及临时目录可用空间仅 shell **≥1 GiB**、全组合 **≥2 GiB**，证据盘另计。本轮 `df -k` 约 346 GiB 可用（采样，不保证未来）。

## 获准后安装及校验（未执行）

1. 确认包版本/来源 SRI、架构、唯一缓存与临时目录的 realpath/所有权和容量。建议受控项目外私有缓存，设置同一 `PLAYWRIGHT_BROWSERS_PATH` 用于 dry-run、安装、测试及身份记录，拒绝指向任何个人 Chrome 数据目录。不改全局 registry、代理、系统权限或共享缓存。下载前再核对对应 dry-run 与 HEAD，拒绝未知镜像/降级、禁用绕过 TLS；代理日志不得含凭据。
2. **须单独批准的命令**：`PLAYWRIGHT_BROWSERS_PATH=<私有绝对缓存> node /Users/shishanshan/node_modules/playwright/cli.js install --only-shell chromium`。不加 `--with-deps`，不使用可能隐式装包的 `npx`，不全局安装或替换依赖。专用空缓存会包含 FFmpeg；共享缓存虽然已见旧 FFmpeg，是否能复用取决于实际目标根和安装标记。不在共享缓存做 GC/清理。
3. 安装后在**不启动浏览器**前提下验证路径确实在私有根及对应修订目录、普通文件/不可越界、Playwright 安装完成标记、`file` 为 arm64，核对文件模式/包元数据。对 `.app` 验证签名 `codesign --verify --deep --strict`，对 shell 检查签名状态并按来源预期核对；签名/元数据没有授权证明时不直接运行。记录受信下载信息和可执行文件 SHA-256；若有保留官方压缩物且经批准，记录 SHA-256、核对公布的强摘要（若有）和 HEAD 长度/CRC/MD5。MD5/CRC 不能当强来源证明，现场自行计算 hash 只能供后续漂移比较，不能单独证明上游真实性。运行时的实际 Chromium 版本留到 B3 经授权后复核。
4. 风险：访问官方 CDN/Google/Microsoft 外部服务、下载与解压写盘、缓存并发或损坏、旧缓存回收、Gatekeeper/签名差异、供应链/代理替换、FFmpeg 本机原生程序。这一下载不授权浏览器 launch、CDP 或业务浏览；下载和 B3 运行分别确认。
