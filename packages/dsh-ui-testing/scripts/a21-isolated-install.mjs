// Approved isolated verification only. Run under a write- and network-confined macOS seatbelt.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, realpathSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, lstatSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import net from 'node:net';

const root=process.env.A21_ROOT;
const policy={offline:'true','ignore-scripts':'true','ignore-pnpmfile':'true',registry:'https://registry.npmjs.org/'};
assert.match(root,/^\/private\/tmp\/dsh-ui-a21-trial\.[A-Za-z0-9]+$/);
assert.equal(realpathSync(root),root);
assert.equal(lstatSync(root).mode&0o777,0o700);
assert.equal(process.env.DSH_HOME,join(root,'dsh-home'));
assert.equal(process.env.HOME,join(root,'home'));
assert.ok(process.versions.electron);
const exe=realpathSync(process.execPath);
const pnpm=join(process.resourcesPath,'runtime/primary-runtime/dependencies/pnpm/bin/pnpm.mjs');
const trace=join(root,'subprocesses.jsonl');
const emit=(name,value)=>writeFileSync(join(root,name),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
const expectEnv=()=>{for(const [k,v] of Object.entries(policy))assert.equal(process.env['pnpm_config_'+k.replaceAll('-','_')],v);};
const awaitNetworkDenial=()=>new Promise((yes,no)=>{
 const c=net.connect({host:'127.0.0.1',port:9});c.once('connect',()=>{c.destroy();no(new Error('unexpected network connection'));});
 c.once('error',e=>['EPERM','EACCES'].includes(e.code)?yes(e.code):no(e));
 c.setTimeout(2000,()=>{c.destroy();no(new Error('network denial not established'));});
});
function expectFileDenial(){
 const path=join(dirname(root),`outside-${root.split('.').at(-1)}`);
 try {writeFileSync(path,'boundary check',{flag:'wx'});}
 catch(e){assert.match(e.code,/^(EPERM|EACCES)$/);return e.code;}
 throw new Error('outside write unexpectedly allowed');
}
function runPnpm(args){const r=spawnSync(exe,['--expose-internals',pnpm,...args],{cwd:process.cwd(),env:process.env,timeout:20_000,encoding:'utf8'});if(r.error)throw r.error;return r;}
function verifyPnpm(){
 expectEnv();
 const effective={};
 for(const [k,v] of Object.entries(policy)){const r=runPnpm(['config','get',k]);assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim().split('\n').at(-1),v);effective[k]=v;}
 return effective;
}
if(process.argv[2]==='child'){
 try{
  const cwd=realpathSync(process.cwd());assert.ok(cwd.startsWith(join(root,'dsh-home','profiles')+'/'));
  const args=process.argv.slice(3);
  assert.ok(JSON.stringify(args)===JSON.stringify(['config','get','registry'])||
    (args[0]==='add'&&args.length===3&&args[1].startsWith(join(root,'inputs')+'/')&&args[2]===`--registry=${policy.registry}`)||
    (args[0]==='install'&&args.length===2&&['--config.lockfile=false','--frozen-lockfile'].includes(args[1])),'Unexpected manager pnpm request');
  const effective=verifyPnpm();const network=await awaitNetworkDenial(),write=expectFileDenial();
  appendFileSync(trace,JSON.stringify({event:'start',pid:process.pid,phase:process.env.A21_PHASE,cwd,args,effective,network,write})+'\n');
  const r=runPnpm(args);
  process.stdout.write(r.stdout);process.stderr.write(r.stderr);
  appendFileSync(trace,JSON.stringify({event:'exit',pid:process.pid,phase:process.env.A21_PHASE,args,status:r.status,signal:r.signal})+'\n');
  process.exitCode=r.status??1;
 }catch(error){process.stderr.write(String(error.stack??error)+'\n');process.exitCode=1;}
} else {
 const anchor=join(process.resourcesPath,'app.asar/dsh/node_modules/@deepseek-ai/dsh/package.json');
 const require=createRequire(anchor);const load=specifier=>import(pathToFileURL(require.resolve(specifier)));
 const {Context}=await load('@deepseek-ai/cordis');
 const {PluginManager}=await load('@deepseek-ai/dsh-plugin-manager');
 const {loadProfileDirectory,prepareProfileEntries}=await load('@deepseek-ai/dsh-app-boot');
 const {ToolsService}=await load('@deepseek-ai/dsh-tools');
 const managerVersion=require('@deepseek-ai/dsh-plugin-manager/package.json').version;
 const build=JSON.parse(readFileSync(join(process.resourcesPath,'app.asar/package.json')));
 assert.equal(build.dshBuildCommit,'3f85d888b1297107937d9bd5b853f7e733e179a4');
 assert.equal(managerVersion,'0.2.2-rc.5');
 const candidate=join(root,'inputs','dsh-ui-testing-0.3.0-a2.0.tgz');
 const digest=createHash('sha256').update(readFileSync(candidate)).digest('hex');
 assert.equal(digest,'c013c4d0551fca5685e620b61525575d3076b561cae9eba87641ccd6e2d91c0d');
 const network=await awaitNetworkDenial(),write=expectFileDenial();
 const effective=verifyPnpm(), v=runPnpm(['--version']);assert.equal(v.status,0,v.stderr);assert.equal(v.stdout.trim(),'11.28.5');
 emit('preflight.json',{exe,anchor,managerEntry:require.resolve('@deepseek-ai/dsh-plugin-manager'),managerVersion,pnpm,pnpmVersion:v.stdout.trim(),root,digest,network,write,effective});
 console.log('BOUNDARY_OK',root);
 const sentinel=join(root,'inputs','dsh-a21-sentinel-1.0.0.tgz');
 const targetVersion={name:'dsh-ui-testing',version:'0.3.0-a2.0'};
 const sentinelVersion={name:'dsh-a21-sentinel',version:'1.0.0'};
 const workflow=readFileSync(join(root,'inputs','hook.cjs'),'utf8');
 const phases=()=>readFileSync(trace,'utf8').split('\n').filter(Boolean).map(JSON.parse);
 const markCheck=dir=>{
  for(const n of ['dep-preinstall','dep-install','dep-postinstall','dep-prepare','root-preinstall','root-postinstall','pnpmfile']) assert.ok(!existsSync(join(dir,n+'.executed')),'Lifecycle marker '+n);
 };
 // Positive control: run only locally authored marker code, not a dependency lifecycle command.
 const positive=join(root,'control.executed');
 const check=spawnSync(exe,['-e',workflow,positive],{env:process.env,encoding:'utf8',timeout:3000});
 assert.equal(check.status,0,check.stderr);assert.equal(readFileSync(positive,'utf8'),'marker\n');
 async function operation(phase,input,expected,{reject=false}={}){
  const home=process.env.DSH_HOME, dir=join(home,'profiles',phase);mkdirSync(dir,{recursive:true,mode:0o700});
  const manifest={name:`dsh-a21-${phase}`,private:true,dsh:{profile:{bundles:[]}}};
  if(phase!=='target'){
   const hook=join(root,'inputs','hook.cjs');
   manifest.scripts={preinstall:`node ${hook} ${join(dir,'root-preinstall.executed')}`,postinstall:`node ${hook} ${join(dir,'root-postinstall.executed')}`};
   writeFileSync(join(dir,'.pnpmfile.cjs'),`require('node:fs').writeFileSync(${JSON.stringify(join(dir,'pnpmfile.executed'))},'marker\\n'); module.exports={hooks:{readPackage:p=>p}};\n`,{flag:'wx',mode:0o600});
  }
  const pkg=join(dir,'package.json');const before=JSON.stringify(manifest,null,2)+'\n';writeFileSync(pkg,before,{flag:'wx',mode:0o600});
  writeFileSync(join(dir,'pnpm-workspace.yaml'),'packages:\n  - .\nnodeLinker: hoisted\nautoInstallPeers: false\n',{flag:'wx',mode:0o600});
  writeFileSync(join(dir,'cordis.patch.yml'),'[]\n',{flag:'wx',mode:0o600});
  writeFileSync(join(dir,'cordis.yml'),'[]\n',{flag:'wx',mode:0o600});
  const ctx=new Context();ctx.provide('loader',{entries:()=>[]});
  // Real ToolsService with an inert prompt registration seam, never an agent runner.
  ctx.provide('systemPrompt',{tools:()=>()=>{}});
  ctx.provide('profileContext',{name:phase,dir,home,installAnchor:anchor,patchPath:join(dir,'cordis.patch.yml'),startedBundles:[],overlays:[],cwd:dir,
    packageManager:{command:exe,args:['--no-global-search-paths',fileURLToPath(import.meta.url),'child'],env:{...process.env,A21_PHASE:phase,A21_MARKER_DIR:dir}}});
  const requestId=randomUUID();
  try{
   await ctx.plugin(ToolsService);
   await ctx.plugin(PluginManager,{registry:policy.registry,fallbackRegistries:[],idleTimeoutMs:45_000});
   const result=await ctx.pluginManager.installBundle(input,{enabled:false,expected,requestId,registry:policy.registry});
   emit(`${phase}-manager.json`,result);
   const logs=phases().filter(e=>e.phase===phase);
   const started=logs.filter(e=>e.event==='start');
   assert.equal(started.filter(e=>e.args[0]==='add').length,1);
   assert.equal(logs.filter(e=>e.event==='exit').length,started.length);
   for(const e of started){assert.deepEqual(e.effective,policy);assert.match(e.network,/^(EPERM|EACCES)$/);assert.match(e.write,/^(EPERM|EACCES)$/);}
   markCheck(dir);
   assert.ok(!existsSync(join(dir,'package.json.lock'))&&!existsSync(join(dir,'.plugin-manager/run.json')));
   const bundles=(await ctx.pluginManager.listBundles()).filter(x=>x.installed);
   const apps=await ctx.pluginManager.listPlugins();
   emit(`${phase}-inventory.json`,{bundles,plugins:apps,tools:ctx.tools.definitions().map(x=>x.name)});
   assert.ok(!ctx.get('uiTesting')&&!ctx.get('uiTestingWorkflow'));
   assert.ok(!ctx.tools.definitions().some(x=>x.name==='ui_testing_fixture'));
   assert.deepEqual(apps,[]);
   if(reject){
    assert.equal(result.application,'failed');
    assert.match(result.packageResult?.output??'',/restored package\.json, pnpm-lock\.yaml, and node_modules/);
    assert.equal(started.filter(e=>e.args[0]==='install').length,1);
    assert.equal(logs.filter(e=>e.event==='exit'&&e.args[0]==='install').at(-1)?.status,0);
    assert.equal(readFileSync(pkg,'utf8'),before);assert.ok(!existsSync(join(dir,'pnpm-lock.yaml')));
    assert.ok(!existsSync(join(dir,'node_modules',sentinelVersion.name)));
    assert.deepEqual(bundles,[]);
    console.log('RECOVERY_OK',dir,result.error?.code);return;
   }
   assert.equal(result.packageResult?.exitCode,0,JSON.stringify(result));
   assert.ok(['applied','restart-required'].includes(result.application),JSON.stringify(result));
   if(result.application==='restart-required')assert.equal(result.restartReason,'no-hmr');
   assert.ok(!result.warnings?.length);
   assert.equal(started.filter(e=>e.args[0]==='install').length,0);
   assert.equal(bundles.length,1);const row=bundles[0];
   assert.equal(row.name,expected.name);assert.equal(row.version,expected.version);assert.equal(row.enabled,false);
   const now=JSON.parse(readFileSync(pkg,'utf8'));assert.deepEqual(now.dsh.profile.bundles,[]);assert.deepEqual(Object.keys(now.dependencies),[expected.name]);
   const composed=loadProfileDirectory('dsh',dir,anchor,{userLayer:false});assert.deepEqual(composed.layers,[]);
   emit(`${phase}-composition.json`,{layers:composed.layers,skipped:composed.skippedBundles,liveServices:[],clientBooted:false,profile:dir});
   console.log('DISABLED_OK',phase,dir,result.application,result.restartReason??'');
   return {dir,result};
  }finally{await ctx.fiber.dispose();}
 }
 await operation('sentinel',sentinel,sentinelVersion);
 await operation('recovery',sentinel,{...sentinelVersion,version:'9.9.9'},{reject:true});
 const {dir}=await operation('target',candidate,targetVersion);
 const installed=join(dir,'node_modules',targetVersion.name);
 assert.ok(realpathSync(installed).startsWith(dir+'/'));
 const loadInstalled=p=>import(pathToFileURL(join(installed,p)));
 const {verifyHostBrowserRuntime}=await loadInstalled('src/host/fixture-runtime.js');
 const {loadDesktopTypert}=await loadInstalled('src/host/desktop-typert.js');
 const host=await verifyHostBrowserRuntime();
 assert.equal(host.playwright.entry,join(realpathSync(installed),'vendor/playwright-core/1.59.1/index.js'));
 const runnerJs=`import {loadPrivatePlaywright} from ${JSON.stringify(pathToFileURL(join(installed,'src/browser/runtime-dependencies.js')).href)}; console.log(JSON.stringify(loadPrivatePlaywright(JSON.parse(process.argv[1])).identity));`;
 const child=spawnSync(process.env.A21_NODE,['--no-global-search-paths','--input-type=module','-e',runnerJs,JSON.stringify(host.playwright)],{cwd:dir,env:Object.fromEntries(Object.entries(process.env).filter(([k])=>!['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','NODE_PATH'].includes(k))),encoding:'utf8',timeout:10000});
 assert.equal(child.status,0,child.stderr);assert.deepEqual(JSON.parse(child.stdout),host.playwright);
 const typert=loadDesktopTypert(anchor);assert.equal(typert.TypertRemoteService,require('@deepseek-ai/dsh-typert-protocol').TypertRemoteService);
 const depPaths=readdirSync(join(dir,'node_modules')).filter(x=>!x.startsWith('.'));
 assert.deepEqual(depPaths,[targetVersion.name]);
 emit('installed-dependencies.json',{host,runner:JSON.parse(child.stdout),typert:{version:typert.version,entry:typert.entry},depPaths,installed,source:'read-only imports in separate RunAsNode/Node; no service mount or browser startup'});
 console.log('TARGET_DEPENDENCIES_OK',installed);
}
