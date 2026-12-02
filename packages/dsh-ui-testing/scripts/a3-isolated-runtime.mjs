import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { join,dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash,randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const {A3_ROOT:root,A3_NODE:standalone,A3_PORT:port}=process.env;
assert.match(root,/^\/private\/tmp\/dsh-ui-a21-trial\.[A-Za-z0-9]+$/);
assert.equal(fs.realpathSync(root),root);
assert.equal(process.env.DSH_HOME,join(root,'dsh-home'));
const home=process.env.DSH_HOME,dir=join(home,'profiles/target'), dataRoot=join(root,'a3-data'), evidence=join(root,process.env.A3_RESUME?`a3-evidence-resume-${process.env.A3_RESUME}`:'a3-evidence');
const pkg=join(dir,'node_modules/dsh-ui-testing'), tarball=join(root,'inputs/dsh-ui-testing-0.3.0-a2.0.tgz');
assert.equal(createHash('sha256').update(fs.readFileSync(tarball)).digest('hex'),'c013c4d0551fca5685e620b61525575d3076b561cae9eba87641ccd6e2d91c0d');
assert.ok(!fs.existsSync(join(dir,'package.json.lock'))&&!fs.existsSync(join(dir,'.plugin-manager/run.json')));
assert.equal(fs.existsSync(dataRoot),Boolean(process.env.A3_RESUME));
if(!fs.existsSync(dataRoot))fs.mkdirSync(dataRoot,{mode:0o700});
fs.mkdirSync(evidence,{mode:0o700});
const fine=(name,d)=>fs.writeFileSync(join(evidence,name),JSON.stringify(d,null,2)+'\n',{mode:0o600,flag:'wx'});
const anchor=join(process.resourcesPath,'app.asar/dsh/node_modules/@deepseek-ai/dsh/package.json');
const r=createRequire(anchor),load=async(s)=>import(pathToFileURL(r.resolve('@deepseek-ai/'+s)));
const {Context}=await load('cordis');const boot=await load('dsh-app-boot');const {PluginManager}=await load('dsh-plugin-manager');const Loader=(await load('cordis-plugin-loader')).default;
const runtime='@deepseek-ai/'; const base='http://127.0.0.1:'+port;
const opts={name:'desktop',dir,home,cwd:dir,patchPath:join(dir,'cordis.patch.yml'),installAnchor:anchor,startedBundles:[],overlays:[],packageManager:{command:process.execPath,args:['--expose-internals',join(process.resourcesPath,'runtime/primary-runtime/dependencies/pnpm/bin/pnpm.mjs')],env:{...process.env}}};
const snapshot=()=>Object.fromEntries(['package.json','pnpm-lock.yaml','pnpm-workspace.yaml','cordis.patch.yml','cordis.yml'].map(n=>[n,fs.existsSync(join(dir,n))?createHash('sha256').update(fs.readFileSync(join(dir,n))).digest('hex'):null]));
const config=()=>boot.loadProfileDirectory('dsh',dir,anchor,{userLayer:false});
const manager=new Context();manager.provide('profileContext',opts);await manager.plugin(Loader,{baseUrl:pathToFileURL(join(dir,'package.json')).href});await manager.plugin(PluginManager,{registry:'https://registry.npmjs.org/',fallbackRegistries:[],idleTimeoutMs:20000});
const agentId='ui-a3-admitted-'+randomUUID();let call, host, stopClient;
const outcomes=[];const record=(name,answer)=>{outcomes.push({name,result:answer});console.log(name,JSON.stringify(answer).slice(0,240));};
function inventory(ctx){return [...ctx.loader.entries()].filter(e=>e.options.name==='dsh-ui-testing').map(e=>({id:e.id, name:e.options.name, state:e.fiber?.state??null}));}
async function activate(enable,index){
 const before=snapshot();const status=await manager.pluginManager.setBundleEnabled('dsh-ui-testing',enable);
 fine(`manager-${index}.json`,{before,after:snapshot(),status,bundles:(await manager.pluginManager.listBundles()).filter(x=>x.name==='dsh-ui-testing')});
 assert.equal(status.changed,true);assert.equal(config().layers.some(x=>x.packageName==='dsh-ui-testing'),enable);
 console.log('SAVED',enable,status.application,status.restartReason);
}
async function startRuntime(){
 const profile=config(); const ctx=new Context();ctx.baseUrl=pathToFileURL(dir+'/').href;ctx.provide('profileContext',{...opts,startedBundles:profile.layers.map(x=>x.packageName)});
 await ctx.plugin(boot.PluginPackages,{resolution:await boot.createRuntimeResolution({installAnchor:anchor,profile,home})});
 await ctx.plugin(Loader,{baseUrl:pathToFileURL(join(dir,'package.json')).href});
 const use=async (s,o={})=>{const m=await load(s);await ctx.plugin(m.default??m,o);};
 try{
  await use('dsh-typert-registry');
  await use('dsh-host-webserver',{host:'127.0.0.1',port:Number(port)});
  await use('dsh-credentials-local',{dshHome:home,path:join(home,'.a3-credentials.yml'),watch:false});
  await use('dsh-client-connection',{trustedHosts:[]});
  await use('dsh-api-remote-access');await use('dsh-api-gateway');
  for(const s of ['dsh-session','dsh-session-projection','dsh-llm','dsh-system-prompt','dsh-tools','dsh-tool-executor-native','dsh-agent','dsh-agent-loop']) await use(s,s==='dsh-agent-loop'?{agents:[],maxParallelToolCalls:1}:{});
  // Plugin installed and selected by original Manager; only workflow enablement is supplied as an approved ephemeral overlay.
  await boot.mountRootInclude(ctx,join(dir,'cordis.yml'),[...profile.layers.flatMap(x=>x.patches),...profile.patches,
    ...profile.layers.some(x=>x.packageName==='dsh-ui-testing')?[{id:'ui-testing',config:{localFixtureWorkflow:{enabled:true,profileDirectory:dir,dataRoot,nodeExecutable:standalone,agentSessionIds:[agentId]}}}]:[]],pathToFileURL(join(dir,'package.json')).href);
  await ctx.loader.await();
  await boot.auditStartupEntries(ctx,'a3-isolated');
  console.log('RUNTIME_ROWS',JSON.stringify(inventory(ctx)));
  const typertLoader=await load('dsh-typert-loader');
  await ctx.plugin({inject:typertLoader.inject,apply:scope=>typertLoader.apply(scope.extend({baseUrl:pathToFileURL(join(dir,'package.json')).href}),{packages:[]})});
  // The transport owns admission and cookies. Only the static index body is a harness seam.
  ctx.webServer.registerFallback((req,res)=>{if(ctx.connection.authorizeIndex(req,res)){res.writeHead(200,{'content-type':'text/plain'});res.end('isolated probe\n');}});
  return ctx;
 }catch(e){await ctx.fiber.dispose();throw e;}
}
const fetchOpts={redirect:'manual',signal:AbortSignal.timeout(8000)};
async function establish(ctx){
 const launch=new URL(ctx.connection.authenticatedUrl(base+'/'));
 // The real authorizeIndex exchange is exposed by the isolated Host for '/', not a fake identity or a persisted cookie copy.
 const browser=await fetch(launch,fetchOpts);assert.equal(browser.status,303);const owner=browser.headers.get('set-cookie')?.split(';')[0];assert.ok(owner);
 const connect=new URL('/connect',base);connect.search=launch.search;const api=await fetch(connect,fetchOpts);assert.equal(api.status,302);const notBrowser=api.headers.get('set-cookie')?.split(';')[0];assert.ok(notBrowser&&notBrowser!==owner);
 async function rpc(endpoint,args,cookie=owner){
  const response=await fetch(new URL('/api/'+endpoint,base),{...fetchOpts,signal:AbortSignal.timeout(8000),method:'POST',headers:{'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify({type:'client-request',rpcId:randomUUID(),method:endpoint,payload:{args}})});
  const type=response.headers.get('content-type')??'';
  return {status:response.status,body:type.includes('json')?await response.json():null};
 }
 return {rpc,notBrowser};
}
function business(reply){assert.equal(reply.status,200,JSON.stringify(reply));assert.equal(reply.body.result?.ok,true,JSON.stringify(reply));return reply.body.result.value;}
function resultVal(x){assert.equal(x?.ok,true,JSON.stringify(x));return x.value;}
async function nativeTool(ctx,agent,query){
 assert.equal(ctx.agents.get(agent.id),agent);
 const signal=AbortSignal.timeout(8000);const toolSet=await ctx.tools.resolve({agent,modelSelection:{provider:'a3-unused',model:'no-model-call'},signal});
 const result=await ctx.tools.execute({agent,toolSet,signal,calls:[{type:'tool_call',id:randomUUID(),name:'ui_testing_fixture',arguments:query}]});
 return result.results[0].result;
}
try{
 fine('initial.json',{profile:dir,files:snapshot(),bundle:(await manager.pluginManager.listBundles()).find(x=>x.name==='dsh-ui-testing')});
 if(process.env.A3_RESUME&&!config().layers.some(x=>x.packageName==='dsh-ui-testing'))await activate(true,'resume-from-disabled');
 else if(!process.env.A3_RESUME)await activate(true,'enable');
 host=await startRuntime();
 assert.ok(host.get('uiTesting')&&host.get('uiTestingWorkflow'));assert.equal(inventory(host).length,1);
 fine('host-loaded.json',{entries:inventory(host),workflow:true,overviewDescriptor:!!host.typert.local.get('uiTesting/overview'),workflowDescriptor:!!host.typert.local.get('uiTestingWorkflow/workflow')});
 const {rpc,notBrowser}=await establish(host);call=rpc;
 const workflow=async q=>business(await rpc('uiTestingWorkflow/workflow',{query:q}));
 const overview=rpc('uiTesting/overview',{query:{schemaVersion:1}});
 assert.equal(resultVal(business(await overview)).workflowVersion,1);record('authenticated-overview',await overview);
 const unauthorized=await rpc('uiTesting/overview',{query:{schemaVersion:1}},'');assert.equal(unauthorized.status,401);record('unauthenticated-rejected',unauthorized);
 const operator=await rpc('uiTesting/overview',{query:{schemaVersion:1}},notBrowser);assert.deepEqual(business(operator),{ok:false,code:'FORBIDDEN'});record('authenticated-api-not-browser-rejected',operator);
 const project=resultVal(await workflow({op:'createProject',name:'A3 Browser owner'}));
 const run=resultVal(await workflow({op:'createRun',projectId:project.id,mode:'explorer-only',url:'fixture://library/'}));
 const status=resultVal(await workflow({op:'status',runId:run.id}));assert.equal(status.status,'created');record('browser-created-and-queried',status.status);
 assert.deepEqual(await workflow({op:'createRun',projectId:project.id,mode:'discovery',url:'https://example.invalid/'}),{ok:false,code:'INVALID_INPUT'});record('bad-url-rejected',true);
 const noEvidence=await workflow({op:'evidence',runId:run.id,filename:'not-indexed.png'});assert.deepEqual(noEvidence,{ok:false,code:'NOT_READY'});record('uncompleted-evidence-denied',noEvidence);
 const allowed=await host.agentLoop.create(agentId,{}, {cwd:dir});const unadmitted=await host.agentLoop.create('a3-unadmitted-'+randomUUID(),{}, {cwd:dir});
 const aRun=await nativeTool(host,allowed,{op:'createProject',name:'A3 Agent owner'});record('agent-native-create-project',aRun);
 const v=JSON.parse(aRun.content.find(x=>x.type==='text').text);const other=resultVal(v);
 const ar=await nativeTool(host,allowed,{op:'createRun',projectId:other.id,mode:'discovery',url:'fixture://library/'});
 const foreign=resultVal(JSON.parse(ar.content.find(x=>x.type==='text').text));
 assert.deepEqual(await workflow({op:'listRuns',projectId:other.id}),{ok:false,code:'NOT_FOUND'});assert.deepEqual(await workflow({op:'cancelRun',runId:foreign.id}),{ok:false,code:'NOT_FOUND'});record('browser-cross-project-and-cross-run-rejected',true);
 const denied=await nativeTool(host,unadmitted,{op:'listProjects'});assert.match(JSON.stringify(denied),/UNKNOWN_TOOL/);record('unadmitted-agent-rejected',true);
 const own=resultVal(await workflow({op:'cancelRun',runId:run.id}));assert.equal(own.status,'cancelled');record('own-unstarted-run-cancelled',true);
 await activate(false,'disable');
 // Dispose only the actual installed row in this isolated loader; Host is no-HMR and the Manager saved the patch change.
 const original=inventory(host)[0];await host.loader.remove(original.id);await delay(100);
 assert.ok(!host.get('uiTesting')&&!host.get('uiTestingWorkflow'));assert.equal(host.tools.definitions().some(x=>x.name==='ui_testing_fixture'),false);
 const old=await call('uiTesting/overview',{query:{schemaVersion:1}});assert.ok(old.status===404||['gateway/definition-unavailable','gateway/service-unavailable'].includes(old.body?.result?.error?.code));record('old-remote-invalid-after-disable',old);
 await host.fiber.dispose();host=undefined;
 await activate(true,'re-enable');host=await startRuntime();assert.ok(host.get('uiTestingWorkflow'));record('reloaded-on-reenable',true);
 await activate(false,'final-disable');await host.fiber.dispose();host=undefined;
 assert.ok(!fs.existsSync(join(dataRoot,'browser')));assert.ok(!fs.existsSync(join(dir,'.plugin-manager/run.json')));
 const before=snapshot(),removed=await manager.pluginManager.removeBundle('dsh-ui-testing');fine('uninstall.json',{before,after:snapshot(),removed,bundles:(await manager.pluginManager.listBundles()).filter(x=>x.name==='dsh-ui-testing')});
 assert.equal(removed.packageResult?.exitCode,0);assert.equal(fs.existsSync(pkg),false);record('uninstalled-without-browser-lease',true);
}finally{fine('checks.json',outcomes);await host?.fiber.dispose();await manager.fiber.dispose();}
