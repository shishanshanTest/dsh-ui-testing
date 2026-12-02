import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { lstat, mkdir, readFile, realpath } from 'node:fs/promises';
import { loadPrivatePlaywright,verifyBrowserCache } from '../browser/runtime-dependencies.js';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openLocalFixtureRuntime } from '../browser/local-runtime.js';
import { openLeaseStore } from '../browser/lease-store.js';
import { createProcessSupervisor } from '../browser/process-supervisor.js';
import { createEvidenceStore } from '../explorer/evidence.js';
import { explore } from '../explorer/engine.js';
import { designWithAI } from '../ai/design.js';
import { compileAutomationCase, executeAutomation } from '../automation/index.js';
import { libraryAutomationCase } from './fixture-automation.js';

export async function openFixtureSite(snapshot) {
  const directory=snapshot ? undefined : await realpath(fileURLToPath(new URL('../../fixtures/library/',import.meta.url)));
  const token=randomBytes(16).toString('hex');
  const server=createServer(async(req,res)=>{
    if(req.headers['x-ui-testing-fixture']!==token||req.method!=='GET'||!/^\/(?:[a-z0-9-]+(?:\.html)?)?$/.test(req.url??'')) {res.writeHead(403).end();return;}
    try{
      let body;
      if (snapshot) {
        body = snapshot.pages.get(req.url);
      } else {
        const path=join(directory,req.url==='/'?'index.html':basename(req.url));
        const st=await lstat(path);
        if(!st.isFile()||await realpath(path)!==path||st.size>131072)throw new Error('Invalid fixture');
        body=await readFile(path);
      }
      if(!Buffer.isBuffer(body)||body.length>131072)throw new Error('Invalid fixture response');
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':body.length}).end(body);
    }catch{res.writeHead(404).end();}
  });
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});
  const port=server.address().port;
  return {port,origin:`http://127.0.0.1:${port}`,token,close:()=>new Promise((ok,no)=>server.close(e=>e?no(e):ok()))};
}
export async function verifyHostBrowserRuntime() {
  const {identity}=loadPrivatePlaywright();
  return { ...(await verifyBrowserCache()), playwright:identity };
}
const candidateSummary = design => `Candidate cases: ${design?.testCases.length ?? 0} local templates; ${design?.ai?.testCases.length ?? 0} AI suggestions (${design?.ai?.status ?? 'not requested'}). None are approved.`;

function tagVisualCaptures(graph, url, pinned) {
  const targetId = createHash('sha256').update(url).digest('hex').slice(0, 16);
  const seen = new Map();
  for (const page of graph.pages) {
    const path = new URL(page.url).pathname;
    const ordinal = (seen.get(path) ?? 0) + 1;
    seen.set(path, ordinal);
    const stateId = `${targetId}:${path}:${page.phase ?? (ordinal === 1 ? 'entry' : 'action')}`;
    if (stateId.length <= 128) page.visualIdentity = { stateId, viewport:{width:1024,height:768,dpr:1},
      fixtureVersion:`static-v1:${targetId}`, browserVersion:`chromium-headless-shell-${pinned.revisions.chromium}` };
  }
}

