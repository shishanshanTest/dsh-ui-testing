// Real Chromium through packaged Host + Typert; Electron RunAsNode, not installed Desktop UI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const {DSH_INSTALL_DIR:install,B5_NODE_EXECUTABLE:nodeExecutable}=process.env;
assert.ok(install&&nodeExecutable);
const require=createRequire(join(install,'package.json'));
const installed=name=>pathToFileURL(require.resolve(`@deepseek-ai/${name}`)).href;
const packageDir=process.env.B5_BUNDLE_DIR
  ? pathToFileURL(fs.realpathSync(process.env.B5_BUNDLE_DIR)+'/')
  : new URL('../',import.meta.url);
const only=process.env.A2_SMOKE_ONLY==='1';
const v1=process.env.V1_SMOKE==='1';
const modelSmoke=process.env.V1_PROVIDER_SMOKE==='1';
const syntheticProvider=modelSmoke&&Boolean(process.env.V1_SYNTHETIC_PROVIDER_RECEIPT);
assert.ok(Number(only)+Number(v1)+Number(modelSmoke)<=1);
if(modelSmoke)assert.ok(process.env.DSH_UI_TEST_V1_API_KEY&&process.env.DSH_UI_TEST_V1_PROVIDER&&process.env.DSH_UI_TEST_V1_MODEL,
  'Supply all three independent model test inputs through the launch environment');
const {Context}=await import(installed('cordis'));
const {TypertRegistry}=await import(installed('dsh-typert-registry'));
const {TypertGatewayService}=await import(installed('dsh-api-gateway'));
const {HostConnectionService,Peer}=await import(installed('dsh-client-connection'));
const {ToolsService}=await import(installed('dsh-tools'));
const loader=await import(installed('dsh-typert-loader'));
const {default:plugin}=await import(new URL('src/host/index.js',packageDir));
const root=fs.realpathSync(fs.mkdtempSync(fileURLToPath(new URL('../../../artifacts/b5-host-',import.meta.url))));
const home=join(root,'home'), profile=join(home,'profiles','desktop'), dataRoot=join(root,'data');
for(const path of [profile,dataRoot])fs.mkdirSync(path,{recursive:true,mode:0o700});
const htmlUrl='html://demo-guide/';
let source,sourceUrl,color='#12487a';
const httpCalls=[];
if(v1){
  fs.mkdirSync(join(dataRoot,'targets'),{mode:0o700});
  fs.writeFileSync(join(dataRoot,'targets','guide.html'),'<title>Local guide</title><h1>Local guide</h1><a href="/help.html">Help</a><a href="/private">Outside approval</a>',{mode:0o600});
  fs.writeFileSync(join(dataRoot,'targets','help.html'),'<title>Guide help</title><h1>Guide help</h1>',{mode:0o600});
  source=createServer((req,res)=>{
    httpCalls.push(req.url);
    if(req.url!=='/'){res.writeHead(418).end();return;}
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','X-UI-Testing-Target':'static-v1'});
    res.end(`<title>Colored fixture</title><h1 style="color:${color}">Colored fixture</h1><p style="background:${color};width:400px;height:90px">Checked in Chromium</p><a href="/admin">Do not request</a><script>document.title='Unexpected JS'</script>`);
  });
  await new Promise((resolve,reject)=>{source.once('error',reject);source.listen(0,'127.0.0.1',resolve);});
  sourceUrl=`http://127.0.0.1:${source.address().port}/`;
}
console.log(`B5 Host artifacts: ${root}`);
const host=new Context();
const agent={id:'b5-e2e-agent'};
let tool;
host.provide('profileContext',{name:'desktop',home,dir:profile,installAnchor:join(install,'package.json')});
host.provide('remoteAccess',{decide:()=>({kind:'allow'})});
host.provide('agents',{get:id=>id===agent.id?agent:undefined});
// ToolsService uses this prompt registration seam. No prompt generation or model is invoked.
host.provide('systemPrompt',{ tools:()=>()=>{} });
await host.plugin(TypertRegistry);
await host.plugin(ToolsService);
await host.plugin(ctx=>{new HostConnectionService(ctx,[],{});});
await host.plugin(TypertGatewayService,{});
let receipt;
if(modelSmoke){
  const {setupV1Provider}=await import('./v1-provider-bootstrap.mjs');
  const apiKey=process.env.DSH_UI_TEST_V1_API_KEY;
  delete process.env.DSH_UI_TEST_V1_API_KEY; // no ambient copy for other services or runners
  receipt=await setupV1Provider(host,{install:join(install,'package.json'),provider:process.env.DSH_UI_TEST_V1_PROVIDER,model:process.env.DSH_UI_TEST_V1_MODEL,apiKey});
}
const fiber=host.plugin(plugin,{localFixtureWorkflow:{enabled:true,profileDirectory:profile,dataRoot,nodeExecutable,agentSessionIds:[agent.id],
  aiDesign:modelSmoke,
  ...(v1?{staticTargets:[{url:htmlUrl,pages:{'/':'guide.html','/help.html':'help.html'}},{url:sourceUrl,pages:['/']}]}:{})}});
