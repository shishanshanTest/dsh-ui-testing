# P0-03：PNG 证据完整性

## 范围

本项核验的是 Explorer 的证据写入与读回，不是截图真实性或视觉对比。组合测试使用内存中的合成 HTML 字符串及模拟 Playwright，走实际 adapter → BrowserManager → Explorer → Evidence Store，并在临时目录真实写入、读取和篡改文件。**真实 Chromium 启动、真实页面加载及真实截图均为 0 次**；没有打开磁盘 HTML 样本，没有安装依赖。

## 验证契约

- [`validatePng`](../packages/dsh-ui-testing/src/explorer/png.js) 使用 Node 内置 zlib，不渲染或重编码 PNG。文件上限 8 MiB；宽、高均为 1–4096；最多 4096 个块；含每行过滤字节的解压上限为 16 MiB，且每次解压再受 IHDR 推导出的**精确**行数据长度限制。
- 接受非隔行、8-bit 的灰度、RGB、灰度加 alpha、RGBA；测试覆盖合成 RGB/RGBA，旧有灰度加 alpha 样本仍兼容。拒绝索引色、16-bit、Adam7 隔行、APNG 和未知关键块。校验块边界、类型、CRC-32、单一首块 IHDR、连续 IDAT、末尾 IEND、zlib 输入全部消耗、解压长度与每行过滤类型（0–4）。辅助块只核验封装及 CRC，不解释或解压其内容。本项不恢复像素、不校验所有辅助块语义，也不是通用 PNG 解码器。
- [`createEvidenceStore`](../packages/dsh-ui-testing/src/explorer/evidence.js) 先验证 PNG 再写当前页文件；原始字节不改动。页清单保留 `kind`、固定文件名、`mediaType`、字节数和 SHA-256；`result.json` 仍通过固定的页清单名建立索引。提交结果前，存储从受信的保留目录重读并按写入时保留的私有元数据核验被索引的页清单和 PNG；失败时不生成结果索引，部分文件可能保留。
- 原存储对象的 `verifyPngEvidence()` 可在结果提交后再次验证结果索引、所引用的页清单与 PNG；返回成功或拒绝，未提交时拒绝。使用保留的文件名和预期字节数而不是按磁盘索引指示访问路径；读回拒绝符号链接和非普通文件。只验证 PNG 和关联索引，不重读 DOM、ARIA 或控件附件。校验限于原存储对象和受信文件系统，不提供跨进程重新打开、签名、抗并发篡改或崩溃持久性保证。SHA-256 匹配不证明截图来源。

## 复验

在仓库根目录运行：

```sh
node --test packages/dsh-ui-testing/tests/playwright-adapter.test.mjs packages/dsh-ui-testing/tests/explorer.test.mjs
```

[组合测试](../packages/dsh-ui-testing/tests/playwright-adapter.test.mjs) 独立读取并对比 mock 返回的原始合成字节、CRC、扫描行、页清单和结果索引，同时覆盖 CRC 损坏、合法 CRC 下的无效压缩流和超长输出、行长与过滤字节错误、同长度有效 PNG 的 SHA-256 不匹配及提交后索引、页清单或文件尺寸不匹配。旧用例保留；读取磁盘 HTML 样本的独立测试不属于本次复验范围。
