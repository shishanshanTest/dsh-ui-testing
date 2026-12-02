# A2-1｜禁用安装验收：安装前停止

2026-12-01 13:35–13:41（Asia/Shanghai），当前 `desktop`，DSH Desktop `0.2.2-rc.5` nightly / `3f85d888b1297107937d9bd5b853f7e733e179a4`。**用户已批准指定 Bundle 的安装但不启用；本次因没有证明实时安装器满足网络和第三方脚本边界，在任何变更调用之前停止。** 不是安装失败或安装后禁用。

| 门禁 | 判定 |
|---|---|
| `INSTALL_VERIFIED` | **未执行，未通过**：没有调用 `install_bundle`，无安装返回或日志；正式 Profile 无目标依赖或目录。 |
| `DISABLED_STATE_VERIFIED` | **未验收**：能证明目标未安装、未启用，不能将其等同于“已经安装但未启用”；没有测试性挂载 Host 或启动 Client、Runner。 |
| `PROFILE_CHANGE_VERIFIED` | **五文件不变已验证；安装变化未验收**：末次读回的五个文件大小/mtime/SHA-256 与 A1 一致，无安装写入。 |
| `ROLLBACK_READY` | **前置备份及方案通过，未演练**：四文件原始备份有效；无本次安装变化，没执行卸载、恢复或回滚。 |

## 1. 包和 Profile 快照

目标绝对路径解析为同一 [0.3.0-a2.0 归档](../artifacts/dsh-ui-testing-0.3.0-a2.0.tgz)，2,554,363 字节。重算 SHA-256 `c013c4d0551fca5685e620b61525575d3076b561cae9eba87641ccd6e2d91c0d`；逐一核对 [已验收文件清单](../artifacts/a2-bundle-files.json) 和当前发布源文件字节，501 个唯一普通成员全部匹配。无直接 npm dependencies、无 install/prepare 钩子；唯一 peer 是 `@deepseek-ai/dsh-typert-protocol@0.2.2-rc.5`，Core 1.59.1 随包私有封装。由实际安装版 Plugin Manager 的 `parseInstallSpec` 调用证实接受本地绝对 tarball；没有调用安装操作。

基线实际目录为 `/Users/shishanshan/.dsh/profiles/desktop`。在 13:35:49 采集并在 13:40:53 复核，无漂移，无锁或接管标记，也无 `.plugin-manager/run.json` 在途操作记录。这是时点观测，不保证下一次操作窗口无锁。

| Profile 文件 | 字节 | SHA-256 | 安装前停止后的变化 |
|---|---:|---|---|
| `package.json` | 1450 | `a3b3e486a07a2e18564fb4bd441b1a1cd7aee0ac42aadd3a1f365b6ba7feeb0c` | 无，含 mtime |
| `cordis.patch.yml` | 17510 | `693104cd94bc2ef4b60e49247ce85ebd243b90e802c726d38c7087fe56a34e58` | 无，含 mtime |
| `pnpm-lock.yaml` | 38699 | `d5911b39d8caec8da27de1bed42261ed6dc4dcceb1b7e12137d20462fbca801b` | 无，含 mtime |
| `pnpm-workspace.yaml` | 61 | `ae7c5b68e2f157528e62885804e69e88583897b775e03c86fcbe52feaf498aba` | 无，含 mtime |
| `cordis.yml` | 223 | `c300dcf2ebc5f02062d6591268d29d3db6fe45e0cb138f5467276fe2ba06076e` | 无，含 mtime |

[A1 私有备份清单](</Users/shishanshan/Library/Application Support/UI Testing Preflight Backups/A1-20261201T032828Z-xapw_3h2/A1-manifest.json>) 读回复核：目录 `0700`、四文件 `0600`，四项的字节数和 SHA-256 与 A1 源指纹一致；`cordis.yml` 未复制。无新文件覆盖，没有使用旧快照去恢复任何内容。[A1 完整基线](46-a1-current-profile-baseline.md)。官方只读库存仍为 **28 Bundle、238 插件条目**；不存在 `dsh-ui-testing` Bundle、目标 Profile 直接依赖或 `node_modules` 目录。看到了现有 `hmr`、`dsh-posewear` 等原状态，没有请求重新合成。进程快照未见本插件 Runner/指定 Chromium；没有做浏览器内实际 Slot 或 Remote 调用检查。

## 2. 官方调用、原定参数与阻断点

拟执行但**未执行**的动作如下，实际只调用官方库存读操作和本地 spec 解析：

