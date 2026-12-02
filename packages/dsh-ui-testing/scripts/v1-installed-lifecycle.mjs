// Exact V1 installed lifecycle in the synthetic warm profile. No formal profile, credential, renderer or provider.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const { WARM_ROOT:root, V1_LIFECYCLE_PORT:portText, V1_RUNNER_NODE:nodeExecutable,
  V1_LIFECYCLE_VERSION:version='0.3.0-v1.0' }=process.env;
const expectedDigests=new Map([
  ['0.3.0-v1.0','ad8c6c77b1ded80c32dc2663f86c5b0b5a2da78b645493b586a1dd482f23e7e3'],
  ['0.3.0-v1.1','d2e0e3635b867d83a591a7dfbf2e595d6d3bfdcabe026ebd022ea2b900d1de4b'],
]);
assert.ok(expectedDigests.has(version));
assert.match(root,/^\/private\/tmp\/dsh-v1(?:-1)?-warm\.[A-Za-z0-9]+$/);
assert.equal(fs.realpathSync(root),root);
assert.equal(fs.statSync(root).mode&0o777,0o700);
assert.equal(process.env.HOME,join(root,'home'));
assert.equal(process.env.DSH_HOME,join(root,'dsh-home'));
const port=Number(portText);
assert.ok(Number.isSafeInteger(port)&&port>=1024&&port<=65535);
const home=join(root,'dsh-home'),dir=join(home,'profiles/warm');
const anchor=join(process.resourcesPath,'app.asar/dsh/node_modules/@deepseek-ai/dsh/package.json');
const require=createRequire(anchor), load=key=>import(pathToFileURL(require.resolve('@deepseek-ai/'+key)));
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const tgz=join(root,`inputs/dsh-ui-testing-${version}.tgz`);
assert.equal(sha(tgz),expectedDigests.get(version));
assert.equal(JSON.parse(fs.readFileSync(join(dir,'node_modules/dsh-ui-testing/package.json'))).version,version);
assert.ok(!fs.existsSync(join(dir,'package.json.lock'))&&!fs.existsSync(join(dir,'.plugin-manager/run.json')));
const { Context }=await load('cordis');
const boot=await load('dsh-app-boot');
const original=boot.loadProfileDirectory('dsh',dir,anchor,{userLayer:false});
assert.ok(!original.layers.some(row=>row.packageName==='dsh-ui-testing'));
const dataRoot=fs.mkdtempSync(join(root,'v1-lifecycle-data-'));
const proof=[];
const report=(name,value={})=>{proof.push({name,...value});console.log(name,JSON.stringify(value));};
const ctx=new Context();
const patchPath=join(dir,'cordis.patch.yml');
const hashes=()=>Object.fromEntries(['package.json','cordis.patch.yml','cordis.yml','pnpm-lock.yaml','pnpm-workspace.yaml'].map(name=>[name,sha(join(dir,name))]));
const before=hashes();
const levels=[];
ctx.logger.exporter({levels:{default:2},export:({type,name,args})=>{
  if(type!=='warn'&&type!=='error')return;
  const signature=typeof args?.[0]==='string'&&/^[\w :.,/%-]{1,160}$/.test(args[0]) ? args[0] : undefined;
  levels.push({type,name,...(signature?{signature}:{})});
}});
const base=`http://127.0.0.1:${port}`;
const withBrowser=process.env.V1_LIFECYCLE_BROWSER==='1';
const bundle=join(dir,'node_modules/dsh-ui-testing');
const browserFile=name=>import(pathToFileURL(join(bundle,'src/browser',name)));
const use=async(name,config)=>{const module=await load(name);await ctx.plugin(module.default??module,config);};
const row=()=>[...ctx.loader.entries()].find(entry=>entry.options.name==='dsh-ui-testing');
let pnpmCalled=false;
const opts={name:'desktop',dir,home,cwd:dir,patchPath,installAnchor:anchor,startedBundles:[],overlays:[],packageManager:{
  get command(){pnpmCalled=true;throw new Error('Enable/disable must not start pnpm');},args:[],env:{},
}};
ctx.baseUrl=pathToFileURL(dir+'/').href;
ctx.provide('profileContext',opts);
let ready=false;
const readiness=new Set();
ctx.provide('appReady',{onReady(fn){if(ready)fn();else readiness.add(fn);return()=>readiness.delete(fn);}});
const optsHttp={redirect:'manual'};
const endpoint='uiTestingWorkflow/workflow';
let manager,changed=false,configWritten=false;
try{
  await ctx.plugin(boot.PluginPackages,{resolution:await boot.createRuntimeResolution({installAnchor:anchor,profile:original,home})});
  await use('cordis-plugin-loader',{baseUrl:pathToFileURL(join(dir,'package.json')).href});
  await use('cordis-plugin-timer');
  await use('dsh-typert-registry');
  await use('dsh-host-webserver',{host:'127.0.0.1',port});
  await use('dsh-credentials-local',{dshHome:home,path:join(root,'.v1-lifecycle-credentials.yml'),watch:false});
  await use('dsh-client-connection',{trustedHosts:[]});
  await use('dsh-api-remote-access');
  await use('dsh-api-gateway');
  await use('dsh-config-editor');
  await boot.mountRootInclude(ctx,join(dir,'cordis.yml'),[],pathToFileURL(join(dir,'package.json')).href);
  await ctx.loader.await();
  await use('dsh-hmr',{root:[]});
  await use('dsh-plugin-manager',{registry:'https://registry.npmjs.org/',fallbackRegistries:[],idleTimeoutMs:10_000});
  await use('dsh-typert-loader',{packages:[]});
  ready=true;
  for(const callback of readiness)callback();
  readiness.clear();
  manager=ctx.get('pluginManager');
  ctx.webServer.registerFallback((req,res)=>{if(ctx.connection.authorizeIndex(req,res))res.writeHead(200,{'content-type':'text/plain'}).end('isolated acceptance');});
  const start=new URL(ctx.connection.authenticatedUrl(base+'/'));
  const login=await fetch(start,{...optsHttp,signal:AbortSignal.timeout(8_000)});
  const browser=login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(browser&&login.status===303);
  const other=new URL('/connect',base);other.search=start.search;
  const apiLogin=await fetch(other,{...optsHttp,signal:AbortSignal.timeout(8_000)});
  const api=apiLogin.headers.get('set-cookie')?.split(';')[0];
  assert.ok(api&&api!==browser&&apiLogin.status===302);
  async function rpc(method,args,cookie=browser){
    const response=await fetch(new URL('/api/'+method,base),{...optsHttp,signal:AbortSignal.timeout(8_000),method:'POST',
      headers:{'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify({type:'client-request',rpcId:randomUUID(),method,payload:{args}})});
    const json=response.headers.get('content-type')?.includes('json');
    return {status:response.status,body:json?await response.json():null};
  }
  const business=reply=>{assert.equal(reply.status,200,JSON.stringify(reply));assert.equal(reply.body?.result?.ok,true,JSON.stringify(reply));return reply.body.result.value;};
  const value=result=>{assert.equal(result?.ok,true,JSON.stringify(result));return result.value;};
  const overview=(cookie=browser)=>rpc('uiTesting/overview',{query:{schemaVersion:1}},cookie);
  const ask=(query,cookie=browser)=>rpc(endpoint,{query},cookie);
  const active=await manager.setBundleEnabled('dsh-ui-testing',true);
  changed=active.changed===true;
  assert.equal(active.application,'applied',JSON.stringify(active));
  assert.ok(row()?.fiber&&ctx.get('uiTesting'));
  assert.deepEqual(business(await overview()),{ok:false,code:'FORBIDDEN'});
  report('installed HMR enable; bare workbench fails closed',{application:active.application});
  await ctx.configEditor.edit(row(),config=>({...config,localFixtureWorkflow:{enabled:true,profileDirectory:dir,dataRoot,nodeExecutable}}));
  configWritten=true;
  assert.ok(ctx.get('uiTestingWorkflow'));
  assert.equal(value(business(await overview())).workflowVersion,1);
  assert.equal((await overview('')).status,401);
  assert.deepEqual(business(await overview(api)),{ok:false,code:'FORBIDDEN'});
  assert.deepEqual(business(await ask({op:'listProjects'},api)),{ok:false,code:'FORBIDDEN'});
  report('official config editor opt-in; browser owner only',{anonymousStatus:401,otherAuthenticatedPeer:'FORBIDDEN'});
  const project=value(business(await ask({op:'createProject',name:'Installed lifecycle synthetic requirement'})));
  const run=value(business(await ask({op:'createRun',projectId:project.id,mode:'requirement',url:'',requirementsText:'REQ-1: / contains "Community Library"'})));
  value(business(await ask({op:'startRun',runId:run.id})));
  const end=Date.now()+10_000;
  for(;;){
    const current=value(business(await ask({op:'status',runId:run.id})));
    if(current.status!=='running'){assert.equal(current.status,'completed');break;}
    assert.ok(Date.now()<end);
    await new Promise(resolve=>setTimeout(resolve,30));
  }
  const design=value(business(await ask({op:'design',runId:run.id})));
  assert.equal(design.coverage.verified,0);
  assert.equal(design.ai.status,'unavailable');
  assert.deepEqual(business(await ask({op:'evidence',runId:run.id,filename:'not-indexed.png'})),{ok:false,code:'NOT_FOUND'});
  assert.ok(!fs.existsSync(join(dataRoot,'browser')));
  report('installed HTTP workflow; unobserved and no fake evidence',{verified:0,unindexed:'NOT_FOUND'});
  const expectWithdrawn=async read=>{
    const result=await read();
    assert.ok(result.status===404||['gateway/definition-unavailable','gateway/service-unavailable'].includes(result.body?.result?.error?.code),JSON.stringify(result));
  };
  if(withBrowser){
    const browserRoot=join(dataRoot,'browser'), deadline=Date.now()+40_000;
    const automation=value(business(await ask({op:'createAutomationRun',projectId:project.id,caseId:'library-navigation',review:'approve-fixture-case-v1'})));
    value(business(await ask({op:'startRun',runId:automation.id})));
    const {openLeaseStore}=await browserFile('lease-store.js');
    const {createProcessSupervisor}=await browserFile('process-supervisor.js');
    const ledgerPath=join(browserRoot,'browser-leases.sqlite');
    while(!fs.existsSync(ledgerPath)){assert.ok(Date.now()<deadline,'lease ledger never initialized');await wait(20);}
    const ledger=openLeaseStore(browserRoot);
    try{
      let lease=ledger.current();
      while(lease?.state!=='active'){
        assert.ok(Date.now()<deadline,'Chromium lease never became active');
        await wait(20);
        lease=ledger.current();
      }
      assert.ok(lease.processes.some(item=>item.role==='runner')&&lease.processes.some(item=>item.role==='browser'));
      const disabled=await manager.setBundleEnabled('dsh-ui-testing',false);
      changed=false;
      assert.equal(disabled.application,'applied',JSON.stringify(disabled));
      assert.equal(ctx.get('uiTestingWorkflow'),undefined);
      assert.equal(ledger.current(),null);
      const supervisor=createProcessSupervisor({timeoutMs:5_000});
      for(const {identity} of lease.processes)assert.equal(await supervisor.verify(identity),'gone');
      const db=new DatabaseSync(join(dataRoot,'workflow.sqlite'),{readOnly:true});
      try{
        assert.equal(db.prepare('SELECT status FROM runs WHERE id = ?').get(automation.id).status,'cancelled');
        assert.equal(db.prepare('SELECT count(*) AS n FROM results WHERE run_id = ?').get(automation.id).n,0);
      }finally{db.close();}
      await expectWithdrawn(()=>ask({op:'status',runId:automation.id}));
      report('official HMR disabled installed V1 with active Chromium',{application:disabled.application,status:'cancelled',leaseReleased:true,
        registeredGone:lease.processes.map(item=>item.role),noPublishedResult:true});
    }finally{ledger.close();}
    const onAgain=await manager.setBundleEnabled('dsh-ui-testing',true);
    changed=onAgain.changed===true;
    assert.equal(onAgain.application,'applied',JSON.stringify(onAgain));
    assert.ok(ctx.get('uiTestingWorkflow'));
    assert.equal(value(business(await ask({op:'status',runId:automation.id}))).status,'cancelled');
    report('re-enable preserved original cancelled generation',{application:onAgain.application});
  }
  await ctx.configEditor.edit(row(),(_current,inherited)=>inherited);
  configWritten=false;
  assert.equal(ctx.get('uiTestingWorkflow'),undefined);
  const off=await manager.setBundleEnabled('dsh-ui-testing',false);
  changed=false;
  assert.equal(off.application,'applied',JSON.stringify(off));
  assert.equal(ctx.get('uiTesting'),undefined);
  await expectWithdrawn(()=>overview());
  const entry=(await manager.listBundles()).find(item=>item.name==='dsh-ui-testing');
  assert.ok(entry?.installed&&!entry.enabled);
  assert.ok(!pnpmCalled);
  const after=hashes();
  for(const name of ['package.json','cordis.yml','pnpm-workspace.yaml','pnpm-lock.yaml'])assert.equal(after[name],before[name],name);
  report('HMR disable revoked old browser route; package remains isolated-disabled',{application:off.application,pnpmCalled,exactStateHashes:after,patchByteIdentical:after['cordis.patch.yml']===before['cordis.patch.yml'],loggerDiagnostics:levels});
}finally{
  try {
    if (configWritten&&row()?.fiber) await ctx.configEditor.edit(row(),(_current,inherited)=>inherited);
    if (changed&&manager) await manager.setBundleEnabled('dsh-ui-testing',false);
  } finally {
    await ctx.fiber.dispose();
    fs.writeFileSync(join(dataRoot,'lifecycle.json'),JSON.stringify(proof,null,2)+'\n',{mode:0o600,flag:'wx'});
    console.log('evidence',dataRoot);
  }
}
