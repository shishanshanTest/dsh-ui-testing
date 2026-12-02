# V1 正式安装续作门禁

## 当前候选：0.3.0-v1.1

[不可变 V1.1 归档](../artifacts/dsh-ui-testing-0.3.0-v1.1.tgz)，514 个文件、2,595,057 字节，SHA-256 `d2e0e3635b867d83a591a7dfbf2e595d6d3bfdcabe026ebd022ea2b900d1de4b`。[文件清单/SRI](../artifacts/v1.1-pack-manifest.json)。V1.0 继续保留，不重写其证据。独立专家审查后，新增运行前模型数据提示、启动前显示保存的实际目标、区分同名捕获、为安全错误码提供操作提示；静态目标报告显示真实类型和保存的目标。修改前的[报告负试](../artifacts/v1-static-report-red.log)和修改后的[解包报告实测](../artifacts/b5-host-W4qz1h/summary.json)均保留。

[239 个 Node 合同](../artifacts/v1.1-node-regression.log#L241-L248)、[9 个安装版 Electron/Typert 合同](../artifacts/v1.1-electron-regression.log)、[2 个断网模型合成合同](../artifacts/v1.1-provider-contract.log)通过。最终包真 Chromium： [四种模式](../artifacts/b5-host-khs77g/summary.json)；[仅需求、安全目标、Automation、Visual、活动停用](../artifacts/b5-host-W4qz1h/summary.json)。从[旧验收报告命令](56-v1-release-candidate.md#L26-L40)复跑时将归档换成该版本即可。

## 已证实：同一个原装管理器可在隔离 Host 中即时启用和回退

在 [V1.1 warm-lock 安装](../artifacts/v1.1-warm-install-evidence/summary.json)保留的新私有 Profile 中，直接使用原装 PluginManager、配置编辑器及 HMR 验证已安装的精确 V1.1。[安装文件核验](../artifacts/v1.1-warm-install-evidence/installed-file-verification.json) · [启用/停用执行日志](../artifacts/v1.1-installed-lifecycle.log) · [工装](../packages/dsh-ui-testing/scripts/v1-installed-lifecycle.mjs)。仅本次隔离 Host 的数字回环 HTTP；操作写入限制在隔离根。启用前和停用后通过原装机制读回配置，Profile 始终是合成的；[V1.0 相同流程](../artifacts/v1-installed-lifecycle-r1.log)供历史对照。

1. 原装 Bundle 启用返回 `applied`；安装版 Loader 载入同一个已安装 Host。未配置工作流的裸包通过真实 HTTP 拒绝已认证 Browser Peer 的业务调用。
2. 原装 `configEditor.edit()` 仅保存该 entry 的工作流 opt-in，通过其正常配置校验与 Profile 文件写锁即时应用；真实 Browser Peer 成功，匿名 HTTP 401、已认证非 Browser Peer `FORBIDDEN`。
3. 通过真实 HTTP 创建仅需求 run，0 条验证并且未建浏览器账本；已完成的非索引文件 `NOT_FOUND`。
4. 通过原装编辑器清除 override，原装 Manager 停用返回 `applied` 并撤回旧 Browser 路由；pnpm 未调用。隔离 Profile manifest、两份 YAML、lock、workspace 的 SHA-256 与启用前逐项相同。精确包保留在隔离 Profile、处于已安装未启用。

这不是当前 Desktop 的 Renderer，也没有模型请求。

**追加实测：精确安装态 V1.1 用官方 HMR 停用活动 Chromium。** [首次](../artifacts/v1.1-installed-active-hmr.log)与[复跑](../artifacts/v1.1-installed-active-hmr-repeat.log)一致：通过真实认证 HTTP 启动 Automation，等 SQLite 登记实际 Chromium、Runner 和三个子进程后，直接调用原装 `setBundleEnabled(false)`（不先删配置或自行 dispose）。返回 `applied`；Run 持久化为 `cancelled`、无结果发布、租约释放、所有已登记进程按内核身份复核为已退出；旧认证请求路由不可用。再次启用返回 `applied`，可读原取消记录；最后清除隔离配置并停用，五个 Profile 文件字节恢复。整个流程未调用 pnpm，无正式 Profile/CAS 操作。Host 采用清空后的启动环境和私有目录；未套外层 Seatbelt，因为 macOS 拒绝嵌套运行已由产品约束的 Runner，Chromium 本身仍在产品原有 Seatbelt 隔离内。本实测记录一条未分类 root warning，不把它算作正式发布门禁通过。

## 当前正式 store 限制（只读来源核对，没有探查用户 CAS）

- 只计算现有正式 Profile 五个审计文件摘要并检查三个已知路径。仍与 A1 五项摘要一致；采样时 native 锁、包管理 run 记录和目标安装路径均不存在。采样不授予后续独占。
- 自带 pnpm **11.28.5**：[`store status`](</Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/pnpm/dist/pnpm.mjs#L365937-L365991>) 打开普通 SQLite store index，可创建 WAL/表；缺条目按「未修改」而非缺覆盖处理。因此不能用它证明正式 store 只读或覆盖完整。
- [`--lockfile-only`](</Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/pnpm/dist/pnpm.mjs#L233235-L233253>) 仍进入 store controller，并在部分冻结路径写 wanted lock，跳过固定 tarball 验证；[`add` 会关掉 dry-run](</Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/pnpm/dist/pnpm.mjs#L244439-L244458>)。均不准用来对正式 Profile 试探。
- [`--frozen-store`](</Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/pnpm/dist/pnpm.mjs#L143640-L143645>) 以 immutable SQLite 打开 index，但实际覆盖必需访问对应 CAS 内容。[合成冻结重建](../artifacts/v1-frozen-store-evidence/exit-codes.log)已验证：可读、OS 拒写的私有 store 重建 514 文件，锁和两个私有 CAS 摘要均不变；空 store 则[实际尝试写 blob 后被 OS 拒绝](../artifacts/v1-frozen-store-evidence/negative.log)。不能只凭 flag，也不可对正式 CAS 试冷包。

## 候选通过后，仍需满足的实际前置

| 分支 | 要满足的最小范围 | 不可做 |
|---|---|---|
| 现有依赖覆盖预检 | 如用户同意，审查现有锁限定的 CAS `index.db` 与其引用的包内容，仅内部验证、输出缺失类别和计数；正式 store 只读且写入明确由 OS 拒绝，正式 Profile 始终只读。将获准的 credential-free 输入与受控 `link:` 快照放入可写隔离副本，离线/frozen-store/frozen-lock/no scripts/no pnpmfile。要求 CAS 无并发维护，不能假定 immutable 读到最新 WAL。 | 不遍历或复制与锁无关的缓存，不读 `.npmrc`、登录凭据或会话，不发网、不改真实 store。 |
| 冷候选入 store 与正式安装 | 上一步不等于可写；确认候选是否能够在同一 store 以最小范围导入、旧依赖不会重链/改包、旧正式树不会被重建。若需额外写入用户 CAS 或维护窗口，单独请用户确认具体范围，再由原装官方 Manager（锁、离线、禁构建）保存目标为未启用。随后当前运行中 Manager 即时启用，并通过正常配置编辑接口 opt-in。 | 不用 force、不改 `.modules.yaml`、不用隔离 store 直接接管正式树、不动链接源码，不自行重启或刷新正在工作的 GUI。 |
| 实际 Renderer | 由已合法认证的当前 Desktop 窗口使用原装管理器/UI，验证唯一侧栏、中央面板、配置前拒绝和配置后工作台、查看合成证据、关停及最终再启用。 | 不用独立替代 GUI、提取会话 cookie、挂调试入口或借截图模拟验收。 |
| 真实 DSH 模型 | 给隔离工装通过启动环境投放独立提供方、模型与测试凭据；三个合成任务各一次，随后在正式已挂载 Host 用授权路线验收。 | 不复制桌面密钥；不在聊天或证据中记录密钥；不把合成 SSE 计为模型实测。 |

## 用户侧启动真实模型验收

在 **本机未共享、未录屏的终端**，从项目目录执行下列 Bash 控制块。用测试账户或独立 API key；两个支持的 provider 为 `anthropic` 与 `openai`，模型名填该 key 实际可调用的模型。密钥通过隐藏输入提供，不写 shell 历史、`.env` 或项目文件。不要用聊天、录制或远程终端转发密钥。工装提交三个合成任务，每个模式只启动一次 DSH stream，不自行重试；调用可能计费。不安装插件，也不复用正式 Profile 凭据。

```bash
bash <<'RUN_V1_MODEL'
set +x
set -euo pipefail
umask 077
APP='/Applications/DeepSeek Harness.app/Contents'
ARCHIVE='artifacts/dsh-ui-testing-0.3.0-v1.1.tgz'
PIN='d2e0e3635b867d83a591a7dfbf2e595d6d3bfdcabe026ebd022ea2b900d1de4b'
printf '%s  %s\n' "$PIN" "$ARCHIVE" | shasum -a 256 -c -
NODE_PATHNAME=$(node -p 'process.execPath')
ROOT=$(mktemp -d /private/tmp/dsh-ui-v11-model.XXXXXXXX)
tar -xzf "$ARCHIVE" -C "$ROOT"
IFS= read -r -p 'Provider (anthropic/openai): ' DSH_UI_TEST_V1_PROVIDER </dev/tty
IFS= read -r -p 'Model ID: ' DSH_UI_TEST_V1_MODEL </dev/tty
case "$DSH_UI_TEST_V1_PROVIDER" in anthropic|openai) ;; *) printf 'Unsupported provider\n' >&2; exit 1;; esac
[[ "$DSH_UI_TEST_V1_MODEL" =~ ^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$ ]] || exit 1
IFS= read -r -s -p 'Independent test API key (hidden): ' DSH_UI_TEST_V1_API_KEY </dev/tty
printf '\n' >&2
[[ -n "$DSH_UI_TEST_V1_API_KEY" ]] || exit 1
export DSH_UI_TEST_V1_PROVIDER DSH_UI_TEST_V1_MODEL DSH_UI_TEST_V1_API_KEY
unset A2_SMOKE_ONLY V1_SMOKE V1_SYNTHETIC_PROVIDER_RECEIPT NODE_OPTIONS NODE_PATH
HOME="$ROOT" DSH_HOME="$ROOT/dsh-home" TMPDIR="$ROOT" \
  ELECTRON_RUN_AS_NODE=1 V1_PROVIDER_SMOKE=1 B5_BUNDLE_DIR="$ROOT/package" \
  DSH_INSTALL_DIR="$APP/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh" \
  B5_NODE_EXECUTABLE="$NODE_PATHNAME" \
  "$APP/MacOS/DeepSeek Harness" --no-global-search-paths \
  packages/dsh-ui-testing/scripts/b5-host-e2e.mjs
RUN_V1_MODEL
```

成功时终端会打印 `B5 Host artifacts:` 指向本地验收目录。在会话中只需告知该目录名或结果，不需发密钥。检查三条 `responseSource` 都是 `live-provider`、每模式 `calls:1` 和 `stop:1`、三条 `aiStatus:generated`，且仅需求条目为 `observation:unobserved`、`verified:0`。如果失败，不自动重试；保留该次模式的安全收据。隔离 Host 的成功不替代当前 Desktop Renderer 或正式工作台配置验收。