await fiber;
// Lookup in the real DSH registry; execution below deliberately does not involve a model.
tool=host.tools.definitions().find(definition=>definition.name==='ui_testing_fixture');
assert.ok(tool,'DSH ToolsService accepted and registered the constrained Tool');
const row={options:{name:'dsh-ui-testing'},fiber,disabled:false};
host.provide('loader',{entries:()=>[row]});
await host.plugin({inject:loader.inject,apply:ctx=>loader.apply(ctx.extend({ baseUrl: new URL('package.json',packageDir).href }),{packages:[]})});
const browser=host.connection.browserPeer;
const invoke=(query,peer=browser)=>host.typertGateway.invoke({namespace:'uiTestingWorkflow',method:'workflow',args:{query},peer});
async function call(query){const r=await invoke(query);assert.ok(r.ok,JSON.stringify(r));return r.value;}
async function done(run,expected){
  const deadline=Date.now()+90_000;
  for(;;){const result=await call({op:'status',runId:run.id});
    if(!['running','cancelling','pausing'].includes(result.status)) {assert.equal(result.status,expected,JSON.stringify(result));return result;}
    assert.ok(Date.now()<deadline,'Run deadline');await wait(150);
  }
}
const summary=[];
const startAndRead=async run=>{
  await call({op:'startRun',runId:run.id});
  await done(run,'completed');
  return call({op:'graph',runId:run.id});
};
try{
  const cap=await host.typertGateway.invoke({namespace:'uiTesting',method:'overview',args:{query:{schemaVersion:1}},peer:browser});
  assert.equal(cap.value.workflowVersion,1);
  const forged=new Peer(host,{principal:{kind:'owner'}});
  assert.deepEqual(await invoke({op:'listProjects'},forged),{ok:false,code:'FORBIDDEN'});
  const project=await call({op:'createProject',name:'B5 Library'});
  assert.deepEqual((await tool.execute({op:'listRuns',projectId:project.id},{agent,signal:new AbortController().signal})).ok,false);
  assert.equal((await tool.execute({op:'createProject',name:'Agent workspace'},{agent,signal:new AbortController().signal})).ok,true);
  assert.deepEqual(await tool.execute({op:'listProjects'},{agent:{...agent},signal:new AbortController().signal}),{ok:false,code:'FORBIDDEN'});
  assert.equal((await invoke({op:'createRun',projectId:project.id,mode:'discovery',url:'http://127.0.0.1:9/'})).ok,false);
  if(v1){
    const createRun=async (url,mode='explorer-only',requirementsText='')=>call({op:'createRun',projectId:project.id,url,mode,requirementsText});
    const requirements=await createRun('','requirement','REQ-1: / contains "Library"');
    assert.equal((await startAndRead(requirements)).status,'unobserved');
    assert.equal(fs.existsSync(join(dataRoot,'browser')),false,'requirements only never opens browser data');
    const unobserved=await call({op:'design',runId:requirements.id});
    assert.equal(unobserved.coverage.verified,0);
    summary.push({name:'requirements-only',browser:false,ai:unobserved.ai.status,verified:0});

    const other=await call({op:'createProject',name:'Another fixture project'});
    const html=await createRun(htmlUrl);
    const htmlGraph=await startAndRead(html);
    assert.deepEqual(htmlGraph.pages.map(page=>page.title),['Local guide','Guide help']);
    assert.equal(htmlGraph.edges.find(edge=>edge.to.endsWith('/private')).reason,'unapproved-path');
    const htmlReport=await call({op:'report',runId:html.id});
    assert.match(htmlReport,/approved static HTML/);
    assert.ok(htmlReport.includes(htmlUrl));
    assert.doesNotMatch(htmlReport,/local library fixture/);
    summary.push({name:'approved HTML',runId:html.id,pages:htmlGraph.pages.length,blockedPath:true,targetRecordedInReport:true});

    const automationRuns=[];
    const requestAutomation=(caseId)=>call({op:'createAutomationRun',projectId:project.id,caseId,review:'approve-fixture-case-v1'});
    for(const caseId of ['library-navigation','library-navigation','library-navigation-negative']){
      const run=await requestAutomation(caseId);
      const graph=await startAndRead(run);
      const wanted=caseId.endsWith('negative')?'failed':'passed';
      assert.equal(graph.automation.status,wanted,JSON.stringify(graph.automation));
      assert.equal(graph.automation.category,wanted==='failed'?'product-difference':null);
      assert.equal(graph.pages.length,2);
      const verdicts=graph.automation.steps[0].assertions;
      assert.deepEqual(verdicts.map(row=>row.status),['passed','passed',wanted]);
      for(const {evidenceRef:ref} of verdicts){
        const page=await call({op:'pageDetail',runId:run.id,stateHash:ref.stateHash});
        if(ref.kind==='title')assert.equal(page.title,'Community Library');
        else assert.ok((await call({op:'evidence',runId:run.id,filename:ref.filename})).sizeBytes>0);
      }
      assert.deepEqual(await invoke({op:'evidence',runId:run.id,filename:'fake.txt'}),{ok:false,code:'NOT_FOUND'});
      automationRuns.push({runId:run.id,caseId,verdicts:verdicts.map(row=>row.status),category:graph.automation.category});
    }
    const cancel=await requestAutomation('library-navigation');
    await call({op:'startRun',runId:cancel.id});
    const {openLeaseStore}=await import(new URL('src/browser/lease-store.js',packageDir));
    const store=openLeaseStore(join(dataRoot,'browser'));
    try{
      const deadline=Date.now()+30_000;
      while(store.current()?.state!=='active'){assert.ok(Date.now()<deadline,'Automation activation deadline');await wait(20);}
      await call({op:'cancelRun',runId:cancel.id});
      await done(cancel,'cancelled');
      assert.equal(store.current(),null);
    }finally{store.close();}
    summary.push({name:'Automation',runs:automationRuns,cancelled:cancel.id,leaseReleased:true});

    const capture=async()=>{
      const run=await createRun(sourceUrl);
      const graph=await startAndRead(run);
      assert.deepEqual(graph.pages.map(page=>page.title),['Colored fixture']);
      assert.equal(graph.edges.find(edge=>edge.to.endsWith('/admin')).reason,'unapproved-path');
      return {runId:run.id,stateHash:graph.pages[0].stateHash};
    };
    const original=await capture();
    const visual=(op,fields={})=>call({op,projectId:project.id,...fields});
    let baseline=await visual('visualCreate',{capture:original});
    assert.equal(baseline.status,'pending');
    assert.equal((await visual('visualCompare',{baselineId:baseline.baselineId,capture:original})).status,'unapproved');
    baseline=await visual('visualConfirm',{baselineId:baseline.baselineId});
    assert.equal(baseline.status,'approved');
    const stable=await visual('visualCompare',{baselineId:baseline.baselineId,capture:await capture()});
    assert.equal(stable.status,'match');
    assert.equal(stable.changedPixels,0);
    color='#b02141';
    const changedCapture=await capture();
    const changed=await visual('visualCompare',{baselineId:baseline.baselineId,capture:changedCapture});
    assert.equal(changed.status,'different');
    assert.ok(changed.changedPixels>0);
    const diff=await visual('visualEvidence',{evidenceToken:changed.diffImageRef.evidenceToken});
    assert.equal(createHash('sha256').update(Buffer.from(diff.base64,'base64')).digest('hex'),diff.sha256);
    assert.deepEqual(await invoke({op:'visualEvidence',projectId:other.id,evidenceToken:changed.diffImageRef.evidenceToken}),{ok:false,code:'NOT_FOUND'});
    const update=await visual('visualCreate',{capture:changedCapture});
    assert.equal(update.status,'pending');
    assert.equal((await visual('visualConfirm',{baselineId:update.baselineId})).version,2);
    assert.deepEqual((await visual('visualHistory')).baselines.map(row=>[row.version,row.status]),[[1,'approved'],[2,'approved']]);
    assert.deepEqual(httpCalls,['/','/','/']);
    summary.push({name:'Visual',configuredLoopback:true,approvedVersions:[1,2],stablePixels:stable.changedPixels,
      changedPixels:changed.changedPixels,diffSha256:diff.sha256,sourceRequests:httpCalls});

    const activeAtDispose=await requestAutomation('library-navigation');
    await call({op:'startRun',runId:activeAtDispose.id});
    const ledger=openLeaseStore(join(dataRoot,'browser'));
    try{
      const deadline=Date.now()+30_000;
      while(ledger.current()?.state!=='active'){assert.ok(Date.now()<deadline,'Plugin disposal activation deadline');await wait(20);}
      await fiber.dispose();
      assert.equal(ledger.current(),null);
      const {DatabaseSync}=await import('node:sqlite');
      const check=new DatabaseSync(join(dataRoot,'workflow.sqlite'),{readOnly:true});
      try{assert.equal(check.prepare('SELECT status FROM runs WHERE id = ?').get(activeAtDispose.id).status,'cancelled');}finally{check.close();}
      assert.equal(tool===host.tools.definitions().find(definition=>definition.name==='ui_testing_fixture'),false);
      summary.push({name:'active isolated Host disposal',runId:activeAtDispose.id,status:'cancelled',leaseReleased:true});
    }finally{ledger.close();}
    console.log('V1 requirements-only, HTML, URL, Automation, Visual and Host disposal verified in isolation');
  }
  if(modelSmoke){
    const selection={provider:receipt.provider,model:receipt.model};
    const scenarios=[
      ['requirement','','REQ-1: / contains "Community Library"'],
      ['discovery','fixture://library/',''],
      ['hybrid','fixture://library/','REQ-1: / contains "Community Library"'],
    ];
    for(const [mode,url,requirementsText] of scenarios){
      const run=await call({op:'createRun',projectId:project.id,mode,url,requirementsText});
      const before=receipt.snapshot();
      const graph=await startAndRead(run);
      const after=receipt.snapshot();
      const design=await call({op:'design',runId:run.id});
      const modelSummary={mode,runId:run.id,selection,responseSource:syntheticProvider?'synthetic-http-fixture':'live-provider',calls:after.totalCalls-before.totalCalls,
        textDeltas:after.textDeltas-before.textDeltas,stop:after.finish.stop-before.finish.stop,
        observation:design.observationStatus,verified:design.coverage.verified??0,
        aiStatus:design.ai.status,aiCode:design.ai.code??null,suggestions:design.ai.testCases.length};
      summary.push(modelSummary);
      fs.writeFileSync(join(root,`model-${mode}.json`),JSON.stringify(modelSummary,null,2)+'\n',{mode:0o600,flag:'wx'});
      assert.equal(modelSummary.calls,1);
      assert.equal(modelSummary.stop,1);
      assert.equal(design.ai.status,'generated');
      assert.ok(modelSummary.suggestions>0);
      if(!url){
        assert.equal(graph.pages.length,0);
        assert.equal(design.coverage.verified,0);
        assert.equal(fs.existsSync(join(dataRoot,'browser')),false,'targetless model workflow must not open the browser');
      } else assert.equal(new Set(graph.pages.map(page=>page.url)).size,3);
    }
    console.log(syntheticProvider?'V1 model workflow verified with synthetic HTTP responses (no external provider call)':
      'V1 real DSH provider completed three design modes in isolated Host');
  }
  for(const mode of (v1||modelSmoke)?[]:only?['hybrid']:['explorer-only','discovery','requirement','hybrid']){
    const req=mode==='requirement'?'requirements.md':mode==='hybrid'?'partial.md':null;
    const run=await call({op:'createRun',projectId:project.id,mode,url:'fixture://library/',requirementsText:req?fs.readFileSync(new URL(`../tests/fixtures/b4-site/${req}`,import.meta.url),'utf8'):''});
    await call({op:'startRun',runId:run.id});
    await done(run,'completed');
    const graph=await call({op:'graph',runId:run.id});assert.equal(new Set(graph.pages.map(x=>x.url)).size,3);
    const design=await call({op:'design',runId:run.id});
    if(mode==='explorer-only')assert.equal(design,null);
    if(mode==='discovery')assert.equal(design.coverage.status,'not-applicable');
    if(mode==='requirement')assert.deepEqual([design.coverage.conform,design.coverage.difference,design.coverage.unverified],[3,1,1]);
    if(mode==='hybrid')assert.ok(design.coverage.difference&&design.findings.length);
    const screenshot=graph.pages[0].artifacts.find(x=>x.kind==='png');
    const evidence=await call({op:'evidence',runId:run.id,filename:screenshot.filename});assert.equal(evidence.sha256,screenshot.sha256);
    const png=Buffer.from(evidence.base64,'base64');
    assert.equal(png.length,screenshot.sizeBytes);
    assert.equal(createHash('sha256').update(png).digest('hex'),screenshot.sha256);
    const report=await call({op:'report',runId:run.id});assert.match(report,/local library fixture/);
    assert.equal((await invoke({op:'evidence',runId:run.id,filename:'cleanup.json'})).ok,false);
    summary.push({runId:run.id,mode,pages:3,states:graph.pages.length,coverage:design?.coverage??null,cases:design?.testCases.length??0,sha256:evidence.sha256});
    console.log(mode,'real browser workflow completed');
  }
  if(!only&&!v1&&!modelSmoke){
  const cancel=await call({op:'createRun',projectId:project.id,mode:'explorer-only',url:'fixture://library/'});
  await call({op:'startRun',runId:cancel.id});
  // Wait until a browser is registered; this cancellation is not a pre-spawn mock.
  const {openLeaseStore}=await import('../src/browser/lease-store.js');
  const store=openLeaseStore(join(dataRoot,'browser'));
  try{
    const deadline=Date.now()+30_000;
    while(store.current()?.state!=='active'){assert.ok(Date.now()<deadline,'Browser activation deadline');await wait(40);}
    await call({op:'cancelRun',runId:cancel.id});
    await done(cancel,'cancelled');
    assert.equal(store.current(),null);
    summary.push({runId:cancel.id,mode:'explorer-only',cancelled:true,leaseReleased:true});
  }finally{store.close();}
  }
  fs.writeFileSync(join(root,'summary.json'),JSON.stringify(summary,null,2)+'\n',{mode:0o600,flag:'wx'});
}finally{
  try{await host.fiber.dispose();}
  finally{if(source)await new Promise((resolve,reject)=>source.close(error=>error?reject(error):resolve()));}
}
