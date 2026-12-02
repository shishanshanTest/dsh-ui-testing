import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { basename, dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Execute only from a purpose-built private root, under the companion Seatbelt
// policy; the test trusts no external profile, package store, or credentials.
const root = process.env.WARM_ROOT;
assert.match(root, /^\/private\/tmp\/dsh-v1-warm\.[A-Za-z0-9]+$/);
assert.equal(fs.realpathSync(root), root);
assert.equal(fs.statSync(root).mode & 0o777, 0o700);
assert.equal(process.env.HOME, join(root,'home'));
assert.equal(process.env.DSH_HOME, join(root,'dsh-home'));
assert.ok(process.versions.electron);
const executable = fs.realpathSync(process.execPath);
const pnpm = join(process.resourcesPath,'runtime/primary-runtime/dependencies/pnpm/bin/pnpm.mjs');
const anchor = join(process.resourcesPath,'app.asar/dsh/node_modules/@deepseek-ai/dsh/package.json');
const expected = {name:'dsh-ui-testing',version:'0.3.0-v1.0'};
const input = join(root,'inputs/dsh-ui-testing-0.3.0-v1.0.tgz');
const sentinelInput = join(root,'inputs/dsh-warm-sentinel-1.0.0.tgz');
const sentinel = {name:'dsh-warm-sentinel',version:'1.0.0'};
const rootLink = join(root,'inputs/local-link');
const linkName = 'dsh-warm-link';
const dir = join(root,'dsh-home/profiles/warm');
const log = join(root,'subprocesses.jsonl');
const registry = 'https://registry.npmjs.org/';
const policy = {offline:'true','ignore-scripts':'true','ignore-pnpmfile':'true','store-dir':join(root,'store'), registry};
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const write = (name, data) => fs.writeFileSync(join(root,name), JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
const trace = data => fs.appendFileSync(log,JSON.stringify(data)+'\n',{mode:0o600});
const readJson = file => JSON.parse(fs.readFileSync(file,'utf8'));
const run = args => spawnSync(executable,['--expose-internals',pnpm,...args],{encoding:'utf8',timeout:25000,env:process.env});

async function enforceBoundary() {
  const outside = join(dirname(root),`denied-${basename(root)}`);
  assert.throws(() => fs.writeFileSync(outside, 'must not write', {flag:'wx'}), {code:'EPERM'});
  // This synthetic sibling is created by staging before entering the sandbox.
  assert.throws(() => fs.readFileSync(join(dirname(root),`denied-read-${basename(root)}`)), {code:'EPERM'});
  await new Promise((resolve,reject) => {
    const socket=net.connect({host:'127.0.0.1',port:9});
    socket.once('connect',()=>{socket.destroy();reject(new Error('Network not denied'));});
    socket.once('error',err=>err.code==='EPERM'||err.code==='EACCES'?resolve():reject(err));
    socket.setTimeout(1500,()=>{socket.destroy();reject(new Error('Network boundary unproven'));});
  });
}

if (process.argv[2]==='child') {
  assert.equal(fs.realpathSync(process.cwd()),dir);
  await enforceBoundary();
  const args=process.argv.slice(3);
  assert.ok(JSON.stringify(args)===JSON.stringify(['config','get','registry']) ||
    (args[0]==='add' && args.length===3 && [input,sentinelInput].includes(args[1]) && args[2]===`--registry=${registry}`) ||
    JSON.stringify(args)===JSON.stringify(['install','--frozen-lockfile']));
  assert.equal(fs.readFileSync(join(dir,'package.json.lock'),'utf8').trim(),process.env.WARM_MANAGER_PID);
  const effective={};
  for(const [k,v] of Object.entries(policy)) {
    const result=run(['config','get',k]); assert.equal(result.status,0,result.stderr);
    assert.equal(result.stdout.trim().split('\n').at(-1),v); effective[k]=v;
  }
  trace({event:'start',args,effective,lock:true,networkDenied:true,siblingReadDenied:true,siblingWriteDenied:true});
  const result=run(args);
  process.stdout.write(result.stdout ?? ''); process.stderr.write(result.stderr ?? '');
  trace({event:'exit',args,status:result.status,signal:result.signal,errorCode:result.error?.code});
  process.exitCode=result.status ?? 1;
} else {
  await enforceBoundary();
  const archiveDigest=sha(input);
  assert.equal(archiveDigest,'ad8c6c77b1ded80c32dc2663f86c5b0b5a2da78b645493b586a1dd482f23e7e3');
  const require=createRequire(anchor), load=key=>import(pathToFileURL(require.resolve('@deepseek-ai/'+key)));
  assert.equal(readJson(anchor).version,'0.2.2-rc.5');
  assert.equal(readJson(require.resolve('@deepseek-ai/dsh-plugin-manager/package.json')).version,'0.2.2-rc.5');
  const ver=run(['--version']);assert.equal(ver.status,0);assert.equal(ver.stdout.trim(),'11.28.5');
  const { Context } = await load('cordis');
  const { PluginManager } = await load('dsh-plugin-manager');
  const { loadProfileDirectory } = await load('dsh-app-boot');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  fs.writeFileSync(join(dir,'package.json'),JSON.stringify({name:'dsh-v1-warm',private:true,
    dependencies:{[linkName]:`link:${rootLink}`},dsh:{profile:{bundles:[]}}},null,2)+'\n');
  fs.writeFileSync(join(dir,'pnpm-workspace.yaml'),'packages:\n  - .\nnodeLinker: hoisted\nautoInstallPeers: false\n');
  for (const f of ['cordis.patch.yml','cordis.yml']) fs.writeFileSync(join(dir,f),'[]\n');
  const ctx = new Context();
  ctx.provide('loader',{entries:()=>[]});
  ctx.provide('profileContext',{name:'warm',dir,home:join(root,'dsh-home'),cwd:dir,installAnchor:anchor,
    patchPath:join(dir,'cordis.patch.yml'),startedBundles:[],overlays:[],
    packageManager:{command:executable,args:['--no-global-search-paths',fileURLToPath(import.meta.url),'child'],
      env:{...process.env,WARM_MANAGER_PID:String(process.pid)}}});
  const modulePath=name=>join(dir,'node_modules',name);
  const current=()=>Object.fromEntries(['package.json','pnpm-lock.yaml','pnpm-workspace.yaml','cordis.patch.yml','cordis.yml']
    .map(f=>[f,sha(join(dir,f))]));
  const hashes=()=>({ ...current(), sentinel:sha(join(modulePath(sentinel.name),'package.json')), sentinelPayload:sha(join(modulePath(sentinel.name),'index.js')) });
  const assertLink=()=>assert.equal(fs.realpathSync(modulePath(linkName)),rootLink);
  const steps=[];
  try {
    await ctx.plugin(PluginManager,{registry,fallbackRegistries:[],idleTimeoutMs:55000});
    const install=(archive,expected)=>ctx.pluginManager.installBundle(archive,{enabled:false,expected,requestId:randomUUID(),registry});
    // The link starts declared but unmaterialized; no expected check for this
    // seed only, because Manager would count its initial projection as a change.
    const seed=await install(sentinelInput,undefined);write('seed.json',seed);
    assert.equal(seed.bundle,sentinel.name);assert.equal(seed.version,sentinel.version);
    assert.equal(seed.packageResult?.exitCode,0,seed.packageResult?.output);
    assertLink();
    const modules=readJson(join(dir,'node_modules/.modules.yaml'));
    assert.equal(modules.storeDir,join(root,'store/v11'));
    assert.equal(modules.nodeLinker,'hoisted');
    const baseline=hashes();
    write('baseline.json',{files:baseline,layoutVersion:modules.layoutVersion,pnpm:ver.stdout.trim(),archiveDigest,link:rootLink});
    steps.push('warm-lock-and-local-link-baseline');
    console.log('BASELINE_OK',dir);

    const rejection=await install(input,{...expected,version:'99.99.99'});write('rejection.json',rejection);
    assert.equal(rejection.application,'failed');
    assert.equal(rejection.error?.code,'unexpected-package');
    assert.match(rejection.packageResult?.output??'',/restored package\.json, pnpm-lock\.yaml, and node_modules/);
    assert.deepEqual(hashes(),baseline);
    assert.ok(!fs.existsSync(modulePath(expected.name)));
    assertLink();
    steps.push('existing-lock-frozen-recovery');
    console.log('RECOVERY_OK',rejection.error.code);

    const result=await install(input,expected);write('installed.json',result);
    assert.equal(result.packageResult?.exitCode,0,result.packageResult?.output);
    assert.equal(result.application,'restart-required');assert.equal(result.restartReason,'no-hmr');
    assert.equal(result.enabled,false);assert.equal(result.version,expected.version);
    const after=hashes();
    for (const f of Object.keys(baseline).filter(f=>!['package.json','pnpm-lock.yaml'].includes(f))) assert.equal(after[f],baseline[f]);
    assert.notEqual(after['package.json'],baseline['package.json']);assert.notEqual(after['pnpm-lock.yaml'],baseline['pnpm-lock.yaml']);
    const manifest=readJson(join(dir,'package.json'));
    assert.deepEqual(Object.keys(manifest.dependencies).sort(),[expected.name,linkName,sentinel.name].sort());
    assert.deepEqual(manifest.dsh.profile.bundles,[]);
    assertLink();
    const entry=(await ctx.pluginManager.listBundles()).find(x=>x.name===expected.name);
    assert.equal(entry?.enabled,false);assert.equal(entry?.installed,true);assert.equal(entry?.version,expected.version);
    assert.deepEqual(loadProfileDirectory('dsh',dir,anchor,{userLayer:false}).layers,[]);
    assert.equal(ctx.get('uiTesting'),undefined);assert.equal(ctx.get('uiTestingWorkflow'),undefined);
    assert.equal(sha(input),archiveDigest);
    assert.ok(!fs.existsSync(join(dir,'package.json.lock'))&&!fs.existsSync(join(dir,'.plugin-manager/run.json')));
    const operations=fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse);
    const childExits=operations.filter(x=>x.event==='exit');
    assert.equal(childExits.length,operations.filter(x=>x.event==='start').length);
    assert.equal(childExits.filter(x=>x.args[0]==='add'&&x.status===0).length,3);
    assert.equal(childExits.filter(x=>x.args.join(' ')==='install --frozen-lockfile'&&x.status===0).length,1);
    steps.push('exact-target-installed-disabled');
    write('summary.json',{steps,archiveDigest,entry:{name:entry.name,version:entry.version,installed:entry.installed,enabled:entry.enabled},
      application:result.application,restartReason:result.restartReason,after,operations:childExits.length});
    console.log('DISABLED_OK',expected.name,expected.version,result.application,result.restartReason);
  } finally { await ctx.fiber.dispose(); }
}