```json
{"action":"install_bundle","target":"/Users/shishanshan/Downloads/code/deepseekharness_globle/dsh-ui-testing/artifacts/dsh-ui-testing-0.3.0-a2.0.tgz","enabled":false}
```

- [官方工具源码](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/tools.ts#L148-L154>) 明确保留布尔 `false`，透传 `installBundle(...,{enabled:false})`。 [实际 Manager 应用阶段](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1096-L1110>) 对未安装、未选中的 Bundle 不调用 `selectBundle(...,true)`；底层 pnpm `activateNewBundles:false`，仍会 publish/reconcile。**禁用参数本身不是阻断。**
- [Desktop Host 启动参数](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js#L371-L379>) 用本应用 Electron 可执行文件和随包 [pnpm.mjs](</Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/pnpm/bin/pnpm.mjs>)；节点进程观察证实主 Host 参数指向当前 Profile 和该入口，不使用 PATH 上的旧 DSH。 [pnpm 实际调用](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/index.ts#L1028-L1058>) 为 Profile 中的 `pnpm add <spec>` 加 registry 参数，可能 fallback；不强制 `--offline` 或 `--ignore-scripts`。支持 `registry` 不等于阻止网络：锁记录、tarball 来源、代理及整个依赖图仍可影响请求，不能传假的 registry 当网络隔离。成功后兼容性拒绝甚至可能触发[恢复 lock 的第二次 pnpm](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/operations.ts#L544-L561>)。
- Desktop 明确传入的 pnpm 环境没有这两项强制控制；[service pnpm 仍合并 scrubbed Host 环境](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/src/operations.ts#L323-L336>)，不能用 Bash 子 shell 的环境替换已运行的 Host。Profile workspace 无离线和脚本禁止选项，Profile 无 `.npmrc`；只对用户及 bundled pnpmrc 检查对应 policy key，未见明确键，不公开、不复制其他配置。未证明 live Host 最终有等效限制。没有传 `approvedBuilds`、版本豁免或 registry 覆写，也没有用缺少启用保护的 CLI/pnpm 替代官方 manager。工具调用未提供针对首次联网或脚本执行的前置阻断参数，不应以“先安装、再读日志发现”代替约束。

**Plugin Manager 返回：无安装结果（未调用）。** 无实际安装的联网、生命周期、Profile 重合成或 `restart-required` 结果可报告；没有请求重启。候选自身没有 hooks，不能推论 Profile 其它依赖不受 pnpm 影响。没有观测到本任务对其他插件的写入或变更；不能声称已验收安装后对其他插件影响。

## 3. 已验的依赖与待验收的实际安装位置

[最终归档隔离闭包](51-bundle-dependency-closure.md) 已从**解包目录**证明 Host/独立 Runner 都加载私有 Core `1.59.1`，Typert 由 Desktop 安装锚点加载 `0.2.2-rc.5`，不依赖 Home fallback；缓存 Chromium 1217 / FFmpeg 1011 已通过外置指纹验证。当前没有正式安装目录，**本轮没把隔离结果充作正式安装验证**。将来执行时先对目标 `node_modules/dsh-ui-testing` 做成员与私有 realpath 读回，再用独立短期解析探针复核共享模块和缓存（不在实际 Host 挂载、不给 Runner 发送 open、不启动 Chromium）。实际 UI Slot 验收只能在有已授权只读观测面时记录，否则标未验证。

## 4. 恢复 A2-1 的最小缺口与回滚

1. 先获得安装管理器的**有效逐次**离线与禁止第三方脚本约束，或确认用户明确允许当前官方工具可能进行的具体网络解析范围并能阻断未经批准的脚本。不能修改正式 Profile/安装树、替换实时 Host、装额外工具或用默认启用方式绕过。若宿主没有受限接口，保留阻断。
2. 新安装窗口复核基线、锁、同一候选/摘要和状态，再按唯一允许 `enabled:false` 调用。读回仅目标版本新增、`installed=true` / `enabled=false`、无活动 Host/Client/Remote/Runner；记录 Profile 五项及锁文件的实际变化，核对其他插件。如触发异常网络、脚本、未知差异或 `restart-required`，停下，不重试、不重启、不启用。
3. 卸载及恢复均需新授权。若确需回滚，先只读保全管理器日志和文件；用官方 `remove_bundle` 仅目标包并核对活跃层、锁与其他依赖，按同样边界约束 pnpm。只有确认未发生其他合法写入且另获授权时，才考虑从 A1 精确恢复四个文件及原权限，再验证依赖树/运行态；不恢复 `cordis.yml`、不删除浏览器缓存和证据、不覆盖旧备份。不因本次前置停止执行任何回滚。
