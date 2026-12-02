# B2｜官方 Chromium 下载与静态核验

**`DOWNLOAD_VERIFIED`（下载、发布对象比对与落盘校验；没有启动或执行浏览器版本命令）。** 不授权 B3。主证据：[全部文件清单](../artifacts/chromium-1217-static-files.json)、本轮 Playwright 官方安装命令输出、静态 `file` / `otool` / `codesign`、官方归档校验和逐文件比对。

## 来源、范围与落点

本机解析的 [Playwright manifest](</Users/shishanshan/node_modules/playwright/package.json>) 和 [playwright-core 浏览器清单](</Users/shishanshan/node_modules/playwright-core/browsers.json>) 为 `1.59.1`、macOS arm64，配套 Headless Shell 147.0.7727.15 revision `1217` 与 FFmpeg revision `1011`。下载前 `df -k` 有 `358,258,476 KiB` 可用（≥1 GiB）；目标未存在，以当前 UID、`0700` 创建私有根 `/Users/shishanshan/Library/Caches/dsh-ui-testing-playwright-1.59.1/`，不覆盖系统 Chrome 或共享 Playwright cache。

执行：`PLAYWRIGHT_BROWSERS_PATH=/Users/shishanshan/Library/Caches/dsh-ui-testing-playwright-1.59.1 node /Users/shishanshan/node_modules/playwright/cli.js install --only-shell chromium`。移除下载镜像覆盖和 TLS 跳过环境变量；未用 `npx`、`--with-deps`。退出 0，两个 revision 目录均有 `INSTALLATION_COMPLETE`。静态解析器返回目标私有路径。没有 npm 包安装/全局配置写入。

| 官方对象 | 字节数与校验 | 证据 |
|---|---|---|
| Headless Shell [Playwright CDN](https://cdn.playwright.dev/builds/cft/147.0.7727.15/mac-arm64/chrome-headless-shell-mac-arm64.zip) → [Google CfT](https://storage.googleapis.com/chrome-for-testing-public/147.0.7727.15/mac-arm64/chrome-headless-shell-mac-arm64.zip) | `96,491,915 B`，官方对象 MD5 `+bzUsfZ2wgIyqSu7gL9Oiw==`、CRC32C `0Fs52w==` | Playwright 默认会删除临时 ZIP（[实现:53–81](</Users/shishanshan/node_modules/playwright-core/lib/server/registry/browserFetcher.js#L53-L81>)）；批准的同一官方对象另经临时只读读取比较，长度/MD5/CRC32C 全匹配，17 个归档文件逐 SHA-256 与已安装内容一致；归档现场算 SHA-256 `92e16fab914827a637607e46468b4360ebd2d30bbad06044d333bb5c0ceb3319`。 |
| FFmpeg [Playwright CDN](https://cdn.playwright.dev/dbazure/download/playwright/builds/ffmpeg/1011/ffmpeg-mac-arm64.zip) → [Microsoft 分发](https://playwright.download.prss.microsoft.com/dbazure/download/playwright/builds/ffmpeg/1011/ffmpeg-mac-arm64.zip) | `1,097,141 B`；HEAD 未见 MD5 / Digest；ETag 不是独立摘要 | 读取同一官方对象进行内存比对：长度与 ZIP 成员 CRC 校验通过、2 个归档文件与安装内容逐 SHA-256 一致；归档现场算 SHA-256 `7d77eb0d44b59acc4065faa2476c0df1a242cc904c346f820626818c953c5277`。 |

安装对象合计 **97,589,056 B (93.07 MiB)**；归档完整性复核各额外读取一次，未留第二份持久安装。24 个私有缓存普通文件（含完成标记和元数据）总计 `200,962,127 B`，全部大小和 SHA-256 已记录、无符号链接。官方传输、匹配的归档对象与一致内容是证据；MD5/CRC32C 不是密码学发布签名，现场 SHA-256 只能作为完整性标识，没有官方独立强摘要时不能单独证明发布者真实性。

| 主文件（相对于私有根） | 字节 | SHA-256 |
|---|---:|---|
| `chromium_headless_shell-1217/chrome-headless-shell-mac-arm64/chrome-headless-shell` | 156668208 | `a8a0ac2829aeaa132389b001640fb835bdc93a49fb7f26af0c3de0df3ee4d66f` |
| `ffmpeg-1011/ffmpeg-mac` | 2580312 | `662398c99429f5493ff0ff40cdcd97ea25132addcbdedafd0741389964147825` |

两者 `file` 是 Mach-O 64-bit arm64，`otool -hv` 是 `ARM64 EXECUTE`，`codesign --verify --strict` 均退出 0，`codesign --display` 均 ad-hoc、TeamIdentifier 未设置，不当官方身份签名。浏览器版本是 registry/归档元数据，**运行版本与行为本轮未测试**。macOS 上 Playwright 安装的依赖验证只对 Linux/Windows 执行适配检查，见 [实物逻辑:960–965](</Users/shishanshan/node_modules/playwright-core/lib/server/registry/index.js#L960-L965>)。

**停止点：**未启动 Headless Shell / Chromium、未运行其 `--version`、未连接 CDP、未在浏览器打开 HTML 或 E2E、未安装 Bundle 或写 Profile。B3 要求受控真实 runner 背景与另行运行/点击授权，见 [下一阶段](28-next-development-plan.md)。