// Read-only candidate-cache classifier. Use the accompanying archive-derived list;
// never open mutable SQLite or a pnpm command from this file.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {createRequire}=require('node:module');
const {DatabaseSync}=require('node:sqlite');
const {pathToFileURL}=require('node:url');
const [profile, archive, manifest]=process.argv.slice(2);
assert.ok(process.versions.electron);
for(const canonical of [profile,archive,manifest])assert.equal(fs.realpathSync(canonical),canonical);
assert.equal(path.basename(profile),'desktop');
const shaInput=(value,algo,encoding)=>createHash(algo).update(value).digest(encoding);
const data=fs.readFileSync(archive);
const sha256=shaInput(data,'sha256','hex');
assert.equal(sha256,'d2e0e3635b867d83a591a7dfbf2e595d6d3bfdcabe026ebd022ea2b900d1de4b');
const plan=JSON.parse(fs.readFileSync(manifest,'utf8'));
assert.equal(plan.archiveSha256,sha256);
const anchor=path.join(process.resourcesPath,'app.asar/dsh/node_modules/@deepseek-ai/dsh/package.json');
const readYaml=createRequire(anchor)('js-yaml').load;
const metadata=path.join(profile,'node_modules/.modules.yaml');
const {storeDir:store}=readYaml(fs.readFileSync(metadata,'utf8'));
assert.equal(fs.realpathSync(store),store);
assert.equal(path.basename(store),'v11');
const index=path.join(store,'index.db');
const locks=['package.json.lock','.plugin-manager/run.json','node_modules/dsh-ui-testing/package.json'];
const observe=()=>{
  assert.ok(locks.every(name=>!fs.existsSync(path.join(profile,name))));
  assert.ok(['-wal','-shm'].every(suffix=>!fs.existsSync(index+suffix)));
  const stat=fs.lstatSync(index,{bigint:true});
  assert.ok(stat.isFile()&&fs.realpathSync(index)===index);
  const lock=fs.readFileSync(path.join(profile,'pnpm-lock.yaml'));
  return {index:[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String),lockSha256:shaInput(lock,'sha256','hex')};
};
const before=observe();
const sri='sha512-'+shaInput(data,'sha512','base64');
const uri=pathToFileURL(index);uri.searchParams.set('immutable','1');
const db=new DatabaseSync(uri,{readOnly:true});
let rows;
try{rows=db.prepare('SELECT count(*) AS n FROM package_index WHERE key >= ? AND key < ?').get(sri+'\t',sri+'\n').n;}
finally{db.close();}
const absent=[],existing=[],invalid=[];
const match=/^files\/([a-f0-9]{2})\/([a-f0-9]{126})(?:-exec)?$/;
assert.equal(plan.cafsFiles.length,new Set(plan.cafsFiles).size);
for(const name of plan.cafsFiles){
  const m=match.exec(name);assert.ok(m,'unexpected candidate-derived blob identity');
  const file=path.join(store,name);
  const first=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!first){absent.push(name);continue;}
  if(!first.isFile()||fs.realpathSync(file)!==file){invalid.push({name,reason:'unsafe-path'});continue;}
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try{
    const stat=fs.fstatSync(fd,{bigint:true});
    if(!stat.isFile()||stat.dev!==BigInt(first.dev)||stat.ino!==BigInt(first.ino)||stat.size>32n*1024n*1024n){invalid.push({name,reason:'unexpected-file'});continue;}
    const hash=createHash('sha512');const chunk=Buffer.allocUnsafe(256*1024);let read=0;
    for(;;){const n=fs.readSync(fd,chunk,0,chunk.length);if(!n)break;read+=n;assert.ok(read<=32*1024*1024);hash.update(chunk.subarray(0,n));}
    const after=fs.fstatSync(fd,{bigint:true});
    if(stat.size!==BigInt(read)||after.mtimeNs!==stat.mtimeNs||after.ctimeNs!==stat.ctimeNs||hash.digest('hex')!==m[1]+m[2]){
      invalid.push({name,reason:'digest-or-concurrent-change'});continue;
    }
    existing.push(name);
  }finally{fs.closeSync(fd);}
}
assert.deepEqual(observe(),before);
console.log(JSON.stringify({candidateSha256:sha256,formalLockSha256:before.lockSha256,archiveMembers:plan.members,
  candidateIndexRows:rows,candidateUniqueBlobs:plan.cafsFiles.length,verifiedExistingCandidateBlobs:existing.length,
  absentCandidateBlobs:absent.length,invalidCandidateBlobs:invalid,requiresFormalCacheWrites:rows===0||absent.length>0,
  formalWritePerformed:false,unchangedPrePostSamples:true},null,2));
if(invalid.length)process.exitCode=2;
