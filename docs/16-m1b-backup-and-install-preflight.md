# M1-B0｜安装前基线与备份预检

**状态：`M1-B0 COMPLETE — 等待备份授权；未放行安装`。** 2026-11-30，本地工作区；继续采用 [当前 Desktop 方案](15-m1b-same-desktop-development.md)。本轮仅写本报告；未创建备份、修改 Profile、安装/启用、执行依赖脚本、重启或启动 Chromium。

## 1. 安装前环境基线

- 实测运行会话 `DSH_PROFILE=desktop`，Profile realpath `/Users/shishanshan/.dsh/profiles/desktop`。实物 [Desktop manifest:19–29](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/package.json#L19-L29>) 为 `0.2.2-rc.5` nightly `3f85d888b1297107937d9bd5b853f7e733e179a4`；本轮版本探针 Electron `44.7.0`、Node `24.21.0`、pnpm release 元数据 `11.28.5`、Host 协议 `4`，见 [Desktop runtime:1–16](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/desktop-runtime.json#L1-L16>)。不使用 PATH 上旧 DSH CLI。
- 只读 `plugin_manager list_bundles` 返回总数 **27**；本轮从 offset 2 读取其余 25 个条目，前两项 `dsh-base` / `dsh-web-app` 见当前 manifest 顺序及活动条目。以下列出全部选择与包状态（`installed` 是 Profile 自装属性，安装内置 Bundle 可选中但不计为 Profile 自装）：

| 来源 | 版本与选择 |
|---|---|
| 安装内置，已选中 | `0.2.2-rc.5`：`dsh-base`、`dsh-web-app`、`dsh-experimental-auto-review`、`dsh-experimental-inspector-profile`、`dsh-experimental-terminal-bundle`、`dsh-experimental-session-search`、`dsh-experimental-session-titles-bundle`、`dsh-experimental-badge-skill-bundle`、`dsh-experimental-ralph-bundle`、`dsh-experimental-plugin-market-bundle`、`dsh-experimental-cot-translation-bundle`、`dsh-experimental-tool-worktree`、`dsh-experimental-forge-bundle`（均为 `@deepseek-ai/`）。 |
| Profile 自装，已选中 | `superpowers-dsh@0.4.0`（link 到另一 Profile 的已安装包）；`@deepseek-ai/dsh-subagent-claude-code@0.2.2-rc.5`；`dshmarket@1.80.0`（manifest 范围 `^1.80.0`）；`dsh-posewear@0.1.0`（link 到同级源码）。 |
| Profile 自装，未选中 | `@deepseek-ai/dsh-subagent-codex@0.2.1-rc.5`，工具报告 `incompatible-version`；既有状态，不是本次安装要修的问题。 |
| 安装内置，未选中 | `0.2.2-rc.5`：`dsh-acp-app`、`dsh-headless`、`dsh-sdk-app`、`dsh-sdk-minimal`、`dsh-experimental-voice-input-bundle`、`dsh-experimental-liveshare`、`dsh-cua-bundle`、`dsh-personalized-recommendations`、`dsh-deepseek-chat-import`（均为 `@deepseek-ai/`）。 |

- `list_plugins` 以 offset `0/100/200` 读取了 **237 行**（是总行数，不是启用数）。当前活动证据包括 `plugin-manager`、`hmr`、`client-hmr`、`typert-loader`、`typert-gateway`、`connection`、`ui-plugin-manager`、`ui-sidebar`、`ui-layout`、`dsh-posewear`、`dsh-market`、`superpowers-dsh`、Claude Code 子代理、现有 Session Workbench 与 MCP 行。基础 `tool-plugin-manager` 行未启用（不影响本轮宿主提供的只读库存工具，也**不能证明**未来写入口已放行）。未见 `ui-testing` Fiber 或 `dsh-ui-testing` Bundle；现有 patch 中也未匹配候选包或行 ID。浏览器 DOM 中的活动插槽未检查。正式备份时应导出全页的脱敏库存（Bundle 名、版本、来源类别、选择；插件 ID、模块名、enabled、fiberPhase），不输出配置值或完整带凭据的来源地址。
- 锁文件 v`9.0`，仅 `.` importer，5 个直接依赖同上，129 个 packages / 129 个 snapshots；`excludeLinksFromLockfile:false`。workspace `nodeLinker: hoisted`、`autoInstallPeers:false`，文件中无 `allowBuilds` 条目。Profile 内未见 `.npmrc`，用户 Home 有 `.npmrc`（未读取；不备份、不输出）。全局/用户实际生效的 registry、代理、offline、生命周期策略 **UNKNOWN**。用户补丁含 `!!js`，只做原文内存摘要/哈希，未解析执行表达式，不输出内容。

## 2. 备份文件清单

相对当前 Profile 根；下列五项均为实测普通文件。首四项须在未来批准的变更窗口备份；第五项只监控，不是这次管理操作预期写入对象。

| 文件 | 权限 / 字节 | SHA-256 | 处置 |
|---|---:|---|---|
| `package.json` | `0600` / 1306 | `0337ee63c4ab9280f546d62b514b643a11273f2c21f7af7590071bd0bb3ff83b` | 必备：依赖与有序选择。 |
| `cordis.patch.yml` | `0600` / 17484 | `e867560a0e2813d5c7d8f13946d8844e64a5f3fe13889d4a4c744c53837fd4d9` | 必备但视为可能敏感：精确回滚用原始字节，须额外确认保管；无许可则不复制、不安装。 |
| `pnpm-lock.yaml` | `0644` / 38490 | `5fdabb65fc5ee53d54652841c75ea3bb593258125c49963705efa46057c28a5f` | 必备：精确解析与 link。地址等视为可能敏感。 |
| `pnpm-workspace.yaml` | `0644` / 61 | `ae7c5b68e2f157528e62885804e69e88583897b775e03c86fcbe52feaf498aba` | 必备：管理器失败也可能写构建决策。 |
| `cordis.yml` | `0644` / 223 | `c300dcf2ebc5f02062d6591268d29d3db6fe45e0cb138f5467276fe2ba06076e` | 基线哈希即可，意外改动即停止。 |

另记同一时间窗口的 Bundle/插件全量脱敏库存、5 个直接依赖的实际版本与链接归属、文件 owner/mode 和存在性；配置值只由受保护快照承担。管理器会同时合成 Home 层 patch（[profile-context:74–81](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-app-boot/src/profile-context.ts#L74-L81>)），如后续发现上层覆盖，仅核对目标行及哈希，不修改或顺手备份其它层。禁止复制 Keychain、`.credentials.yaml`、`.env`、Cookie、会话记录、`.npmrc`、整个 Home、`node_modules` 或链接目标。快照保存在 Profile 和项目之外、用户私有且非同步的 `~/Library/Application Support/UI Testing Preflight Backups`，目录 `0700`、文件 `0600`，不上传、不入 Git；保留期限需用户确认。

## 3. 候选包安全检查

[本地 tarball](../artifacts/dsh-ui-testing-0.1.0-m1a.0.tgz) `dsh-ui-testing@0.1.0-m1a.0`，5425 B，SHA-256 `736eba272fbecf7de5c34acea233b6f068ef26f1fbcb2bd5df915694d22653a0`。本轮只读逐一核验 11 个唯一普通成员，无链接或越界路径，全部与工作区逐字节相同：`README.md`、`package.json`、`cordis.patch.yml`、`icon.svg`、`locale/{en,zh}.json`、`lib/client.js`、`src/host/{index,service,typert}.js`、`src/shared/remote.js`。与 [历史闭包](../artifacts/m1a-closure.log) 一致；没重新打包。

[包 manifest:7–20](../packages/dsh-ui-testing/package.json#L7-L20) 要求 DSH `0.2.2-rc.5`、Node `>=24.9.0`；无直接 `dependencies`/`optionalDependencies`，唯一 peer 为宿主已提供的 `@deepseek-ai/dsh-typert-protocol@0.2.2-rc.5`，Client 用宿主 React。[Bundle patch](../packages/dsh-ui-testing/cordis.patch.yml) 只插入 `ui-testing` 行，无现有行覆盖。无 `preinstall/install/postinstall/prepare/prepack/postpack`、`binding.gyp`；`build` 和 `test:unit` 不属于安装生命周期。候选自身无已知构建授权要求。

**不保证网络为空或全程无脚本。** 本地 tarball 不需要下载候选本身；现有 Profile 锁文件无 Typert peer 和候选条目、关闭 auto peer install，但 manager 会运行 Profile 范围内的 `pnpm add`，已有依赖、缓存缺失、链接、外部配置或版本重新解析都可能影响运行。只读抽查 126 个可见已安装 manifest：未见 `preinstall/install/postinstall` 或 `binding.gyp`，但部分既有包声明 `prepare`（如 `dshmarket@1.80.0`）或 `prepack`，不能据此推断 pnpm 将实际调度哪些。实际网络/脚本调度 **UNKNOWN**。管理器 [调用与 pending builds:1031–1069](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1031-L1069>) 未在 `add` 参数中强制 `--offline` 或 `--ignore-scripts`；失败也可能写 workspace 的待决构建项。不能证明实际入口满足已批准的网络/脚本范围就停止，不用试装探测；若要求脚本，先列包名、版本、来源、实际命令和风险，另请批准，不传 `approvedBuilds` 或版本豁免。

## 4. 安装影响与计划

1. **获准后先备份**，核对范围、真实 Profile、包摘要、库存和变更窗口，确保没有并发 Profile 写操作；重新采集快照前后哈希。确认安装入口绑定当前 Host，且确实传递 `enabled:false`。当前工具层的后续写权限及网络/脚本参数是否满足约束 **UNKNOWN**。
2. **另行批准后禁用安装。** 安装版 [tool:148–154](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/tools.ts#L148-L154>) 透传 `enabled:false`，管理 [选择与重新合成:1096–1110](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1096-L1110>) 不选中此前未选中新包，但仍能重合成 Profile，影响同 Profile 的会话。只从明确支持禁用安装的入口调用 `installBundle(<绝对 tarball 路径>, {enabled:false})`。不用默认安装再禁用。验证新包 installed=true、enabled=false、无活动 Host Fiber、Remote、Client 入口；其余 Bundle、补丁及库版本无非预期变化。证据不足不启用。
3. **单独批准后启用并验收。** 用 `setBundleEnabled('dsh-ui-testing', true)`，观察库存和侧栏/中央面板；根据 [HMR 结果:1339–1398](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1339-L1398>) 区分保存成功与 `applied`，`restart-required`、`failed`、覆盖或其它插件 warning 均停下。**资料不证明必需重启，也不保证无需重启。** 如需刷新、重启、切换 Profile 或更换候选摘要，说明影响、重新确认，不自行执行。
4. 获准回滚时先 `setBundleEnabled('dsh-ui-testing', false)`，核对旧调用、Fiber 和 UI 撤除，再 `removeBundle('dsh-ui-testing')` 并核对配置、解析与历史库存；[removeBundle:1148–1179](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1148-L1179>) 的 `stop-profile`/`bundle-in-use` 不应绕过。操作取消若已进入 `too-late`，等待结算再核查，不手工删锁或 `node_modules`。保留并解释非功能性日志/cache 差异。

## 5. 只读 Remote 正向验收方案

**现有候选在当前默认 Home 上必须继续拒绝。** [门禁:12–24、39–44](../packages/dsh-ui-testing/src/host/service.js#L12-L44) 同时要求隔离根匹配并拒绝默认 `~/.dsh` 及真实别名；不改路径、不改配置去伪造隔离，不把 UI 显示 `FORBIDDEN` 判作正向通过。已存在的 [M1-A 正向契约日志](../artifacts/m1a-verification.log#L18-L31) 证明进程内调用链，不证明当前 Desktop 已授权。

若用户明确批准后续设计/开发，可保留**原隔离路径与默认拒绝不动**，新增一条仅限 `overview` 的独立授权分支：Host 侧默认未授权；批准者确认目标真实 Profile、确切新包版本/摘要、用途和短时有效窗口，经可信用户操作显式授予并可立即撤回；校验 Host 确认的 `this.ctx.invocation.peer` 与活跃 `connection.browserPeer` 对象一致、owner、未取消、属于当前激活世代；只接受 `schemaVersion:1`，仅返回非敏感常量 `blocked:true`，不读账户、文件、会话数据，不增加写方法/Agent Tool。到期/卸载/重启后恢复拒绝；请求 DTO、客户端状态、`kind:owner` 单独出现均不授予权限。没有经证实的用户操作、失效/撤回机制，就**不实现或开放该分支**。

[Connection:87–137](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-connection/src/rpc-host.ts#L87-L137>) 表明该 browser Peer 是同 Host 已认证浏览器共享的身份，不能证明是某个窗口或 Session。若授权要求限定单一窗口/人，而无可验证更细身份，则当前 Profile **不满足**，停留在拒绝测试或隔离进程内正向验收；不把 Loopback、UI 可见或 profile 名当成认证。新候选若获批，至少回归默认拒绝、同名不同 Peer、超时/撤回、旧世代、输入伪造、仅固定输出及拒绝后的无副作用，再按新摘要走整个备份和安装门禁。

## 6. 备份与恢复命令（仅计划，均未执行）

未来获准且敏感文件保管范围确认后，在无并发管理操作窗口用下列示例；先核对目标不存在、位于非同步私有目录且路径无符号链接，目录权限和所有者符合要求。库存另以脱敏结构化结果导出，不转储环境/配置内容。

```bash
set -eu
umask 077
P='/Users/shishanshan/.dsh/profiles/desktop'
B="$HOME/Library/Application Support/UI Testing Preflight Backups/<已确认唯一编号>"
[ "$(cd "$P" && pwd -P)" = "$P" ]
# <编号> 换成已确认的唯一目录；父目录须先经人工验证或另行准备。
mkdir -m 700 "$B"
for f in package.json cordis.patch.yml pnpm-lock.yaml pnpm-workspace.yaml; do
  [ -f "$P/$f" ] && [ ! -L "$P/$f" ] || exit 1
  install -m 600 "$P/$f" "$B/$f"
  cmp -s "$P/$f" "$B/$f" || exit 1
done
(cd "$B" && shasum -a 256 package.json cordis.patch.yml pnpm-lock.yaml pnpm-workspace.yaml > SHA256SUMS)
(cd "$B" && shasum -a 256 -c SHA256SUMS)
# 再比较 Profile 四项哈希与采集前基线；有漂移则备份不准用于安装。
```

优先按第 4 节通过管理器恢复。以下只做**恢复比对**，不会输出内容或写回：

```bash
(cd "$B" && shasum -a 256 -c SHA256SUMS)
for f in package.json cordis.patch.yml pnpm-lock.yaml pnpm-workspace.yaml; do
  if cmp -s "$P/$f" "$B/$f"; then printf '%s unchanged\n' "$f";
  else printf '%s review required\n' "$f"; fi
done
```

文件仍有差异时，先三方归因（原快照、本次操作差异、当前状态），只撤本次改动。**不提供可直接批量覆盖活跃 Profile 的命令。** 若确需原样恢复某文件，须另行授权并先安全停用相关 Host、重新核对该文件无并发变更、保留当前快照。命令模板仅针对已经确认可原样恢复的单文件 `FILE`、原权限 `MODE` 和已验证的同目录新临时文件 `STAGED`：`install -m "$MODE" "$B/$FILE" "$STAGED"` → `cmp -s "$B/$FILE" "$STAGED"` → 经复核目标后 `mv "$STAGED" "$P/$FILE"`；依赖树须另以获准管理路径重新对齐，文件复原不是依赖恢复通过。备份/修复过程中不接触其他插件源码、所有权、工作区链接及凭据。

## 7. 待用户确认与暂停点

1. 首先确认**仅备份**：变更窗口、四个文件的范围、敏感 patch/锁文件的私有存储与删除期限，以及是否生成脱敏库存。确认备份不等于安装授权。
2. 另行确认禁用安装的目标/摘要、当前 Host 写入口、网络范围、脚本策略。任何新依赖或构建脚本需具体审查和单独授权。
3. 另行确认启用、UI 验收及停用/卸载；若追求当前 Profile 的成功 `overview`，另批新候选设计；否则接受 `FORBIDDEN` 为正确负例，不记作正向通过。
4. 重启、实际文件恢复、浏览器或其它扩大范围的动作另行批准。**本轮在第 1 项前暂停。**
