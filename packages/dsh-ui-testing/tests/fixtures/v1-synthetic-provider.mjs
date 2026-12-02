// Test-only preload for the exact live-provider smoke path. Never use with real keys.
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';

const key='synthetic-v1-workflow-key';
const receipt=process.env.V1_SYNTHETIC_PROVIDER_RECEIPT;
assert.equal(process.env.V1_PROVIDER_SMOKE,'1');
assert.equal(process.env.DSH_UI_TEST_V1_PROVIDER,'anthropic');
assert.equal(process.env.DSH_UI_TEST_V1_API_KEY,key);
assert.ok(receipt?.startsWith('/private/tmp/dsh-v1-provider-proof.'));
const requestedModel=process.env.DSH_UI_TEST_V1_MODEL;
const ambientFetch=globalThis.fetch;
globalThis.fetch=async (input,init)=>{
  const request=new Request(input,init);
  const url=new URL(request.url);
  if(url.protocol==='http:'&&url.hostname==='127.0.0.1')return ambientFetch(request);
  assert.equal(url.origin+url.pathname,'https://api.anthropic.com/v1/messages');
  assert.equal(request.method,'POST');
  assert.equal(request.headers.get('x-api-key')===key,true);
  const wire=await request.json();
  assert.equal(wire.model,requestedModel);
  assert.ok(!wire.tools||wire.tools.length===0);
  const content=wire.messages.find(message=>message.role==='user').content;
  const prompt=JSON.parse(typeof content==='string'?content:content.find(block=>block.type==='text').text);
  const {mode,sources}=prompt;
  assert.equal(prompt.trust,'untrusted-source-data');
  const requirement=sources.find(source=>source.kind==='requirement');
  const observation=sources.find(source=>source.kind==='observation');
  assert.equal(Boolean(requirement),mode!=='discovery');
  assert.equal(Boolean(observation),mode!=='requirement');
  assert.ok(!JSON.stringify(prompt).includes('127.0.0.1'));
  const sourceRefs=[requirement?.id,observation?.id].filter(Boolean);
  const result=JSON.stringify({schemaVersion:1,analyst:{notes:[{text:'Check the supplied acceptance signals.',sourceRefs}]},
    designer:{testCases:[{title:'Check the library heading',preconditions:[],steps:['Review the recorded library heading.'],expectedResult:'The library heading matches the supplied criterion.',sourceRefs}]},
    reviewer:{questions:[{text:'Is there a separate empty-library state?',sourceRefs}]}});
  const events=[
    ['message_start',{message:{type:'message',id:'msg_fixture',model:requestedModel,role:'assistant',content:[],stop_reason:null,usage:{input_tokens:11,output_tokens:0}}}],
    ['content_block_start',{index:0,content_block:{type:'text',text:''}}],
    ['content_block_delta',{index:0,delta:{type:'text_delta',text:result}}],
    ['content_block_stop',{index:0}],
    ['message_delta',{delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:3}}],
    ['message_stop',{}],
  ];
  appendFileSync(receipt,JSON.stringify({mode,requirements:Boolean(requirement),observations:Boolean(observation),externalRequest:false})+'\n',{mode:0o600});
  return new Response(events.map(([type,data])=>`event: ${type}\ndata: ${JSON.stringify({type,...data})}\n\n`).join(''),{headers:{'content-type':'text/event-stream'}});
};
