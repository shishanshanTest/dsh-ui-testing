import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';

const DEFAULT_CLOSE_MS = 5_000;
const validTimeout = ms => Number.isInteger(ms) && ms >= 1 && ms <= 60_000;
const stoppingError = () => new Error('Owned runner is stopping');
const cancelledError = () => Object.assign(new Error('Owned runner operation cancelled'), { code:'RUNNER_OPERATION_CANCELLED' });

// Cancels a wait, not the underlying task. The owner must still join work or fail closed.
function waitFor(task, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    const finish = next => value => { signal.removeEventListener('abort', abort); next(value); };
    task.then(finish(resolve), finish(reject));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once:true });
  });
}

async function bounded(ms, message, caller, operation) {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(new Error(message)), ms);
  const signal = caller ? AbortSignal.any([caller, timeout.signal]) : timeout.signal;
  try { return await operation(signal); }
  finally { clearTimeout(timer); }
}

/** IPC transport for a trusted, detached plugin runner executable. No PID stopping or reattachment. */
export function createOwnedRunnerLauncher({ spawnRunner, expectedRunnerExecutable, expectedBrowserExecutable,
  handshakeTimeoutMs = 5_000, closeTimeoutMs = DEFAULT_CLOSE_MS }) {
  if (typeof spawnRunner !== 'function' || [expectedRunnerExecutable, expectedBrowserExecutable].some(path => typeof path !== 'string' || !isAbsolute(path)) ||
      !validTimeout(handshakeTimeoutMs) || !validTimeout(closeTimeoutMs)) throw new TypeError('Invalid runner launcher');
  return Object.freeze({ async open({ signal, leaseId, supervise }) {
    signal?.throwIfAborted();
    const child = spawnRunner({leaseId});
    if (typeof child?.send !== 'function' || !Number.isInteger(child.pid) || child.pid < 1 || child.connected !== true) throw new Error('No owned IPC child');
    const lifetime = new AbortController();
    const unexpectedExit = new AbortController();
    const pending = new Map();
    const stopped = Promise.withResolvers();
    let state = 'starting';
    let expectedShutdown = false;
    let closed;
    let observation;
    const disconnect = () => { if (child.connected) child.disconnect(); };
    const retire = () => {
      const error = new Error('Owned runner exited or lost IPC');
      lifetime.abort(error);
      if (!expectedShutdown) {
        state = 'cleanup-unconfirmed';
        unexpectedExit.abort(error);
      }
      for (const { reject } of pending.values()) reject(error);
    };
    child.once('exit', (code, signal) => { stopped.resolve({code,signal}); retire(); });
    child.once('disconnect', () => { if (!expectedShutdown) retire(); });
    child.on('error', retire);
    child.on('message', message => {
      if (message?.event === 'browser-exit') {
        if (!expectedShutdown) {
          if (state === 'active' || state === 'starting') state = 'cancelling';
          unexpectedExit.abort(new Error('Owned Chromium exited'));
        }
        return;
      }
      const call = pending.get(message?.id);
      if (!call) return;
      if (message.ok === true) call.resolve(message.value);
      else call.reject(new Error('Owned runner rejected an operation'));
    });
    const send = (message, onError = () => {}) => {
      try { child.send(message, error => { if (error) onError(error); }); }
      catch (error) { onError(error); }
    };
    const request = async (operation, payload, caller, onCancel) => {
      lifetime.signal.throwIfAborted();
      caller?.throwIfAborted();
      const id = randomUUID();
      const promise = Promise.withResolvers();
      pending.set(id, promise);
      const abort = () => {
        onCancel?.();
        send({id, operation:'cancel'});
        promise.reject(caller.reason);
      };
      caller?.addEventListener('abort', abort, { once:true });
      send({id,operation,payload}, promise.reject);
      try {
        const result = await promise.promise;
        caller?.throwIfAborted();
        return result;
      } finally {
        pending.delete(id);
        caller?.removeEventListener('abort', abort);
      }
    };
    try {
      await bounded(handshakeTimeoutMs, 'Runner handshake timed out', signal, async startup => {
        const admit = (role, pid, executable) => waitFor(Promise.resolve().then(() => {
          startup.throwIfAborted();
          return supervise({ role, pid, executable, signal:startup });
        }), startup);
        await admit('runner', child.pid, expectedRunnerExecutable);
        const browser = await request('open', {leaseId}, startup);
        if (browser?.executable !== expectedBrowserExecutable) throw new Error('Unexpected browser executable');
        await admit('browser', browser.pid, expectedBrowserExecutable);
        startup.throwIfAborted();
        lifetime.signal.throwIfAborted();
      });
    } catch(error) {
      expectedShutdown = true;
      disconnect(); // Runner owns and drains its resources on EOF, never signal the PID.
      throw error;
    }
    if (state === 'starting') state = 'active';
    return Object.freeze({
      get state() { return state; },
      exited:unexpectedExit.signal,
      async observe(url, { signal, actionLimit, actionTarget } = {}) {
        if (state !== 'active') throw stoppingError();
        if (observation) throw new Error('Owned runner already has an observation in flight');
        const stop = new AbortController();
        observation = stop;
        try {
          return await request('observe', {url,...(actionLimit===undefined?{}:{actionLimit}),...(actionTarget===undefined?{}:{actionTarget})}, signal ? AbortSignal.any([signal, stop.signal]) : stop.signal, () => {
            if (state === 'active') state = 'cancelling';
          });
        } finally { observation = undefined; }
      },
      close({signal} = {}) {
        if (closed) return closed;
        expectedShutdown = true;
        state = 'draining';
        closed = bounded(closeTimeoutMs, 'Owned runner shutdown timed out', signal, async deadline => {
          try {
            // Send close before aborting the local observation wait. On the child,
            // close itself aborts the hook when no earlier caller cancellation did.
            const reply = request('close');
            observation?.abort(stoppingError());
            const result = await waitFor(reply, deadline);
            disconnect();
            const end = await waitFor(stopped.promise, deadline);
            deadline.throwIfAborted();
            if (result?.artifactsGone !== true || end.code !== 0 || end.signal != null) {
              throw new Error('Runner shutdown or artifact cleanup was not confirmed');
            }
            state = 'closed';
            return {confirmed:true};
          } catch (error) {
            state = 'cleanup-unconfirmed';
            disconnect();
            throw error;
          }
        });
        return closed;
      },
      verifyOwnedArtifactsGone: async () => state === 'closed',
    });
  } });
}

