// Read-only acceptance receipts from the private, already-existing UI Testing ledger.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
const [root, projectName]=process.argv.slice(2);
assert.ok(path.isAbsolute(root)&&fs.realpathSync(root)===root);
assert.equal(fs.statSync(root).mode&0o777,0o700);
const dbFile=path.join(root,'workflow.sqlite');
const db=new DatabaseSync(dbFile,{readOnly:true});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
try {
  const projects=db.prepare('SELECT id FROM projects WHERE name=?').all(projectName);
  assert.equal(projects.length,1,'expected exactly one synthetic project');
  const rows=db.prepare(`SELECT runs.mode,runs.status,runs.url,results.graph,results.design,results.report,results.evidence_location
      FROM runs LEFT JOIN results ON runs.id=results.run_id WHERE project_id=? ORDER BY runs.rowid`).all(projects[0].id);
  let allModes=false;
  const verified=rows.map(row=>{
    const safe={mode:row.mode,status:row.status};
    if(row.status!=='completed')return safe;
    assert.ok(typeof row.report==='string'&&row.report.length>0);
    const graph=JSON.parse(row.graph), design=JSON.parse(row.design), location=JSON.parse(row.evidence_location);
    const captureByFilename=new Map();
    if(location){
      const evidence=path.resolve(root,location.key);assert.ok(evidence.startsWith(root+path.sep)&&fs.realpathSync(evidence)===evidence);
      const stat=fs.statSync(evidence,{bigint:true});assert.equal(String(stat.ino),location.inode);assert.equal(String(stat.dev),location.device);
      for(const page of graph.pages) for(const ref of page.artifacts){
        assert.match(ref.filename,/^page-[0-9]{4}-(?:dom\.txt|accessibility\.json|controls\.json|screenshot\.png)$/);
        const file=path.join(evidence,ref.filename);assert.equal(fs.realpathSync(file),file);
        const data=fs.readFileSync(file);assert.equal(data.length,ref.sizeBytes);assert.equal(sha(data),ref.sha256);
        captureByFilename.set(ref.filename,page);
      }
    }
    Object.assign(safe,{pageCount:graph.pages.length,captureFiles:captureByFilename.size,reportSha256:sha(row.report)});
    if(!row.url&&row.mode==='requirement'){
      assert.equal(graph.status,'unobserved');assert.equal(graph.pages.length,0);assert.equal(location,null);
      assert.equal(design.coverage.verified,0);
    }
    if(!design?.ai)return safe;
    safe.aiStatus=design.ai.status;
    if(design.ai.status!=='generated')return safe;
    const receipt=design.ai.receipt;
    assert.equal(receipt?.provider,'magpie-anthropic');assert.equal(receipt.model,'ai-lingxi/gpt-6.2-sol');assert.equal(receipt.finish,'stop');
    const output=[...design.ai.testCases,...design.ai.analyst.notes,...design.ai.reviewer.questions];
    assert.ok(design.ai.testCases.length&&design.ai.analyst.notes.length&&design.ai.reviewer.questions.length);
    for(const item of output){assert.equal(item.confirmation,'pending');assert.ok(item.sourceRefs.length);
      for(const ref of item.evidenceRefs){const page=captureByFilename.get(ref.filename);assert.ok(page);assert.equal(page.stateHash,ref.stateHash);assert.equal(page.url,ref.url);}
    }
    for(const item of design.ai.testCases)assert.equal(item.expectedBasis.type,'pending-confirmation');
    const sources=new Set(output.flatMap(x=>x.sourceRefs.map(r=>r.kind)));
    assert.ok(row.mode==='discovery'?sources.has('observation')&&!sources.has('requirement'):
      row.mode==='requirement'?sources.has('requirement')&&!sources.has('observation'):sources.has('requirement')&&sources.has('observation'));
    safe.model={provider:receipt.provider,model:receipt.model,finish:receipt.finish,usage:Object.fromEntries(Object.entries(receipt.usage??{}).filter(([k,v])=>['inputTokens','outputTokens','totalTokens','cacheReadTokens','cacheWriteTokens'].includes(k)&&Number.isSafeInteger(v)&&v>=0))};
    safe.coverage=design.coverage;safe.candidates=design.ai.testCases.length;safe.reviewQuestions=design.ai.reviewer.questions.length;safe.citationsVerified=true;
    return safe;
  });
  allModes=['requirement','discovery','hybrid'].every(mode=>verified.some(x=>x.mode===mode&&x.model));
  console.log(JSON.stringify({projectPresent:true,runs:verified,realPluginModelModesComplete:allModes},null,2));
  if(!allModes)process.exitCode=2;
} finally {db.close();}
