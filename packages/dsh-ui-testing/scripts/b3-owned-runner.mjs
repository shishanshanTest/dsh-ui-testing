import { lstat, readFile, readdir, rmdir, writeFile } from 'node:fs/promises';
import { loadPrivatePlaywright, verifyBrowserCache } from '../src/browser/runtime-dependencies.js';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { serveOwnedRunner } from '../src/browser/owned-runner.js';
import { createPlaywrightAdapter } from '../src/browser/playwright-adapter.js';
import { encodeFixtureObservation } from '../src/browser/fixture-wire.js';

const [leaseId, mode, runtime, output, executable, portText, expectedCore, siteOrigin, siteToken] = process.argv.slice(2);
const port = Number(portText);
if (!process.connected || process.env.TMPDIR !== runtime || !['normal','cancel','failure','b4','b4-cancel'].includes(mode)) throw new Error('Expected an owned B3 IPC runner');
const isSite=mode==='b4'||mode==='b4-cancel';
if(isSite && (!/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(siteOrigin)||!/^\w{32}$/.test(siteToken)))throw new Error('Expected owned loopback site');
const url = isSite?`${siteOrigin}/`:'http://127.0.0.1:41796/ui-testing-fixture';
const html = await readFile(new URL('../tests/fixtures/explorer/b3-owned.html', import.meta.url), 'utf8');
let chromium, identity;
try {
  ({chromium,identity}=loadPrivatePlaywright(JSON.parse(expectedCore)));
  await verifyBrowserCache({cache:process.env.PLAYWRIGHT_BROWSERS_PATH,executable});
} catch(error) {
  // No Chromium or lease release assertion is made on this prelaunch failure.
  process.stderr.write(`${error.code??'RUNNER_DEPENDENCY_CHECK_FAILED'}: ${error.message}\n`);
  process.disconnect();
  process.exitCode=1;
  throw error;
}
const exited = new AbortController();
let session, attempts=0, closing=false, exit;
const log = (name, data) => writeFile(join(output, name), JSON.stringify(data,null,2)+'\n', {flag:'wx',mode:0o600});
serveOwnedRunner({
  exited:exited.signal, closeTimeoutMs: 45_000,
  async open(payload,{signal}) {
    if (payload.leaseId !== leaseId || (await lstat(runtime)).mode % 512 !== 448) throw new Error('Runtime directory or lease mismatch');
    const dirs = await readdir(runtime);
    if (dirs.length) throw new Error('Runtime directory was not empty');
    session = await createPlaywrightAdapter({ chromium, fixturePages:new Map([[url,html]]), closeTimeoutMs:40_000,
      ownedFixture:{ executable,port, environment:{HOME:runtime,TMPDIR:runtime,LANG:'C'}, ...(isSite?{site:{origin:siteOrigin,token:siteToken}}:{}), expandSummary:mode==='normal',
        onExit(result) { exit=result; if(!closing) exited.abort(new Error('Owned browser exited unexpectedly')); },
        async afterNavigation(signal) {
          if(mode==='b4') return;
          await log('fixture-opened.json',{leaseId,mode,url});
          if(mode==='failure') throw new Error('Controlled fixture failure after navigation');
          if(mode==='cancel'||mode==='b4-cancel') await sleep(30_000,undefined,{signal});
        },
      },
    }).open({signal});
    await log('runtime-start.json',{leaseId,runnerPid:process.pid,browserPid:session.pid,browserVersion:session.browserVersion,playwright:identity.version,playwrightIdentity:identity});
    return {pid:session.pid,executable};
  },
  async observe(payload,options) {
    if(!isSite && (payload.url!==url || attempts++)) throw new Error('B3 allows just one fixture observation');
    const data = await session.observe(payload.url,{...options,actionLimit:payload.actionLimit??0,actionTarget:payload.actionTarget});
    if(data.summary) await log('interaction.json',data.summary);
    return encodeFixtureObservation(data);
  },
  async close(options) {
    closing=true;
    if(!session || (await session.close(options)).confirmed!==true) throw new Error('Browser close unconfirmed');
    await rmdir(runtime); // Only remove the owned empty directory; never sweep unexpected files.
    await log('runner-cleanup.json',{leaseId,browserExit:exit,runtimeRemoved:true});
    return {artifactsGone:true};
  },
});
process.stdout.write(JSON.stringify({event:'runtime-dependencies-verified',playwrightIdentity:identity})+'\n');
