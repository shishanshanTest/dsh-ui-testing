#!/bin/bash
# Instrument the already verified warm replay, entirely in a new private profile.
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")/../../.."
root=$(mktemp -d /private/tmp/dsh-v1-warm.XXXXXX)
printf 'ROOT=%s\n' "$root"
app='/Applications/DeepSeek Harness.app/Contents'
archive='artifacts/dsh-ui-testing-0.3.0-v1.1.tgz'
old='/private/tmp/dsh-v1-warm.JEG8d1'
mkdir -p "$root"/{home,tmp,store,cache,config,data,inputs/local-link}
cp "$archive" "$root/inputs/"
# The seed inputs were authored for the synthetic warm replay, never copied from Desktop.
cp "$old/inputs/dsh-warm-sentinel-1.0.0.tgz" "$root/inputs/"
cp "$old/inputs/local-link/package.json" "$root/inputs/local-link/"
if [[ -f "$old/inputs/local-link/index.js" ]]; then cp "$old/inputs/local-link/index.js" "$root/inputs/local-link/"; fi
printf 'sentinel\n' > "/private/tmp/denied-read-${root##*/}"
python3 - "$root" <<'PY'
from pathlib import Path
import sys
root = Path(sys.argv[1]); source = Path('artifacts/v1.1-warm-install-evidence/replay.mjs').read_text()
source = source.replace("import fs from 'node:fs';", "import fs from 'node:fs';\nimport { DatabaseSync } from 'node:sqlite';")
source = source.replace('  const steps=[];', '''  const steps=[];
  function snapshotStore() {
    const store=join(root,'store/v11');
    for(const suffix of ['-wal','-shm'])assert.ok(!fs.existsSync(join(store,'index.db'+suffix)));
    const uri=pathToFileURL(join(store,'index.db')); uri.searchParams.set('immutable','1');
    const db=new DatabaseSync(uri,{readOnly:true});
    const index={};
    try {for(const {key,data} of db.prepare('SELECT key,data FROM package_index').iterate())index[key]=createHash('sha256').update(data).digest('hex');}
    finally{db.close();}
    const files={};
    const walk=(dir,prefix='')=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      const name=prefix+entry.name,p=join(dir,entry.name);
      if(entry.isDirectory())walk(p,name+'/');
      else if(entry.isFile()&&name!=='index.db')files[name]=sha(p);
      else if(entry.isSymbolicLink()&&/^projects\\/[a-f0-9]{32}$/.test(name))files[name]='link:'+fs.readlinkSync(p);
      else assert.equal(name,'index.db');
    }};
    walk(store);
    return {index,files};
  }''')
source = source.replace('    const baseline=hashes();','    const baseline=hashes();\n    const beforeStore=snapshotStore();')
source = source.replace("    console.log('RECOVERY_OK',rejection.error.code);","    console.log('RECOVERY_OK',rejection.error.code);\n    const afterCold=snapshotStore();")
source = source.replace("    console.log('DISABLED_OK',expected.name,expected.version,result.application,result.restartReason);",'''    console.log('DISABLED_OK',expected.name,expected.version,result.application,result.restartReason);
    const afterWarm=snapshotStore();
    for(const key of ['index','files'])for(const [name,digest] of Object.entries(beforeStore[key]))assert.equal(afterWarm[key][name],digest,'seed content changed');
    assert.deepEqual(afterWarm,afterCold,'warm retry changed store content');
    const newRows=Object.keys(afterCold.index).filter(k=>!Object.hasOwn(beforeStore.index,k));
    const newFiles=Object.keys(afterCold.files).filter(k=>!Object.hasOwn(beforeStore.files,k)).sort();
    const sri='sha512-'+createHash('sha512').update(fs.readFileSync(input)).digest('base64');
    assert.equal(newRows.length,1);
    assert.equal(newRows[0],sri+'\\tfile:../../../inputs/dsh-ui-testing-0.3.0-v1.1.tgz');
    const markers=newFiles.filter(x=>x.endsWith('/tarball-integrity'));
    assert.equal(markers.length,1);
    assert.equal(fs.readFileSync(join(root,'store/v11',markers[0]),'utf8'),sri);
    const blobs=newFiles.filter(x=>/^files\\/[a-f0-9]{2}\\/[a-f0-9]{126}(?:-exec)?$/.test(x));
    assert.equal(newFiles.length,blobs.length+markers.length,'unexpected file added to store');
    write('candidate-store-delta.json',{archiveDigest,indexKeysAdded:newRows.length,oldIndexRowsUnchanged:true,
      oldCafsFilesUnchanged:true,addedBlobs:blobs.length,addedMarkerCount:markers.length,warmRetryStoreContentUnchanged:true,
      storeSubpaths:blobs,marker:markers[0]});''')
(root/'replay.mjs').write_text(source)
PY
policy="(version 1)(allow default)(deny network*)(deny file-write*)(allow file-write* (subpath \"$root\") (literal \"/dev/null\"))(deny file-read* (subpath \"$HOME\") (literal \"/private/tmp/denied-read-${root##*/}\"))"
( cd -- "$root"; env -i PATH=/usr/bin:/bin HOME="$root/home" DSH_HOME="$root/dsh-home" TMPDIR="$root/tmp" LANG=C \
    XDG_CONFIG_HOME="$root/config" XDG_DATA_HOME="$root/data" XDG_CACHE_HOME="$root/cache" \
    pnpm_config_offline=true pnpm_config_ignore_scripts=true pnpm_config_ignore_pnpmfile=true \
    pnpm_config_store_dir="$root/store" pnpm_config_registry=https://registry.npmjs.org/ WARM_ROOT="$root" \
    ELECTRON_RUN_AS_NODE=1 /usr/bin/sandbox-exec -p "$policy" "$app/MacOS/DeepSeek Harness" \
    --expose-internals --no-global-search-paths "$root/replay.mjs" ) > "$root/replay.log" 2>&1
printf 'Replay: %s\nEvidence: %s\n' "$root/replay.log" "$root/candidate-store-delta.json"