export function createFixtureExecutor({dataRoot,nodeExecutable,complete,targets}) {
  let active=false,store,manager,currentRun;
  const execute=async ({runId,mode,url,requirementsText,caseId,signal})=>{
    const targetless = mode === 'requirement' && url === '';
    const fixture = url === 'fixture://library/';
    if((!targetless && !fixture && !targets?.has(url))||!/^[\w-]{1,80}$/.test(runId))throw new Error('Target not approved');
    if(active)throw new Error('Concurrent workflow executor call');
    active=true;
    let site;
    try {
      signal?.throwIfAborted();
      if (targetless) {
        const design = await designWithAI({ mode, requirementsText, signal, complete });
        const graph = { status: 'unobserved', pages: [], states: [], actions: [], edges: [], unexplored: [] };
        return { graph, design, report: `# UI Testing — requirements only\n\nNo target supplied. No browser ran; all validation remains unverified.\n\n${candidateSummary(design)}` };
      }
      const pinned=await verifyHostBrowserRuntime();
      if(!manager){
        if(typeof nodeExecutable!=='string'||!nodeExecutable.startsWith('/')||await realpath(nodeExecutable)!==nodeExecutable||basename(nodeExecutable)!=='node')throw new Error('Explicit canonical Node binary required');
        signal?.throwIfAborted();
        const ledger=join(dataRoot,'browser'); await mkdir(ledger,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e;});
        store??=openLeaseStore(ledger,{initialize:true});
        ({manager}=await openLocalFixtureRuntime({...pinned,node:nodeExecutable,root:ledger,store,currentRun:()=>currentRun,
          supervisor:createProcessSupervisor({timeoutMs:5000})}));
      }
      if(store.current())throw Object.assign(new Error('Prior lease remains reserved'),{code:'CLEANUP_UNCONFIRMED'});
      const snapshot = fixture ? undefined : await targets.snapshot(url, {signal});
      signal?.throwIfAborted();
      site=await openFixtureSite(snapshot);
      const evidence=await createEvidenceStore(dataRoot);
      currentRun={site,output:evidence.runDirectory,mode:'b4'};
      let graph;
      try {
        if (mode === 'automation') {
          const template = fixture && libraryAutomationCase(caseId);
          if (!template) throw new Error('Automation case unavailable');
          const program = compileAutomationCase({ ...template, status: 'approved',
            expectedBasis: {type:'human-review',reference:`${caseId}@${template.version}`} }, {allowedUrls:[site.origin+'/']});
          const {pages, edges, ...automation} = await executeAutomation({manager,evidence,program,signal});
          graph = {status:automation.status,pages,edges,actions:[],automation};
        } else {
          graph=await explore({manager,startUrl:site.origin+(snapshot?.pathname??'/'),evidence,signal,maxPages:6,
            discovery:{maxStates:12,maxActions:snapshot?0:4,maxMs:45000,...(snapshot?{allowedPaths:[...snapshot.pages.keys()]}:{})}});
        }
      } catch(error){if(store.current())throw Object.assign(new Error('Browser lease retained',{cause:error}),{code:'CLEANUP_UNCONFIRMED'});throw error;}
      if(store.current())throw Object.assign(new Error('Browser lease retained'),{code:'CLEANUP_UNCONFIRMED'});
      signal?.throwIfAborted();
      tagVisualCaptures(graph,url,pinned);
      if (graph.automation) {
        if (graph.automation.evidenceCommitted) await evidence.verifyPngEvidence();
        const {status,category,reason}=graph.automation;
        return {graph,design:null, evidenceDir: graph.automation.evidenceCommitted ? evidence.runDirectory : undefined,
          report:`# UI Testing — reviewed fixture automation\n\n${caseId}: ${status}${category?` (${category}: ${reason})`:''}`};
      }
      await evidence.verifyPngEvidence();
      signal?.throwIfAborted();
      // The real browser has released its owned lease before any provider request.
      const design=await designWithAI({mode,graph,requirementsText,signal,complete});
      const coverage=design?.coverage;
      const targetLabel=fixture?'local library fixture':url.startsWith('html://')?'approved static HTML':'approved static loopback HTTP';
      const report=[`# UI Testing — ${targetLabel}`,`Target: ${url}`,`Mode: ${mode}; exploration: ${graph.status}`,`Pages: ${new Set(graph.pages.map(p=>p.url)).size}; states: ${graph.states.length}; actions: ${graph.actions.length}`,`Requirement coverage: ${coverage?.status==='applicable'?`${coverage.mapped}/${coverage.total} mapped; ${coverage.verified} verified`:'N/A'}`,
        ...graph.unexplored.map(u=>`- Unexplored: ${u.reason}`),...(design?.mappings??[]).map(m=>`- ${m.requirementId}: ${m.status}`),
        candidateSummary(design)].join('\n\n');
      return {graph,design,evidenceDir:evidence.runDirectory,report};
    } finally {try{await site?.close();}finally{active=false;currentRun=undefined;}}
  };
  execute.close=()=>{if(!active)store?.close();};
  return execute;
}
