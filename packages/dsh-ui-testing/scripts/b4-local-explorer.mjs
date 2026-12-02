// B4 local product slice. No arbitrary URL input or Model/DSH tool invocation.
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { lstat,mkdir,readFile,realpath,writeFile } from 'node:fs/promises';
import { basename,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { openLocalFixtureRuntime, verifyLocalBrowserCache } from './b3-real-fixture.mjs';
import { openLeaseStore } from '../src/browser/lease-store.js';
import { createProcessSupervisor } from '../src/browser/process-supervisor.js';
import { explore } from '../src/explorer/engine.js';
import { createEvidenceStore } from '../src/explorer/evidence.js';
import { designFromExploration } from '../src/explorer/b4-design.js';

const [mode,...args]=process.argv.slice(2);
assert.ok(['explorer-only','discovery','requirement','hybrid'].includes(mode),'Select explorer-only, discovery, requirement or hybrid');
assert.ok(!args.length||args.length===1&&['--budget-demo','--cancel-demo'].includes(args[0]),'Unknown demo option');
const directory=await realpath(fileURLToPath(new URL('../tests/fixtures/b4-site/',import.meta.url)));
const token=randomBytes(16).toString('hex');
const access=[];
const server=createServer(async(req,res)=>{
  const raw=req.url;
  if(req.headers['x-ui-testing-fixture']!==token||req.method!=='GET'||!/^\/(?:[a-z0-9-]+\.html)?$/.test(raw??'')) {
    res.writeHead(403).end();return;
  }
  access.push({method:req.method,path:raw});
  try {
    // Directory-backed server only. The Explorer doesn't receive the file or route inventory.
    const path=join(directory,raw==='/'?'index.html':basename(raw));
    if(await realpath(path)!==path || !(await lstat(path)).isFile())throw new Error('Not a fixture file');
    const body=await readFile(path); if(body.length>131072)throw new Error('Too large');
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':body.length}).end(body);
  } catch {res.writeHead(404).end();}
});
const verified=await verifyLocalBrowserCache();
const root=join(verified.workspace,'artifacts',`b4-${mode}-${randomUUID().slice(0,8)}`);
await mkdir(root,{mode:0o700});
console.log('B4 artifact root:',root);
const ledgerRoot=join(verified.workspace,'artifacts','b4-local-lease');
await mkdir(ledgerRoot,{mode:0o700}).catch(error=>{if(error.code!=='EEXIST')throw error;});
const store=openLeaseStore(ledgerRoot,{initialize:true});
const supervisor=createProcessSupervisor({timeoutMs:5_000});
const save=(name,data)=>writeFile(join(root,name),typeof data==='string'?data:JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
const userSignal=new AbortController();
const interrupt=()=>userSignal.abort(new Error('B4 user cancellation'));
process.once('SIGINT',interrupt);
const absent=async path=>{try{await lstat(path);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}};
try {
  const outstanding=store.current();
  if(outstanding)throw new Error(`STOP: retained lease ${outstanding.id} (${outstanding.state}); no browser start`);
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});
  const port=server.address().port;
  const site={origin:`http://127.0.0.1:${port}`,port,token};
  let closing;
  const {manager,getInfo}=await openLocalFixtureRuntime({...verified,root,output:root,supervisor,store,site,mode:args[0]==='--cancel-demo'?'b4-cancel':'b4',
    async onClosing(row){closing={...row,revision:row.revision};await save('lease-closing.json',closing);}});
  const evidence=await createEvidenceStore(root);
  const budget=args[0]==='--budget-demo'?{maxPages:1,discovery:{maxStates:1,maxActions:0,maxMs:45_000}}:{maxPages:6,discovery:{maxStates:12,maxActions:4,maxMs:45_000}};
  const result=explore({manager,startUrl:site.origin+'/',evidence,signal:userSignal.signal,...budget}).then(graph=>({graph}),error=>({error}));
  if(args[0]==='--cancel-demo') {
    const end=Date.now()+35_000;
    while(await absent(join(root,'fixture-opened.json')) && Date.now()<end && !await Promise.race([result.then(()=>true),sleep(75,false)])) {}
    if(!await absent(join(root,'fixture-opened.json')))interrupt();
  }
  const {graph,error}=await result;
  const {runtime,child,leaseId}=getInfo();
  const held=store.current();
  await save('outcome.json',{mode,leaseId,error:error&&{message:error.message,code:error.code},retainedLease:held&&{...held,revision:held.revision}});
  await save('fixture-requests.json',access);
  if(held)throw new Error(`STOP: retained lease ${held.id} (${held.state}); do not run another browser`);
  assert.ok(closing&&runtime&&child);
  const checks=[];
  for(const item of closing.processes){
    const state=await supervisor.verify(item.identity);
    const group=item.identity.pgid===item.identity.pid?await supervisor.verifyGroup(item.identity):null;
    checks.push({identity:item.identity,role:item.role,state,group});
  }
  const runtimeGone=await absent(runtime);
  await save('cleanup.json',{leaseId,revision:closing.revision,runtimeGone,runnerExit:child.exitCode,checks,leaseReleased:!held});
  assert.ok(checks.length>=2 && checks.every(c=>c.state==='gone'&&(c.group===null||c.group==='empty')) && runtimeGone && child.exitCode===0);
  if(error) {
    if(args[0]==='--cancel-demo'&&error.message==='B4 user cancellation'){console.log('Expected cancellation and cleanup confirmed');returnCleanup();}
    else throw error;
  } else {
    await evidence.verifyPngEvidence();
    const inputName=mode==='requirement'?'requirements.md':mode==='hybrid'?'partial.md':null;
    const requirementsText=inputName?await readFile(join(directory,inputName),'utf8'):'';
    if(inputName)await save('requirements-input.md',requirementsText);
    const design=mode==='explorer-only'?null:designFromExploration({mode,graph,requirementsText});
    await save('system-graph.json',{...graph,entry:site.origin+'/',evidenceDirectory:evidence.runId});
    if(design)await save('test-design.json',design);
    const distinct=new Set(graph.pages.map(x=>new URL(x.url).pathname));
    const report=['# B4 local fixture',`Mode: ${mode}`,`Status: ${graph.status}`,`Pages: ${[...distinct].join(', ')}`,`State observations: ${graph.pages.length}; Actions observed: ${graph.actions.length}`,`Unexplored: ${graph.unexplored.map(x=>x.reason).join(', ')||'none in observed scope'}`,`Evidence: ${evidence.runId}/result.json — verified PNG readback.`,
      ...(design?[`Design: deterministic rules/templates, no model calls.`, `Coverage: ${design.coverage.status==='not-applicable'?'N/A':`${design.coverage.mapped}/${design.coverage.total} mapped, ${design.coverage.verified} observed checks`}`, ...design.mappings.map(x=>`- ${x.requirementId}: ${x.status} (${x.reason})`),`Findings: ${design.findings.length}; Pending: ${design.pendingConfirmations.length}; Cases: ${design.testCases.length} (candidate only).`]:['Explorer-only: no test design generated.'])];
    await save('report.md',report.join('\n\n')+'\n');
    console.log(mode,graph.status,[...distinct],graph.pages.length,graph.actions.length,design?.coverage??'no design');
    if(!args.length){assert.deepEqual([...distinct].sort(),['/','/catalog.html','/help.html']);assert.ok(graph.edges.some(x=>x.to.endsWith('/help.html')&&x.phase==='after'));assert.equal(graph.actions.length,2);}
    if(args[0]==='--budget-demo'){assert.equal(distinct.size,1);assert.equal(graph.status,'partial');assert.ok(graph.unexplored.length);assert.equal(graph.actions.length,0);}
  }
} finally {
  process.removeListener('SIGINT',interrupt);
  store.close();
  if(server.listening)await new Promise((ok,no)=>server.close(e=>e?no(e):ok()));
}
function returnCleanup(){ /* no design or screenshots expected on the cancellation path */ }
