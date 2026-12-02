#!/bin/bash
# Disposable pnpm rehearsal. Takes only the verified candidate archive; never
# consults a formal profile, real store, or credential source.
set -euo pipefail
umask 077
archive=${1:?usage: bash v1-isolated-frozen-store.sh /absolute/path/to/archive.tgz}
[[ "$archive" == /* && -f "$archive" ]]
expected=ad8c6c77b1ded80c32dc2663f86c5b0b5a2da78b645493b586a1dd482f23e7e3
actual=$(/usr/bin/shasum -a 256 "$archive"); [[ ${actual%% *} == "$expected" ]]
app='/Applications/DeepSeek Harness.app/Contents'
electron="$app/MacOS/DeepSeek Harness"
pnpm="$app/Resources/runtime/primary-runtime/dependencies/pnpm/bin/pnpm.mjs"
root=$(/usr/bin/mktemp -d /private/tmp/dsh-v1-frozen.XXXXXX)
printf 'ROOT=%s\n' "$root"
mkdir -p "$root"/{home,tmp,cache,config,data,inputs,seed,rebuild,negative,empty-seed,store,empty-store}
archive_copy="$root/inputs/dsh-ui-testing-0.3.0-v1.0.tgz"
cp "$archive" "$archive_copy"
[[ -n "$HOME" && "$HOME" == /Users/* ]]
cat > "$root/seed.sb" <<EOF
(version 1)
(allow default)
(deny network*)
(deny file-write*)
(allow file-write* (subpath "$root") (literal "/dev/null"))
(deny file-read* (subpath "$HOME"))
EOF
cp "$root/seed.sb" "$root/frozen.sb"
cat >> "$root/frozen.sb" <<EOF
(deny file-write* (subpath "$root/store") (subpath "$root/empty-store"))
EOF
for d in seed empty-seed; do
  printf '%s\n' '{"name":"dsh-v1-frozen-private","private":true}' > "$root/$d/package.json"
  printf '%s\n' 'packages:' '  - .' 'nodeLinker: hoisted' 'autoInstallPeers: false' > "$root/$d/pnpm-workspace.yaml"
done

confined() {
  local phase=$1 project=$2 store=$3; shift 3
  ( cd "$root/$project"; /usr/bin/env -i PATH=/usr/bin:/bin HOME="$root/home" TMPDIR="$root/tmp" \
    XDG_CONFIG_HOME="$root/config" XDG_DATA_HOME="$root/data" XDG_CACHE_HOME="$root/cache" \
    ELECTRON_RUN_AS_NODE=1 /usr/bin/sandbox-exec -f "$root/$phase.sb" "$electron" --expose-internals --no-global-search-paths "$@" )
}
run_pnpm() {
  local phase=$1 project=$2 store=$3; shift 3
  confined "$phase" "$project" "$store" "$pnpm" --offline --ignore-scripts --ignore-pnpmfile \
    --store-dir "$root/$store/v11" --cache-dir "$root/cache" --package-import-method=copy "$@"
}
hash_tree() {
  ( cd "$root/$1"; /usr/bin/python3 - <<'PY'
from pathlib import Path
import hashlib
for path in sorted(Path('.').rglob('*')):
    if path.is_symlink(): print('symlink', path, path.readlink())
    elif path.is_file(): print(hashlib.sha256(path.read_bytes()).hexdigest(), path)
    elif path.is_dir(): print('directory', path)
    else: raise RuntimeError(f'unexpected store entry: {path}')
PY
  )
}
verify_copy() {
  ( cd "$root/rebuild"; /usr/bin/python3 - "$archive_copy" <<'PY'
from pathlib import Path, PurePosixPath
import json, sys, tarfile
root = Path('node_modules/dsh-ui-testing').resolve(strict=True)
assert root.is_relative_to(Path.cwd())
seen = set()
with tarfile.open(sys.argv[1]) as tar:
    for entry in tar:
        rel = PurePosixPath(entry.name)
        assert entry.isfile() and rel.parts[0] == 'package' and '..' not in rel.parts
        path = root.joinpath(*rel.parts[1:])
        assert path not in seen and path.resolve(strict=True) == path
        assert tar.extractfile(entry).read() == path.read_bytes()
        seen.add(path)
assert {p for p in root.rglob('*') if p.is_file()} == seen
print(json.dumps(dict(matchedRegularFiles=len(seen), extraRegularFiles=0)))
PY
  )
}

run_pnpm seed seed store --version > "$root/pnpm-version.log" 2>&1
[[ $(<"$root/pnpm-version.log") == '11.28.5' ]]
run_pnpm seed seed store add "$archive_copy" > "$root/seed.log" 2>&1
run_pnpm seed empty-seed empty-store install > "$root/empty-seed.log" 2>&1
# An empty install opens the index but may not populate the `files` directory.
mkdir -p "$root/empty-store/v11/files"
for p in rebuild negative; do
  cp "$root/seed/package.json" "$root/seed/pnpm-lock.yaml" "$root/seed/pnpm-workspace.yaml" "$root/$p/"
  [[ ! -e "$root/$p/node_modules" ]]
done
hash_tree store > "$root/store-before.sha256"
hash_tree empty-store > "$root/empty-store-before.sha256"
confined frozen rebuild store -e '
 const fs=require("node:fs"), net=require("node:net");
 (async()=>{
   for(const path of process.argv.slice(1)) {
     fs.accessSync(path+"/index.db", fs.constants.R_OK);
     let denied=false; try {fs.writeFileSync(path+"/write-probe","x",{flag:"wx"});} catch(e) {denied=["EPERM","EACCES","EROFS"].includes(e.code);}
     if(!denied) throw Error("CAS write boundary not established");
   }
   await new Promise((ok,fail)=>{const s=net.connect({host:"127.0.0.1",port:9});s.once("connect",()=>{s.destroy();fail(Error("Unexpected connection"));});s.once("error",e=>["EPERM","EACCES"].includes(e.code)?ok():fail(e));});
   console.log("CAS_READABLE CAS_WRITES_DENIED NETWORK_DENIED");
 })().catch(e=>{console.error(e);process.exitCode=1});
' "$root/store/v11" "$root/empty-store/v11" > "$root/boundary.log" 2>&1
positive=0; negative=0
run_pnpm frozen rebuild store --frozen-store install --frozen-lockfile > "$root/rebuild.log" 2>&1 || positive=$?
run_pnpm frozen negative empty-store --frozen-store install --frozen-lockfile > "$root/negative.log" 2>&1 || negative=$?
printf 'positive=%s negative=%s\n' "$positive" "$negative" > "$root/exit-codes.log"
hash_tree store > "$root/store-after.sha256"
hash_tree empty-store > "$root/empty-store-after.sha256"
cmp "$root/store-before.sha256" "$root/store-after.sha256"
cmp "$root/empty-store-before.sha256" "$root/empty-store-after.sha256"
[[ "$positive" -eq 0 && "$negative" -ne 0 ]]
cmp "$root/seed/pnpm-lock.yaml" "$root/rebuild/pnpm-lock.yaml"
[[ ! -e "$root/negative/node_modules/dsh-ui-testing/package.json" ]]
verify_copy > "$root/installed-verification.json"
printf 'SUCCESS read-only cold rebuild; missing-content case failed; stores unchanged\n'
