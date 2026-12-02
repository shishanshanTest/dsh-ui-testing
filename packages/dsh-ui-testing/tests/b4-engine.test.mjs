import assert from 'node:assert/strict';
import test from 'node:test';
import { explore } from '../src/explorer/engine.js';

test('exact approved discovery paths bound which links reach the observer', async () => {
  const calls = [];
  const manager = { async acquire() { return { async observe(url) {
    calls.push(url);
    return observation(url, 'Heading', url === start ? ['/approved.html', '/admin', '/approved.html?side-effect=1'] : []);
  }, async release() { calls.push('released'); } }; } };
  const evidence = { async writeObservation() { return []; } };
  const graph = await explore({ manager, evidence, startUrl: start, maxPages: 6,
    discovery: { allowedPaths: ['/', '/approved.html'], maxActions: 0 } });
  assert.deepEqual(calls, [start, start + 'approved.html', 'released']);
  assert.equal(graph.edges.find(edge => edge.to.endsWith('/admin')).reason, 'unapproved-path');
  assert.equal(graph.status, 'partial');
});
const start='http://127.0.0.1:43123/';
const observation=(url,dom,links=[])=>({url,dom,title:'Fixture',accessibility:'',controls:[],links});
function setup(){
 const calls=[];
 const manager={async acquire(){return {async observe(url,{actionLimit}){
  calls.push([url,actionLimit]);
  if(url.endsWith('/')) {
   const before=observation(url,'heading: Home',['/catalog']);
   return {...observation(url,'heading: Home\nNavigation: open',['/catalog','/help','https://example.test/']),before,
     actions:[{kind:'expand-menu',label:'Menu'}]};
  }
  return observation(url,'heading: Detail');
 }, async release(){calls.push('released');}}}};
 const evidence={async writeObservation(){return[];}};
 return {manager,evidence,calls};
}
test('bounded discovery follows state-revealed local links from one entry',async()=>{
 const x=setup();const graph=await explore({...x,startUrl:start,discovery:{maxStates:6,maxActions:2,maxMs:5000},maxPages:3});
 assert.deepEqual(x.calls,[[start,1],[start+'catalog',1],[start+'help',1],'released']);
 assert.equal(graph.actions.length,1);assert.notEqual(graph.actions[0].before,graph.actions[0].after);
 assert.equal(graph.edges.find(e=>e.to==='https://example.test/')?.reason,'out-of-scope');
 assert.equal(graph.status,'partial');
});
test('state and action budget are passed before observation; undispatched links remain visible',async()=>{
 const calls=[];const manager={async acquire(){return {async observe(url,opts){calls.push(opts.actionLimit);return observation(url,'a',['/two']);},async release(){calls.push('released');}}}};
 const graph=await explore({manager,evidence:{async writeObservation(){return[];}},startUrl:start,discovery:{maxStates:1,maxActions:4,maxMs:5000},maxPages:3});
 assert.deepEqual(calls,[0,'released']);assert.equal(graph.status,'partial');assert.equal(graph.edges[0].reason,'state-limit');
});
