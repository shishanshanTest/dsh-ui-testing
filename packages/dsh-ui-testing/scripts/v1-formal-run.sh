#!/bin/bash
set -eo pipefail
umask 077
cd -- "$(dirname -- "$0")/../../.."
electron='/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness'
stage=$(mktemp -d /private/tmp/dsh-v1-formal.XXXXXXXX)
candidate=${1:-v1.1}
case "$candidate" in v1.1|v1.2|v1.3|v1.4) ;; *) exit 2;; esac
/usr/bin/install -m 400 packages/dsh-ui-testing/scripts/v1-formal-install.mjs "$stage/install.mjs"
ELECTRON_RUN_AS_NODE=1 "$electron" --no-global-search-paths packages/dsh-ui-testing/scripts/v1-formal-stage.cjs "$stage" "$PWD/artifacts/dsh-ui-testing-0.3.0-$candidate.tgz" "$PWD/artifacts/$candidate-candidate-derived-cafs.json"
printf 'RUN_LOG=%s\n' "$stage/run.log"
cd -- "$stage"
run(){ /usr/bin/sandbox-exec -f "$stage/policy.sb" /usr/bin/env -i ELECTRON_RUN_AS_NODE=1 DSH_FORMAL_STAGE="$stage" "$electron" --no-global-search-paths "$stage/install.mjs" "$@"; }
run preflight
run > "$stage/run.log" 2>&1
