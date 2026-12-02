// Read-only, installed pnpm v11 package-body audit. Invoke with an OS write/network deny.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const { Worker } = require('node:worker_threads');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

async function main() {
  const [profile, archive] = process.argv.slice(2);
  assert.equal(process.platform, 'darwin');
  assert.ok(process.versions.electron && path.isAbsolute(profile) && path.isAbsolute(archive));
  assert.equal(fs.realpathSync(profile), profile);
  assert.equal(fs.realpathSync(archive), archive);
  assert.equal(path.basename(profile), 'desktop');
  const anchor = path.join(process.resourcesPath,'app.asar/dsh/node_modules/@deepseek-ai/dsh/package.json');
  const load = createRequire(anchor);
  assert.equal(load(anchor).version,'0.2.2-rc.5');
  const pnpmDir = path.join(process.resourcesPath,'runtime/primary-runtime/dependencies/pnpm');
  assert.equal(JSON.parse(fs.readFileSync(path.join(pnpmDir,'package.json'))).version,'11.28.5');
  const yaml = load('js-yaml');
  const inputs = ['package.json','pnpm-lock.yaml','pnpm-workspace.yaml','node_modules/.modules.yaml'];
  const checks = ['package.json.lock','.plugin-manager/run.json','node_modules/dsh-ui-testing/package.json'];
  const bytes = name => fs.readFileSync(path.join(profile,name));
  const lock = yaml.load(bytes(inputs[1]).toString('utf8'));
  const tree = yaml.load(bytes(inputs[3]).toString('utf8'));
  const storeDir = tree.storeDir;
  assert.ok(path.isAbsolute(storeDir) && path.basename(storeDir)==='v11');
  assert.equal(fs.realpathSync(storeDir),storeDir);
  assert.equal(tree.layoutVersion,5);
  const index = path.join(storeDir,'index.db');
  const sha = (value,algo='sha256') => createHash(algo).update(value).digest('hex');
  const state = () => {
    assert.ok(checks.every(f=>!fs.existsSync(path.join(profile,f))), 'Profile action active, or candidate already installed');
    assert.ok(!fs.existsSync(index+'-wal')&&!fs.existsSync(index+'-shm'),'store index not quiescent');
    const s=fs.lstatSync(index,{bigint:true});
    assert.ok(s.isFile()&&fs.realpathSync(index)===index,'store index is not a canonical regular file');
    return {index:[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].map(String),hashes:Object.fromEntries(inputs.map(name=>[name,sha(bytes(name))]))};
  };
  const before=state();
  const profileManifest=JSON.parse(bytes(inputs[0]));
  const linkProjections=[];
  for(const [name,ref] of Object.entries(lock.importers['.'].dependencies)) {
    if(!ref.version.startsWith('link:'))continue;
    const source=fs.realpathSync(path.resolve(profile,ref.version.slice(5)));
    const manifest=JSON.parse(fs.readFileSync(path.join(source,'package.json')));
    linkProjections.push({name,matches:manifest.name===name&&ref.specifier===profileManifest.dependencies[name]&&
      fs.realpathSync(path.join(profile,'node_modules',name))===source});
  }
  const uri=pathToFileURL(index);uri.searchParams.set('immutable','1');
  const db=new DatabaseSync(uri,{readOnly:true});
  const entries=[];
  const missing=[];
  const archiveBytes=fs.readFileSync(archive);
  const archiveSRI='sha512-'+createHash('sha512').update(archiveBytes).digest('base64');
  let candidateDigestRows;
  try{
    const query=db.prepare('SELECT 1 FROM package_index WHERE key = ?');
    for(const [key,meta] of Object.entries(lock.packages)){
      assert.match(meta.resolution.integrity,/^sha512-[A-Za-z0-9+/]+={0,2}$/);
      const indexKey=meta.resolution.integrity+'\t'+key;
      if(query.get(indexKey))entries.push({key,indexKey});
      else missing.push({package:key,optional:lock.snapshots[key]?.optional===true,compatible:
        (!meta.os||meta.os.includes(process.platform))&&(!meta.cpu||meta.cpu.includes(process.arch))});
    }
    candidateDigestRows=db.prepare('SELECT count(*) AS total FROM package_index WHERE key >= ? AND key < ?')
      .get(archiveSRI+'\t',archiveSRI+'\n').total;
  }finally{db.close();}
  const worker=new Worker(path.join(pnpmDir,'dist/worker.js'),{argv:[],execArgv:[]});
  const resultFor=filesIndexFile=>new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{cleanup();reject(new Error('Worker timeout'));},30_000);
    const cleanup=()=>{clearTimeout(timer);worker.removeListener('message',message);worker.removeListener('error',error);};
    const message=value=>{cleanup();resolve(value);};
    const error=err=>{cleanup();reject(err);};
    worker.once('message',message); worker.once('error',error);
    worker.postMessage({type:'readPkgFromCafs',storeDir,filesIndexFile,verifyStoreIntegrity:true,frozenStore:true,strictStorePkgContentCheck:true});
  });
  const unverified=[];
  let workerVerified=0, exactFiles=0, hashedBytes=0;
  const seen=new Set();
  try{
    const hashFile=file=>{
      const relative=path.relative(storeDir,file);
      const match=/^files\/([a-f0-9]{2})\/([a-f0-9]{126})(?:-exec)?$/.exec(relative);
      assert.ok(match && path.join(storeDir,relative)===file && fs.realpathSync(file)===file, 'unsafe CAFS file');
      if(seen.has(relative))return;
      const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
      try{
        const s=fs.fstatSync(fd,{bigint:true});
        assert.ok(s.isFile()&&s.size<=536870912n,'invalid CAFS file');
        const hash=createHash('sha512'); const chunk=Buffer.allocUnsafe(256*1024);
        let length=0;
        for(;;){const n=fs.readSync(fd,chunk,0,chunk.length);if(!n)break;length+=n;hash.update(chunk.subarray(0,n));}
        assert.equal(hash.digest('hex'),match[1]+match[2],'CAFS blob content digest mismatch');
        const end=fs.fstatSync(fd,{bigint:true});
        assert.ok(BigInt(length)===s.size&&s.size===end.size&&s.mtimeNs===end.mtimeNs&&s.ctimeNs===end.ctimeNs,'CAFS file modified during verification');
        exactFiles++; hashedBytes+=length; seen.add(relative);
      }finally{fs.closeSync(fd);}
    };
    for(const {key,indexKey} of entries){
      const row=await resultFor(indexKey);
      if(row.status!=='success'||row.value?.verified!==true){unverified.push({package:key,code:row.error?.code??'UNVERIFIED_CONTENT'});continue;}
      workerVerified++;
      for(const file of row.value.files.filesMap.values())hashFile(file);
    }
  }finally{await worker.terminate();}
  assert.deepEqual(state(),before,'formal profile or store index changed during audit');
  const missingRequired=missing.filter(row=>row.compatible||!row.optional);
  console.log(JSON.stringify({profileLockSha256:before.hashes['pnpm-lock.yaml'],candidateSha256:sha(archiveBytes),candidateDigestRows,
    lockedPackageCount:Object.keys(lock.packages).length,indexed:entries.length,workerVerified,hashedUniqueBaseBlobs:exactFiles,hashedBytes,
    missing,missingRequired,unverified,linkProjections,prePostUnchanged:true,profileLocksAndStoreJournalsAbsentAtSamples:true},null,2));
  if(missingRequired.length||unverified.length||linkProjections.some(x=>!x.matches))process.exitCode=2;
}
main().catch(error=>{console.error(error.code??error.name,error.message,String(error.stack).split('\n')[1]?.trim());process.exitCode=1;});
