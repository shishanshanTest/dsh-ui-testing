// Exact V1.1 pure design path over the saved synthetic Chromium evidence.
// Supplies pre-built public-safe prompts or validates JSON from an ordinary DSH Agent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const [artifactDir,extractedPackage,outputDir]=process.argv.slice(2).map(x=>resolve(x));
const fromPackage=path=>import(pathToFileURL(join(extractedPackage,path)));
const {designWithAI}=await fromPackage('src/ai/design.js');
const db=new DatabaseSync(join(artifactDir,'workflow.sqlite'),{readOnly:true});
let saved;
try{saved=db.prepare("SELECT results.graph, results.evidence_location FROM results JOIN runs ON run_id=runs.id WHERE mode='explorer-only' AND status='completed'").get();}finally{db.close();}
assert.ok(saved);
const graph=JSON.parse(saved.graph);
const evidenceRoot=join(artifactDir,JSON.parse(saved.evidence_location).key);
const sha=value=>createHash('sha256').update(value).digest('hex');
const checked=new Map();
for(const page of graph.pages){
  for(const ref of page.artifacts){
    assert.match(ref.filename,/^page-[0-9]{4}-(?:dom\.txt|accessibility\.json|controls\.json|screenshot\.png)$/);
    const data=fs.readFileSync(join(evidenceRoot,ref.filename));
    assert.equal(data.length,ref.sizeBytes);
    assert.equal(sha(data),ref.sha256);
    checked.set(ref.filename,{url:page.url,stateHash:page.stateHash});
  }
}
const requirementsText=fs.readFileSync(fileURLToPath(new URL('../tests/fixtures/b4-site/requirements.md',import.meta.url)),'utf8');
for(const mode of ['requirement','discovery','hybrid']){
  const response=join(outputDir,`${mode}-response.json`);
  const generated=fs.existsSync(response);
  const result=await designWithAI({mode,graph:mode==='requirement'?undefined:graph,requirementsText,complete({system,prompt}){
    assert.doesNotMatch(prompt,/https?:\/\/|\/private\/tmp\/|127\.0\.0\.1|\.png/);
    if(generated)return fs.readFileSync(response,'utf8');
    fs.writeFileSync(join(outputDir,`${mode}-prompt.json`),JSON.stringify({system,user:JSON.parse(prompt)},null,2)+'\n',{mode:0o600,flag:'wx'});
    return '';
  }});
  if(!generated) continue;
  assert.equal(result.ai.status,'generated');
  const expected=mode==='hybrid'?{conform:3,difference:1,unverified:1}:mode==='requirement'?{conform:0,difference:0,unverified:5}:null;
  if(expected)for(const [key,value] of Object.entries(expected))assert.equal(result.coverage[key],value);
  else assert.equal(result.coverage.status,'not-applicable');
  assert.ok(result.testPoints.length && result.ai.testCases.length && result.ai.analyst.notes.length && result.ai.reviewer.questions.length);
  const all=[...result.ai.analyst.notes,...result.ai.testCases,...result.ai.reviewer.questions];
  for(const item of all){
    assert.equal(item.confirmation,'pending');
    assert.ok(item.sourceRefs.length);
    for(const ref of item.evidenceRefs){
      assert.deepEqual(checked.get(ref.filename),{url:ref.url,stateHash:ref.stateHash});
    }
  }
  for(const item of result.ai.testCases){ assert.equal(item.status,'candidate');assert.equal(item.expectedBasis.type,'pending-confirmation'); }
  const sourceCounts={requirement:0,observation:0,evidence:0};
  for(const item of all){for(const ref of item.sourceRefs)if(Object.hasOwn(sourceCounts,ref.kind))sourceCounts[ref.kind]++;sourceCounts.evidence+=item.evidenceRefs.length;}
  assert.equal(Boolean(sourceCounts.requirement),mode!=='discovery');
  assert.equal(Boolean(sourceCounts.observation),mode!=='requirement');
  assert.equal(Boolean(sourceCounts.evidence),mode!=='requirement');
  console.log(JSON.stringify({mode,status:'validated',observation:result.observationStatus,coverage:result.coverage,
    testPoints:result.testPoints.length,aiCases:result.ai.testCases.length,analystNotes:result.ai.analyst.notes.length,
    reviewerQuestions:result.ai.reviewer.questions.length,sourceCounts,allPending:true}));
}