/** Runner-side fixed operations. Parent IPC EOF has the same idempotent drain as explicit close. */
export function serveOwnedRunner({ open, observe, close, exited, ipc = process, closeTimeoutMs = DEFAULT_CLOSE_MS }) {
  if (!validTimeout(closeTimeoutMs)) throw new TypeError('Invalid runner cleanup timeout');
  let opened, active, stopping;
  let refusing = false;
  const start = (id, hook, payload) => {
    const controller = new AbortController();
    const task = Promise.resolve().then(() => {
      controller.signal.throwIfAborted();
      return hook(payload, {signal:controller.signal});
    });
    return { id, task, controller };
  };
  const drain = () => {
    if (stopping) return stopping;
    refusing = true;
    const current = active;
    stopping = bounded(closeTimeoutMs, 'Owned runner drain timed out', undefined, async deadline => {
      if (current) await waitFor(current.task.catch(() => {}), deadline);
      deadline.throwIfAborted();
      // The close hook owns both partial acquisition cleanup and verification
      // of temporary artifacts. Never invoke it while the operation is unsettled.
      return opened ? waitFor(Promise.resolve().then(() => {
        deadline.throwIfAborted();
        return close({signal:deadline});
      }), deadline) : {artifactsGone:true};
    });
    current?.controller.abort(stoppingError());
    return stopping;
  };
  const reportExit = () => {
    if (stopping) return;
    refusing = true;
    active?.controller.abort(new Error('Owned Chromium exited'));
    if (ipc.connected) ipc.send({event:'browser-exit'}, () => {});
  };
  const finish = async () => {
    exited?.removeEventListener('abort', reportExit);
    ipc.removeListener('message', onMessage);
    try { if ((await drain())?.artifactsGone !== true) ipc.exitCode = 1; }
    catch { ipc.exitCode = 1; }
  };
  async function onMessage({id,operation,payload} = {}) {
    if (typeof id !== 'string' || !ipc.connected) return;
    if (operation === 'cancel') {
      if (active?.id === id) {
        refusing = true;
        active.controller.abort(cancelledError());
      }
      return;
    }
    try {
      let value;
      if (operation === 'close') value = await drain();
      else {
        if (refusing || active || !(operation === 'open' ? !opened : operation === 'observe' && opened)) {
          throw new Error('Invalid runner operation');
        }
        const current = start(id, operation === 'open' ? open : observe, payload);
        if (operation === 'open') opened = true;
        active = current;
        try {
          value = await current.task;
          current.controller.signal.throwIfAborted();
        } finally { active = undefined; }
      }
      if (ipc.connected) ipc.send({id,ok:true,value}, () => {});
    } catch { if (ipc.connected) ipc.send({id,ok:false}, () => {}); }
  }
  ipc.on('message', onMessage);
  ipc.once('disconnect', finish);
  exited?.addEventListener('abort', reportExit, {once:true});
  if (exited?.aborted) reportExit();
}
