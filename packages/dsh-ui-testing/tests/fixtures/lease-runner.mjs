import { serveOwnedRunner } from '../../src/browser/owned-runner.js';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const [fault, marker] = process.argv.slice(2);
const notify = event => { if (process.connected) process.send({fixtureEvent:event}, ()=>{}); };
const browserExit = new AbortController();
serveOwnedRunner({
  closeTimeoutMs: fault === 'ignore-abort' ? 100 : 750,
  async open(_payload, { signal } = {}) {
    if (fault === 'browser-exit') setTimeout(()=>browserExit.abort(), 20);
    if (fault === 'open-hang') {
      notify('open-start');
      try { await delay(400, undefined, {signal}); }
      catch (error) { process.exitCode = signal?.aborted ? 0 : 1; throw error; }
      process.exitCode = 2;
    }
    return { pid: 300, executable: fault === 'unexpected-executable' ? '/fixture/not-chromium' : '/fixture/chromium' }; // no browser launched
  },
  exited: browserExit.signal,
  async observe({url}, { signal } = {}) {
    if (fault === 'crash') process.exit(7);
    if (['cooperate','ignore-abort','host-loss'].includes(fault)) {
      notify('observe-start');
      if (fault === 'host-loss') await writeFile(`${marker}.started`, 'started', {flag:'wx',mode:0o600});
      try { await delay(400, undefined, {signal:fault === 'ignore-abort' ? undefined : signal}); }
      catch (error) {
        notify(signal.reason.code === 'RUNNER_OPERATION_CANCELLED' ? 'observe-cancel' : 'observe-stop');
        await delay(15);
        if (fault === 'host-loss') await writeFile(`${marker}.settled`, 'cancelled', {flag:'wx',mode:0o600});
        throw error;
      } finally { notify('observe-end'); }
    }
    return {url};
  },
  async close() {
    notify('context-close');
    notify('browser-close');
    if (marker) await writeFile(marker, 'drained', {flag:'wx',mode:0o600});
    if (fault === 'late-exit') void delay(300);
    notify('artifacts-gone');
    return {artifactsGone:true};
  },
});
