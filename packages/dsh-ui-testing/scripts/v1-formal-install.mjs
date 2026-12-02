// Thin entry around the shipped Manager: all package writes still belong to it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
const stage=process.env.DSH_FORMAL_STAGE;
assert.match(stage,/^\/private\/tmp\/dsh-v1-formal\.[A-Za-z0-9]+$/);
assert.equal(fs.realpathSync(stage),stage);
assert.equal(fs.statSync(stage).mode&0o777,0o700);
assert.equal(process.versions.electron,'44.7.0');
const base=JSON.parse(fs.readFileSync(path.join(stage,'baseline.json')));
const {profile,store,archive,hashes,indexIdentity}=base;
const {version,archiveSha256}=base;const name='dsh-ui-testing', registry='https://registry.npmmirror.com/';
assert.ok(['0.3.0-v1.1','0.3.0-v1.2','0.3.0-v1.3','0.3.0-v1.4'].includes(version));
const sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const hashObject=()=>Object.fromEntries(Object.keys(hashes).map(f=>[f,sha(path.join(profile,f))]));
assert.equal(fs.realpathSync(archive),archive);
assert.equal(sha(archive),archiveSha256);
assert.equal(fs.realpathSync(profile),profile);
assert.equal(path.basename(profile),'desktop');
assert.equal(fs.realpathSync(store),store);
assert.equal(path.basename(store),'v11');
const target=path.join(profile,'node_modules',name);
function checkExistingTarget(){const present=fs.lstatSync(target,{throwIfNoEntry:false});assert.equal(Boolean(present),base.candidateResidue);if(present)assert.ok(present.isDirectory()&&fs.realpathSync(target)===target&&JSON.parse(fs.readFileSync(path.join(target,'package.json'))).version===(base.previousVersion??version));}
function checkLinks(){for(const row of base.immutableLinks??[]){assert.equal(fs.readlinkSync(row.path),row.link);assert.equal(String(fs.lstatSync(row.path).ino),row.ino);}}
const lock=path.join(profile,'package.json.lock');
const runRecord=path.join(profile,'.plugin-manager/run.json');
const index=path.join(store,'index.db');
const pnpm=path.join(process.resourcesPath,'runtime/primary-runtime/dependencies/pnpm/bin/pnpm.mjs');
const anchor=path.join(process.resourcesPath,'app.asar/dsh/node_modules/@deepseek-ai/dsh/package.json');
const require=createRequire(anchor);
assert.equal(require(anchor).version,'0.2.2-rc.5');
const parsedModules=require('js-yaml').load(fs.readFileSync(path.join(profile,'node_modules/.modules.yaml'),'utf8'));
assert.equal(parsedModules.storeDir,store);
const env={PATH:'/usr/bin:/bin',LANG:'C',CI:'1',HOME:path.join(stage,'home'),TMPDIR:path.join(stage,'tmp'),
  XDG_CACHE_HOME:path.join(stage,'cache'),XDG_CONFIG_HOME:path.join(stage,'config'),XDG_DATA_HOME:path.join(stage,'data'),
  XDG_STATE_HOME:path.join(stage,'state'),DSH_HOME:path.resolve(profile,'../..'),DSH_FORMAL_STAGE:stage,
  ELECTRON_RUN_AS_NODE:'1',NODE_DISABLE_COMPILE_CACHE:'1',npm_config_userconfig:'/dev/null',
  pnpm_config_offline:'true',pnpm_config_ignore_scripts:'true',pnpm_config_ignore_pnpmfile:'true',
  pnpm_config_store_dir:store,pnpm_config_registry:registry,pnpm_config_pm_on_fail:'error',
  pnpm_config_enable_global_virtual_store:'false',pnpm_config_verify_deps_before_run:'false',
  pnpm_config_package_import_method:'copy',pnpm_config_side_effects_cache:'false'};
function indexUnchanged(){
  const s=fs.lstatSync(index,{bigint:true});
  assert.deepEqual([s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].map(String),indexIdentity);
  assert.ok(!fs.existsSync(index+'-wal')&&!fs.existsSync(index+'-shm'));
}
function assertUnrelatedUnchanged(){
  const actual=hashObject();
  for(const name of ['pnpm-workspace.yaml','cordis.patch.yml','cordis.yml'])assert.equal(actual[name],hashes[name],name);
}
function launch(args){return spawnSync(process.execPath,['--expose-internals','--no-global-search-paths',pnpm,...args],
  {cwd:profile,env,encoding:'utf8',timeout:45_000,maxBuffer:2*1024*1024});}
