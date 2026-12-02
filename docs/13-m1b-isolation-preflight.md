# M1-B 只读预检：当前 Desktop 优先

**修订结论：`ISOLATION_READY_WITH_CONDITIONS` 仅表示就绪做备份与流程确认，不表示当前 Profile 已隔离，也不放行安装或启用。** UI Testing 是树外第三方 Bundle，不是第二个 Desktop 产品。默认继续使用当前 Desktop 与当前 `desktop` Profile；不新建 macOS 用户、复制应用、启动第二实例或使用 VM。详细执行与停止条件见 [同 Desktop 开发计划](15-m1b-same-desktop-development.md)。M1-A 保持 `APPROVED_WITH_CONDITIONS`。

**重要限制：当前 tarball 可作为禁用安装、侧栏/工作台和卸载演练候选，但默认 DSH Home 下的成功 `overview` 被代码明确拒绝，不是待尝试的配置项。** 不改现有 Profile 来绕过，不把 `FORBIDDEN` 当 Remote 正向验收。需另行批准候选版本兼容性修订后才能验收当前 Profile 上的成功只读查询。

### 本轮只读复核

- 会话环境 `DSH_PROFILE=desktop`、目录 `/Users/shishanshan/.dsh/profiles/desktop`；安装为 `0.2.2-rc.5` nightly `3f85d888b1297107937d9bd5b853f7e733e179a4`。当前 Profile manifest 未声明、未选中该包，`node_modules` 无该候选 manifest，Profile patch 未匹配其 ID/包名。此为磁盘基线，不能代替活动 Host/Client 清单。
- [候选 tarball](../artifacts/dsh-ui-testing-0.1.0-m1a.0.tgz) SHA-256 仍为 `736eba272fbecf7de5c34acea233b6f068ef26f1fbcb2bd5df915694d22653a0`。本轮未备份、安装、启用、重启、切换 Profile 或启动浏览器。
- 安装版 Desktop [固定路径:7612–7616](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L7612-L7616>) 和 [活动项目:20359–20369](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L20359-L20369>)、[Host:350–361](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js#L350-L361>) 表明当前 Host 指向启动时的 `<DSH_HOME>/profiles/desktop`；未找到同实例无重启切换任意 Profile 的受支持接口，仍为 **UNKNOWN**。不以另一 Web/CLI Host 冒充当前 GUI，也不以工作区、Agent 或 Session 切换当作 Profile 隔离。

## 历史预检证据（非当前执行方案）

以下保留上一轮独立账号/VM 的实物证据和备选流程，只供审计与将来另行授权参考。其首选建议、测试根配置和创建账号/启动授权顺序不再适用于本轮；有冲突以本页顶部与 [同 Desktop 方案](15-m1b-same-desktop-development.md) 为准。

范围：复读 [隔离设计](11-m1a-isolation.md)、[M1-A 开发记录](12-m1a-development.md)、[构建测试日志](../artifacts/m1a-verification.log) 与 [闭包记录](../artifacts/m1a-closure.log)。只进行了源码、文件、进程元数据和归档校验；没创建用户、没启动第二个 Desktop/Chromium、没安装/启用 Bundle、没读取 Keychain 条目或凭据。只新增本报告。

## 1. 推荐路线与备选

| 方案 | 优点 | 风险与适用条件 |
|---|---|---|
| **独立 macOS 标准用户 + 测试用户私有的同构建签名应用副本** | 使用当前 macOS/arm64 和真实 Desktop，环境差异小；不需要创建 VM。Home、登录会话、默认应用数据和测试 Profile 可分开核验。 | 仍共用内核、物理资源、系统 Keychain/策略、网络栈、LaunchServices 相关系统行为。切换账号会切换前台；不能保证完全无资源竞争。禁止以管理员或从正式会话 `sudo -u` 启动；禁止用共享应用原件做有更新风险的首轮测试；禁止正式账号登录/共享钥匙串/共享工作区。 |
| **独立 macOS VM（备选）** | 更强的文件、进程、端口、Keychain、系统策略与更新隔离；可快照和整机回滚。 | 需要 VM 工具、独立资源、同 build 签名应用与许可，设备性能/权限可能与本机不同；本机 VM 可用性和该构建在 guest 中运行 **UNKNOWN**。关闭共享目录、剪贴板和凭据同步；网络不桥接正式会话。 |

不建议同一 UID 只设 `DSH_HOME`。不直接把同名安装复制到正式用户的 Applications 或修改 bundle ID/签名。将来若授权复制，保留整包签名与同一构建，验证副本和原件不同真实路径、不是符号链接或共享硬链接，副本放测试用户私有路径。共享 [现有应用](</Applications/DeepSeek Harness.app>) 的目录/主可执行文件实测 `0755`、ASAR `0644`、`codesign --verify --deep --strict` 返回 `0`；这是标准用户**有读取/执行候选条件**，不是另一 UID 上已成功启动或共享原件一定不可写的证明。目标用户的有效 ACL、Gatekeeper/MDM、app 副本运行和强更结果均 **UNKNOWN**。

## 2. 隔离机制、实际证据与剩余未知

| 边界 | 已核实的机制或本机证据 | 实机验收前条件 / UNKNOWN |
|---|---|---|
| macOS Home | `stat` 观察正式 UID `501` 的 Home、`Library`、`Library/Application Support`、`Library/Caches`；后面三者是 `0700`。`getconf DARWIN_USER_DIR/CACHE_DIR/TEMP_DIR` 返回当前用户的 `/var/folders/.../{0,C,T}/`，不是测试账号实测。 | 独立标准 UID、在自己的图形登录会话中启动；验证 `id -u`、OS 账号 Home、实际 `$HOME` 和各目录 realpath/所有者，禁止链接、正式 Home 挂载、共享 shell 环境及全盘访问。Home 按用户分开不代表所有系统目录不可共享。测试账号未创建/确认，权限实测 **UNKNOWN**。 |
| Electron `appData` / `userData` / `sessionData` | Electron [44.7.0 app 路径文档](https://github.com/electron/electron/blob/v44.7.0/docs/api/app.md#L623-L651)：macOS `appData` 为 `~/Library/Application Support`，默认 `userData=appData/应用名`，Session 数据默认依附 `userData`。[固定版本源码](https://github.com/electron/electron/blob/v44.7.0/shell/app/electron_main_delegate.cc#L250-L259) 启动早期应用 `--user-data-dir`；它**不改变** `appData`。实际 [Desktop 主进程:20058–20067](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L20058-L20067>) 启动早期从 `userData` 读 locale；[设置路径:7310–7321](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L7310-L7321>)、[插件操作日志:20151–20156](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L20151-L20156>) 证明 Desktop 本身实际使用该目录。 | 测试账号用与 `DSH_HOME` 不重叠的绝对 `--user-data-dir`；检查实际进程、测试路径产物归属及默认会话数据，不能仅以参数字符串当运行证据。真实 `appData/userData/sessionData` 验收 **UNKNOWN**，如无法安全取证则不放行。 |
| Electron 单实例锁 | Electron [固定源码:1064–1093](https://github.com/electron/electron/blob/v44.7.0/shell/browser/api/electron_api_app.cc#L1064-L1093) 将 `DIR_USER_DATA` 交给 `ProcessSingleton`。本机 [Desktop:14459–14465](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L14459-L14465>) 明确抢锁失败退出并可由旧实例聚焦。**绑定目录，不是仅按 UID 或 Bundle ID。** | 启动前证明 realpath 不同；不可刻意尝试争用正式实例；在测试会话验证测试 window/Host PID 与正式 UID/PID 分开。macOS 对同 bundle ID 的 URL 处理及前台行为在目标环境仍 **UNKNOWN**。 |
| DSH Profile 与配置锁 | 实物 [路径:7593–7616](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L7593-L7616>) 使用 `<DSH_HOME>/profiles/desktop`；[锁:11492–11538](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L11492-L11538>) 按 Profile realpath 独占创建 `lock`，非普通文件/活跃 PID 拒绝；这是**配置操作锁**，不等于 Electron 单实例锁。初始化写 manifest、空 patch、pnpm workspace，默认 `hoisted`、`autoInstallPeers:false`，[实物:11291–11326](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L11291-L11326>)。 | 独立测试根下单独的 `profiles/desktop`、`node_modules`、配置、锁文件、下载及包管理缓存。禁止复制正式 Profile、链接到源码或使用 PATH `dsh`。真实启动自举、Profile Resolver 和插件加载 **UNKNOWN**。 |
| Keychain / 凭据 | 本机 [security 手册:1657–1667](</usr/share/man/man1/security.1#L1657-L1667>) 区分当前用户默认钥匙串和系统/公共域；文件权限检查仅证实两类目录存在，未枚举任何凭据。DSH [credentials-local:65–91](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-credentials-local/src/index.ts#L65-L91>) 默认把文件型凭据定位在 `DSH_HOME`，同时 [fallback:3–9](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-credentials-local/src/index.ts#L3-L9>) 可读取环境和 `.env`；Desktop [登录 shell:20370–20381](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L20370-L20381>) 会采样会话环境。 | 不同登录用户/钥匙串不等于隔离系统证书和公共钥匙串。禁 Apple ID/iCloud 同步、禁止导入钥匙串或正式登录、以空测试 cwd/干净 login shell 开始；不打印环境值。若必须登录，另审测试身份和权限。测试账户 Keychain 实际使用及产品账号启动需求 **UNKNOWN**。 |
| 缓存、更新、日志、临时文件 | 实物 [updater 缓存目录:6–18](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/node_modules/electron-updater/out/AppAdapter.js#L6-L18>) 用用户 Home，拼接 [app-update.yml:1–4](</Applications/DeepSeek Harness.app/Contents/Resources/app-update.yml#L1-L4>) 的缓存子目录；[Desktop:14734–14739](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L14734-L14739>) 关闭自动下载和退出安装，但 [启动检查:21712–21765](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L21712-L21765>) 仍可发起普通与强更检查，且 [更新安装分支:14897–14904](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L14897-L14904>) 可执行 `quitAndInstall`。Electron [macOS 日志源码](https://github.com/electron/electron/blob/v44.7.0/shell/browser/api/electron_api_app_mac.mm#L20-L27) 用 `NSHomeDirectory()/Library/Logs/<bundle name>`，并非都在 `userData`；[Desktop:20359–20363](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L20359-L20363>) 会清理所属日志目录，并可指定 update journal；[文件拖拽:12510–12513](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L12510-L12513>) 用 `app.getPath('temp')`。 | 使用私有副本；不点击更新、不授予管理员权限、不修改发行包。先批准出站策略，默认只做回环、无业务联网；测试前核对测试 UID 的缓存/日志/temp 和 pnpm store，不沿用共享路径。能否在该 packaged build 完全关闭检查、网络受限时能否进入工作台、native updater/崩溃转储的全部路径 **UNKNOWN**。若强更阻断或不满足出站策略，停止、不绕过。 |
| 正式 Desktop 当前状态 | 两次只读 `ps` 均见正式 UID `501` 的 Desktop PID `35055` 和 Host PID `35618`（后者 PPID `35055`）。安装版 [Host:350–379](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js#L350-L379>) 绑定 `127.0.0.1`、端口 `0`，不会通过固定主端口选择正式 Host，但回环网络不是 UID 隔离；启动还会 [注册 `dsh` 协议:21632–21641](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/lib/main.js#L21632-L21641>)。 | 测试中不得打开正式 GUI URL、`dsh://`、正式锁或 PID，不验证访问正式服务。正式实例不应被停止/替换/聚焦；以进程树、app 指纹和关键正式配置的只读元数据/哈希（如获准取证）做前后对照。未做双会话测试，正式运行是否完全不受影响仍 **UNKNOWN**。 |

## 3. Bundle、版本与安装前依赖

- [候选 tarball](../artifacts/dsh-ui-testing-0.1.0-m1a.0.tgz) `dsh-ui-testing@0.1.0-m1a.0`，**5425 B**。本轮 Python 只读检查：11 个唯一普通文件，无链接/越界路径，内容逐字节匹配当前包；SHA-256 `736eba272fbecf7de5c34acea233b6f068ef26f1fbcb2bd5df915694d22653a0`；SRI `sha512-hPZ94bgMPdRZ2w7sOZTVIJBZ6YcqwxLPac/E04XFfwiFMHJ13qp2ahrHVb844eqW3ymtk0XCEmU3mt1YseW13A==`，与 [打包日志:34–42](../artifacts/m1a-verification.log#L34-L42) 一致。校验证明手头候选一致，不等于签名发行或安装成功。实物 [ASAR manifest:19–29](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/package.json#L19-L29>) 是 nightly `3f85d888b1297107937d9bd5b853f7e733e179a4`，本轮 ASAR SHA-256 `6f019878f523428f452957dbaad601c6468051df4093eda8af751ec65226f88e`；副本需复核相同内容和签名。
- [Bundle manifest:7–20](../packages/dsh-ui-testing/package.json#L7-L20) 固定 DSH `0.2.2-rc.5`、Node `>=24.9.0`，与安装 release Node `24.21.0`、pnpm `11.28.5`、Cordis `4.1.0` 一致；`web` Client 使用宿主 React。没有直接 `dependencies`/`optionalDependencies`；唯一 peer `@deepseek-ai/dsh-typert-protocol@0.2.2-rc.5` 已存在于 [安装共享包描述](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/desktop-runtime.json>)。同版 resolver [安装路由及声明 peer:627–653](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-app-boot/src/profile-resolution/resolver.ts#L627-L653>) 提供复用依据；M1-A 模拟 import hook 仍不是实际 tarball 安装解析。**测试 Profile 的实际 pnpm 下载/解析计划和离线是否可安装 UNKNOWN**；“离线 tarball”仅指本地包本身。
- 包仅声明 `build` 与 `test:unit`，没有 `preinstall/install/postinstall/prepare/prepack/postpack` 或 `binding.gyp`。只读逐级检查现有 peer 及可解析的当前平台依赖 manifest，包括 `dsh-brand@0.2.2-rc.5`、`zod@4.6.6`、`cordis@4.1.0`、`@standard-schema/spec@1.1.0` 和 macOS arm64 的 `node-addon-require-builtin-darwin-arm64@0.1.9`，未发现这些已安装副本的安装脚本；最后一项含**预编译原生件**，不等于“没有原生代码”。异平台可选件本机未安装，实际后续获取的 dist/构建脚本 **UNKNOWN**。不批准 `approvedBuilds` 或 `allowBuilds`；若安装计划拉取未核实包、要求脚本或更新策略，停止并逐项报告包名、版本、来源、脚本及风险。离线/禁脚本选项在正式选定的管理调用路径上仍需确认。
- **已消除一项接口未知：**安装版 [Plugin Manager tool:148–154](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/tools.ts#L148-L154>) 明确透传 `enabled:false`；[管理服务:1096–1110](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1096-L1110>) 对新安装且未预选中的包不加入启用列表。参数省略则默认启用。真实测试会话能否访问该同版工具/Remote、安装态是否确实保持禁用仍 **UNKNOWN**。不能调用本会话的管理工具替代目标会话，也不能先默认安装再禁用。

## 4. 未来执行顺序（本报告不授权执行）

1. **建环境门禁：**用户另行批准创建标准测试用户及暂存已验证签名副本，或提供已存在且获准使用的测试账号。进入它自己的图形登录会话，核对 UID、Home、真实目录、权限及出站策略；不使用 `sudo -u`、`open -n`、正式用户 URL 或继承环境。建议从空测试工作目录以签名副本的绝对可执行文件启动，进程级 `DSH_HOME=<测试用户私有的非默认 .dsh 根>`，以 `--user-data-dir=<该账号另一独立绝对目录>` 传给 Electron；生产不做任何修改。**非默认根不是可选优化：**[Host 授权开关:12–24](../packages/dsh-ui-testing/src/host/service.js#L12-L24) 会拒绝当前用户默认 `~/.dsh` 及别名，即使当前用户是测试账号。
2. **独立启动门禁：**仅获准后才启动一次测试 Desktop。让应用自己创建新 Profile，而不是手工复制正式配置。确认 UID、Desktop→Host 父子关系、测试 profile/userData/锁真实路径、仅回环的测试动态端口和单独窗口；不得打印带认证参数 URL。记录正式实例元数据前后不变。若触发授权、更新、非测试窗口或越界事件，立即退出测试实例并停止。
3. **独立安装门禁：**仅在确认测试 Host 后，由该会话对其 Profile 运行 `install_bundle(target=<测试用户私有 tarball 绝对路径>, enabled=false)` 或同版 `installBundle(spec,{enabled:false})`。在空测试 Profile 先检查该 Bundle 不存在/未选中；核对缓存、写入路径和安装计划后另行执行。保存版本、依赖/脚本结果与库存，要求 `installed=true`、`enabled=false`、无该 row 的活动 Host/Client。若目标通道不支持禁用安装或状态不符，停止，不走默认 UI 安装。
4. **独立启用门禁：**单独批准后，仅给测试 Profile 的 `ui-testing` 行配置与 Profile 一致的 `isolatedTestHome`（本机默认 Home 不能用），并用测试会话 `setBundleEnabled` / `set_bundle` 启用。记录 `application` 与活跃 row；如果 `restart-required`，不自动重启、另确认。授权确认后才允许写这份测试配置。
5. **独立真实 Desktop E2E 门禁：**只测 Desktop 内嵌 UI：侧栏恰好一个入口、中央页面、正常 `overview({schemaVersion:1})` 返回 `blocked:true`、真实认证链下的拒绝路径和只读约束；同一 Host 的认证浏览器 Peer 不等价于按窗口隔离。对权限负例使用合成测试主体，不绕过认证。采集非敏感日志及经批准的截图；无需启动外部 Chromium、连接 CDP 或访问业务站点。真实 `enabled→disabled` 验证入口消失、旧调用拒绝，再验证卸载与重启后的状态；停用/移除也须在验收授权中明确。M1-A 的 [7+7 日志](../artifacts/m1a-verification.log#L3-L31) 是历史进程内/模拟证据，不充当本组结果。

## 5. 回滚与停止条件

- 预检不符或启动重定向：不安装；只退出已核实为测试 UID/父子树的测试实例，不触碰正式进程或锁。发现正式 PID/配置异常，停下记录，不自动“修复”。
- 安装失败：优先同一测试管理器等待/取消；[取消与回滚:1115–1140](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1115-L1140>) 说明应用阶段可能 `too-late`。等待结束、复核 manifest/lockfile 和库存，不删活锁。
- 已安装/已启用：获准后在测试环境先停用，确认 Remote/插槽撤除，再移除 [removeBundle:1142–1165](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1142-L1165>)；遇 `stop-profile` 或 `bundle-in-use` 不强删。可在测试 Host 正常退出后按已批准的测试快照恢复。正式 Profile 和应用原件不是回滚目标。
- 清理账号、副本、缓存/证据或 VM 快照需另行授权；先核实测试根 realpath、UID、所有权和没有进程，默认保留必要的合成日志，不导出凭据。VM 回滚不得包含正式目录或外部共享盘。

## 6. 后续授权（逐项申请，当前均未授权）

当前结论只允许准备进入**环境核验**，不在本报告一并发起授权。每次需满足前一门禁后再单独请求：

1. **创建独立 macOS 标准测试用户**（若没有可复用且已获准的账户），明确账号范围；不等同于授权登录、复制应用、启动或改变系统网络。应用副本暂存/权限、任何网络策略改动如需要，另行明示。
2. **启动测试 Desktop**：账户、真实路径、签名构建与出站策略已确认后，单独授权。
3. **安装 Bundle（不启用）**：仅当启动证明实际命中测试 Host，且包计划、禁用安装通道、无脚本要求可确认时单独授权；若存在脚本另报明细。
4. **启用插件**：安装后库存证明禁用，确认测试 `isolatedTestHome` 的配置写入范围，再单独授权。
5. **真实 Desktop E2E**：启用后单独授权，只包括前述只读 UI/Remote 测试；停用/卸载、重启、证据留存/销毁如纳入应显式点明。

**暂停点：本轮不申请打包式授权，不启动、安装、启用或开始浏览器/插件开发。**
