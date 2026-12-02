#!/bin/bash
# Run the installed DSH adapter and real synthetic Chromium against the exact V1.1 archive.
# Requires a private Chromium cache provisioned as documented; never reads real model credentials.
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")/../../.."
proof=$(mktemp -d /private/tmp/dsh-v1-provider-proof.XXXXXXXX)
archive=artifacts/dsh-ui-testing-0.3.0-v1.1.tgz
printf '%s  %s\n' d2e0e3635b867d83a591a7dfbf2e595d6d3bfdcabe026ebd022ea2b900d1de4b "$archive" | shasum -a 256 -c -
tar -xzf "$archive" -C "$proof"
electron='/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness'
env -i PATH=/usr/bin:/bin HOME="$proof" TMPDIR="$proof" LANG=C \
  DSH_UI_TEST_V1_PROVIDER=anthropic DSH_UI_TEST_V1_MODEL=claude-sonnet-4-5 \
  DSH_UI_TEST_V1_API_KEY=synthetic-v1-workflow-key V1_SYNTHETIC_PROVIDER_RECEIPT="$proof/calls.jsonl" \
  V1_PROVIDER_SMOKE=1 B5_BUNDLE_DIR="$proof/package" \
  DSH_INSTALL_DIR='/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh' \
  B5_NODE_EXECUTABLE="$(node -p 'process.execPath')" ELECTRON_RUN_AS_NODE=1 \
  "$electron" --no-global-search-paths --import ./packages/dsh-ui-testing/tests/fixtures/v1-synthetic-provider.mjs \
  packages/dsh-ui-testing/scripts/b5-host-e2e.mjs
node --input-type=module - "$proof/calls.jsonl" <<'JS'
import fs from 'node:fs';
import assert from 'node:assert/strict';
const receipt=process.argv[2];
const rows=fs.readFileSync(receipt,'utf8').trim().split('\n').map(JSON.parse);
assert.deepEqual(rows,[
  {mode:'requirement',requirements:true,observations:false,externalRequest:false},
  {mode:'discovery',requirements:false,observations:true,externalRequest:false},
  {mode:'hybrid',requirements:true,observations:true,externalRequest:false},
]);
console.log('Synthetic provider receipts:',receipt);
JS