function verifyPolicies(){
  for(const [k,value] of Object.entries({'offline':'true','ignore-scripts':'true','ignore-pnpmfile':'true','store-dir':store,'registry':registry,'package-import-method':'copy','side-effects-cache':'false'})){
    const r=launch(['config','get',k]);assert.equal(r.status,0,k);assert.equal(r.stdout.trim().split('\n').at(-1),value,k);
  }
}
const save=(f,o)=>fs.writeFileSync(path.join(stage,f),JSON.stringify(o,null,2)+'\n',{flag:'wx',mode:0o600});
const trace=o=>fs.appendFileSync(path.join(stage,'subprocesses.jsonl'),JSON.stringify(o)+'\n',{mode:0o600});
async function denied(){
  assert.throws(()=>fs.openSync(path.join('/private/tmp','denied-write-'+path.basename(stage)),'wx'),{code:'EPERM'});
  await new Promise((resolve,reject)=>{
    const socket=net.connect({host:'127.0.0.1',port:9});
    socket.once('error',e=>['EPERM','EACCES'].includes(e.code)?resolve():reject(e));
    socket.once('connect',()=>{socket.destroy();reject(Error('network available'));});
    socket.setTimeout(1200,()=>{socket.destroy();reject(Error('network guard not proven'));});
  });
}
await denied();
if(process.argv[2]==='preflight'){
  assert.equal(fs.realpathSync(process.cwd()),stage);
  assert.ok(!fs.existsSync(lock)&&!fs.existsSync(runRecord));checkExistingTarget();checkLinks();
  assert.deepEqual(hashObject(),hashes);indexUnchanged();verifyPolicies();
  save('preflight.json',{offline:true,scriptsBlocked:true,pnpmfileBlocked:true,networkDenied:true,outOfScopeWriteDenied:true,archiveSha256:sha(archive)});
}else if(process.argv[2]==='child'){
  assert.equal(fs.realpathSync(process.cwd()),profile);
  assert.match(process.env.DSH_FORMAL_MANAGER_PID,/^[1-9][0-9]*$/);
  assert.equal(fs.readFileSync(lock,'utf8').trim(),process.env.DSH_FORMAL_MANAGER_PID);
  const args=process.argv.slice(3);
  const isConfig=args[0]==='config'&&args[1]==='get'&&args[2]==='registry'&&args.length===3;
  const isAdd=args[0]==='add'&&args[1]===archive&&args[2]===`--registry=${registry}`&&args.length===3;
  const isRecovery=args[0]==='install'&&args[1]==='--frozen-lockfile'&&args.length===2;
  assert.ok(isConfig||isAdd||isRecovery,'unexpected Manager package command');
  if(isAdd||isRecovery)assert.deepEqual(hashObject()&&Object.fromEntries(Object.entries(hashObject()).filter(([k])=>k!=='node_modules/.modules.yaml')),
    Object.fromEntries(Object.entries(hashes).filter(([k])=>k!=='node_modules/.modules.yaml')));
  if(isAdd){assert.deepEqual(hashObject(),hashes);indexUnchanged();checkExistingTarget();checkLinks();}
  verifyPolicies();
  trace({event:'start',phase:args[0],nativeLock:true,offline:true,scriptsBlocked:true,pnpmfileBlocked:true});
  const r=launch(args);
  process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');
  trace({event:'exit',phase:args[0],status:r.status,signal:r.signal??null,code:r.error?.code??null});
  process.exitCode=r.status??1;
}else{
  assert.equal(fs.realpathSync(process.cwd()),stage);
  assert.ok(!fs.existsSync(lock)&&!fs.existsSync(runRecord));checkExistingTarget();checkLinks();
  assert.deepEqual(hashObject(),hashes); indexUnchanged();
  const installed=async s=>import(pathToFileURL(require.resolve('@deepseek-ai/'+s)));
  const {Context}=await installed('cordis');
  const {PluginManager}=await installed('dsh-plugin-manager');
  const {loadProfileDirectory}=await installed('dsh-app-boot');
  const ctx=new Context();
  const original=JSON.parse(fs.readFileSync(path.join(profile,'package.json')));
  ctx.provide('loader',{entries:()=>[]});
  ctx.provide('profileContext',{name:'desktop',dir:profile,home:path.resolve(profile,'../..'),cwd:profile,installAnchor:anchor,
    patchPath:path.join(profile,'cordis.patch.yml'),startedBundles:original.dsh?.profile?.bundles??[],overlays:[],
    packageManager:{command:process.execPath,args:['--no-global-search-paths',fileURLToPath(import.meta.url),'child'],
      env:{...env,DSH_FORMAL_MANAGER_PID:String(process.pid)}}});
  try{
    await ctx.plugin(PluginManager,{registry,fallbackRegistries:[],idleTimeoutMs:55_000,lockWaitMs:500});
    assert.deepEqual(hashObject(),hashes); indexUnchanged();
    const result=await ctx.pluginManager.installBundle(archive,{enabled:false,registry,expected:{name,version}});
    save('manager-result-private.json',result);
    assert.equal(result.packageResult?.exitCode,0,`manager did not install: ${result.error?.code??result.application}`);
    assert.equal(result.enabled,false);assert.equal(result.version,version);assert.equal(result.restartReason,'no-hmr');
    assertUnrelatedUnchanged();checkLinks();
  // After add, use a separate graph check before any live enable; rollback remains the Manager's operation.
  const after=JSON.parse(fs.readFileSync(path.join(profile,'package.json')));
    const { [name]:dependency,...remaining}=after.dependencies;
    assert.ok(dependency?.startsWith('file:'));
    if(base.previousVersion)remaining[name]=original.dependencies[name];
    assert.deepEqual({...after,dependencies:remaining},original);
    const inventory=(await ctx.pluginManager.listBundles()).find(x=>x.name===name);
    const wasEnabled=(original.dsh?.profile?.bundles??[]).includes(name);
    assert.ok(inventory?.installed&&inventory.enabled===wasEnabled&&inventory.version===version);
    assert.equal(loadProfileDirectory('dsh',profile,anchor,{userLayer:false}).layers.some(x=>x.packageName===name),wasEnabled);
    assert.ok(!fs.existsSync(lock)&&!fs.existsSync(runRecord));
    save('install-receipt.json',{name,version,sha256:sha(archive),installed:true,enabled:wasEnabled,application:result.application,restartReason:result.restartReason,
      unchanged:['pnpm-workspace.yaml','cordis.patch.yml','cordis.yml'],hashes:hashObject()});
    console.log('Official constrained Manager accepted the exact archive and preserved the saved selection.');
  }finally{await ctx.fiber.dispose();}
}
