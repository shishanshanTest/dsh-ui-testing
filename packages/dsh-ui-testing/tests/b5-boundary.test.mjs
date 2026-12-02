import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkflowRequest, parseWorkflowResult, parseOverview, workflowDescriptor } from '../src/shared/remote.js';
import { browserActor, agentActor } from '../src/host/actors.js';

test('workflow wire refuses identity overrides and malformed operations',()=>{
 assert.deepEqual(parseWorkflowRequest({op:'status',runId:'x'}),{op:'status',runId:'x'});
 for(const input of [{op:'status',runId:'x',owner:'forged'},{op:'readFile',path:'/tmp/a'}, {op:'startRun',runId:'x',projectId:'y'}]) assert.throws(()=>parseWorkflowRequest(input),TypeError);
 assert.equal(workflowDescriptor.namespace,'uiTestingWorkflow');
 assert.deepEqual(parseOverview({ok:true,value:{schemaVersion:1,blocked:true}}),{ok:true,value:{schemaVersion:1,blocked:true}});
 assert.equal(parseOverview({ok:true,value:{schemaVersion:1,blocked:true,workflowVersion:1}}).value.workflowVersion,1);
 assert.throws(()=>parseWorkflowResult({ok:false,code:'../../private'}),TypeError);
});

test('browser claims require exact authenticated Peer identity; Agent requires same live registry object',()=>{
 const peer={principal:{kind:'owner'},signal:new AbortController().signal};
 assert.equal(browserActor({...peer},peer),undefined);
 assert.equal(browserActor(peer,peer).key,'local-workbench');
 const agent={id:'session'};
 assert.equal(agentActor(agent,{get:()=>({...agent})},['session']),undefined);
 assert.equal(agentActor(agent,{get:()=>agent},[]),undefined);
 assert.equal(agentActor(agent,{get:()=>agent},['session']).key,'agent:session');
 assert.ok(!agentActor(agent,{get:()=>agent},['session']).permissions.includes('evidence'));
});
