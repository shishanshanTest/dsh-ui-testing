// Explicit one-shot local B3 acceptance, not a package entry point or a general browser launcher.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { loadPrivatePlaywright,verifyBrowserCache } from '../src/browser/runtime-dependencies.js';
import { openLeaseStore } from '../src/browser/lease-store.js';
import { createProcessSupervisor } from '../src/browser/process-supervisor.js';
import { createEvidenceStore } from '../src/explorer/evidence.js';
import { explore } from '../src/explorer/engine.js';

export { openLocalFixtureRuntime } from '../src/browser/local-runtime.js';
import { openLocalFixtureRuntime } from '../src/browser/local-runtime.js';
async function absent(path){try{await lstat(path);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}}

export async function verifyLocalBrowserCache() {
 const workspace=await realpath(fileURLToPath(new URL('../../../',import.meta.url)));
 const node=await realpath(process.execPath);
 const {identity:playwright}=loadPrivatePlaywright();
 return {workspace,node,playwright,...await verifyBrowserCache()};
}

async function main(){
assert.deepEqual(process.argv.slice(2),['--run-approved-local-fixture']);
const {workspace,cache,executable,node}=await verifyLocalBrowserCache();
const supervisor=createProcessSupervisor({timeoutMs:5_000});
const port=41797;
const url='http://127.0.0.1:41796/ui-testing-fixture';
const control=net.createServer();
await new Promise((ok,no)=>{control.once('error',no);control.listen(port,'127.0.0.1',ok);});
await new Promise((ok,no)=>control.close(err=>err?no(err):ok()));
const root=join(workspace,'artifacts',`b3-${new Date().toISOString().replaceAll(':','-')}-${randomUUID().slice(0,6)}`);
await mkdir(root,{mode:0o700});
const store=openLeaseStore(root,{initialize:true});
const log=(path,data)=>writeFile(path,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
const absent=async path=>{ try {await lstat(path);return false;} catch(e){if(e.code==='ENOENT')return true;throw e;} };
console.log(`B3 run directory: ${root}`);
try {
  for(const mode of ['normal','cancel','failure']) {
    assert.equal(store.current(),null,'Prior lease must be released before starting a browser');
    const output=join(root,mode);await mkdir(output,{mode:0o700});
    const evidence=await createEvidenceStore(output);
    let tracked;
    const {manager:observedManager,getInfo}=await openLocalFixtureRuntime({root,supervisor,store,cache,executable,node,output,mode,port,
      async onClosing(row){tracked=row;await log(join(output,'lease-closing.json'),{...row,revision:row.revision});}});
    const abort=new AbortController();
    const exploration=explore({manager:observedManager,startUrl:url,allowedUrls:[url],maxPages:1,evidence,signal:mode==='cancel'?abort.signal:undefined});
    // Install the rejection observer before waiting for a fixture marker.
    const settled=exploration.then(result=>({result}),error=>({error}));
    if(mode==='cancel') {
      const deadline=Date.now()+35_000;
      let marker=false;
      while(Date.now()<deadline) {
        if(!await absent(join(output,'fixture-opened.json'))) {marker=true;break;}
        if(await Promise.race([settled.then(()=>true),sleep(75,false)])) break;
      }
      abort.abort(new Error(marker?'Approved B3 user cancellation':'Fixture did not reach cancellation point'));
    }
    const outcome=await settled;
    const {runtime,child,leaseId:attempted}=getInfo();
    const row=store.current();
    await log(join(output,'outcome.json'),{mode,leaseId:attempted,error:outcome.error?errorReport(outcome.error):null,retainedLease:row?{...row,revision:row.revision}:null});
    assert.equal(row,null,`STOP: persistent lease retained (${row?.state}); no more browser runs`);
    assert.ok(tracked && tracked.id===attempted && tracked.state==='closing');
    const checks=[];
    for(const item of tracked.processes){
      const status=await supervisor.verify(item.identity);
      const group=item.identity.pgid===item.identity.pid?await supervisor.verifyGroup(item.identity):null;
      checks.push({ ...item,status,group });
    }
    const runtimeRemoved=await absent(runtime);
    await log(join(output,'host-cleanup.json'),{leaseId:attempted,checkedRevision:tracked.revision,checks,runtimeRemoved,runnerExit:child.exitCode,leaseReleased:!row});
    assert.ok(checks.length>=2 && checks.every(x=>x.status==='gone' && (x.group===null||x.group==='empty')) && runtimeRemoved && child.exitCode===0);
    if(mode==='normal') {
      if(outcome.error) throw outcome.error;
      assert.equal(outcome.result.pages.length,2);
      await evidence.verifyPngEvidence();
      const [before,after]=outcome.result.pages;
      assert.notEqual(before.stateHash,after.stateHash);
      assert.notEqual(before.artifacts.at(-1).sha256,after.artifacts.at(-1).sha256);
      const version=JSON.parse(await readFile(join(output,'runtime-start.json'),'utf8')).browserVersion;
      assert.equal(version,'147.0.7727.15');
      const click=JSON.parse(await readFile(join(output,'interaction.json'),'utf8'));
      assert.deepEqual(click,{beforeOpen:false,afterOpen:true});
      const ax=JSON.parse(await readFile(join(evidence.runDirectory,'page-0001-accessibility.json'),'utf8'));
      assert.match(ax,/Sample input/);assert.match(ax,/Read-only button/);assert.match(ax,/Demo form/);
      await log(join(output,'evidence-verified.json'),{dir:evidence.runDirectory,pages:outcome.result.pages,crc:true,decode:true,sha256:true});
    } else {
      assert.ok(outcome.error);
      assert.equal(await absent(join(output,'fixture-opened.json')),false);
      assert.equal(await absent(join(output,'interaction.json')),true);
      if(mode==='cancel')assert.equal(outcome.error.message,'Approved B3 user cancellation');
      else assert.equal(outcome.error.message,'Owned runner rejected an operation');
    }
    console.log(`${mode}: passed the expected outcome and verified cleanup`);
  }
} finally {store.close();}
}

if(process.argv[1] && await realpath(process.argv[1])===fileURLToPath(import.meta.url)) await main();

function errorReport(e){return {name:e.name, message:e.message,code:e.code,stack:e.stack,...(e.cause?{cause:errorReport(e.cause)}:{}),...(e.errors?{errors:e.errors.map(errorReport)}:{})};}
