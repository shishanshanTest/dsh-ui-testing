import { fork } from 'node:child_process';
import { once } from 'node:events';
import { openLeaseStore } from '../../src/browser/lease-store.js';
import { createOwnedRunnerLauncher } from '../../src/browser/owned-runner.js';

const [root, drainMarker] = process.argv.slice(2);
const store = openLeaseStore(root,{initialize:true});
store.reserve({id:'host-loss',owner:{pid:process.pid}});
let child;
const launcher = createOwnedRunnerLauncher({
  spawnRunner:()=>child = fork(new URL('lease-runner.mjs',import.meta.url),['host-loss',drainMarker],{
    detached:true,stdio:['ignore','ignore','ignore','ipc'],env:{LANG:'C'},execArgv:[],
  }),
  expectedRunnerExecutable:process.execPath,
  expectedBrowserExecutable:'/fixture/chromium',
});
const session = await launcher.open({leaseId:'host-loss',supervise:async()=>{}});
const started = once(child,'message');
void session.observe('fixture').catch(()=>{});
await started;
process.exit(9); // Intentionally bypass cleanup with an observation in flight.
