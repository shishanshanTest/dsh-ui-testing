import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureSandbox } from './b3-fixture-contract.js';
import { createDurableBrowserManager } from './durable-manager.js';
import { createOwnedRunnerLauncher } from './owned-runner.js';
import { decodeFixtureObservation } from './fixture-wire.js';
import { loadPrivatePlaywright } from './runtime-dependencies.js';

export async function openLocalFixtureRuntime({ root, site, supervisor, store, cache, executable, node, output, mode, port=41797, onClosing, currentRun, playwright=loadPrivatePlaywright().identity }) {
  let runtime, child, leaseId;
  const getRun=currentRun??(()=>({site,output,mode,onClosing}));
  const launcher=createOwnedRunnerLauncher({expectedRunnerExecutable:node,expectedBrowserExecutable:executable,handshakeTimeoutMs:30_000,closeTimeoutMs:55_000,
    spawnRunner({leaseId:id}) {
      assert.equal(store.current().id,id); assert.equal(store.current().state,'acquiring');
      const {site,mode,output}=getRun();
      leaseId=id;runtime=join(root,`runtime-${id}`);
      child=spawn('/usr/bin/sandbox-exec',['-p',fixtureSandbox(port,site?.port),node,'--no-global-search-paths','--input-type=module','-e',
        "import {mkdirSync} from 'node:fs'; import {pathToFileURL} from 'node:url'; const f=process.argv[1];mkdirSync(process.argv[4],{mode:0o700}); await import(pathToFileURL(f).href);",'--',
        fileURLToPath(new URL('../../scripts/b3-owned-runner.mjs',import.meta.url)),id,mode,runtime,output,executable,String(port),JSON.stringify(playwright),...(site?[site.origin,site.token]:[])],{
          detached:true,serialization:'json',stdio:['ignore','pipe','pipe','ipc'],env:{HOME:runtime,TMPDIR:runtime,LANG:'C',PLAYWRIGHT_BROWSERS_PATH:cache,PATH:'/usr/bin:/bin'},
        });
      const stream=createWriteStream(join(output,'runner.log'),{flags:'wx',mode:0o600});
      child.stderr.pipe(stream,{end:false});child.stdout.pipe(stream,{end:false});child.once('close',()=>stream.end());
      return child;
    },
  });
  const manager=await createDurableBrowserManager({store,supervisor,closeTimeoutMs:65_000,launcher:{
    async open(config){
      const run=getRun();
      const session=await launcher.open(config);
      return {...session,async observe(url,options){return decodeFixtureObservation(await session.observe(url,options));},async close(options){
        await run.onClosing?.(store.current());
        return session.close(options);
      },async verifyOwnedArtifactsGone(){return await session.verifyOwnedArtifactsGone() && await absent(runtime);}};
    },
  }});
  return {manager, getInfo:()=>({runtime,child,leaseId})};
}

async function absent(path){try{await lstat(path);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}}

