import { randomUUID } from 'node:crypto';

function failure(code, message, cause) {
  return Object.assign(new Error(message, { cause }), { code });
}

// Cancels the caller's wait, not the owned operation. The owner still joins it or keeps its reservation.
function waitFor(task, signal) {
  if (signal === undefined) return task;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    const settle = callback => value => {
      signal.removeEventListener('abort', abort);
      callback(value);
    };
    task.then(settle(resolve), settle(reject));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

/** An in-process, single-owner reservation. Not a persistent journal or a process supervisor. */
export class BrowserManager {
  #entry;
  #adapter;
  #closeTimeoutMs;
  #journal;

  constructor(adapter, { closeTimeoutMs = 15_000, journal } = {}) {
    if (typeof adapter?.open !== 'function') throw new TypeError('adapter.open is required');
    if (!Number.isInteger(closeTimeoutMs) || closeTimeoutMs < 1 || closeTimeoutMs > 120_000) throw new RangeError('invalid cleanup timeout');
    this.#adapter = adapter;
    this.#closeTimeoutMs = closeTimeoutMs;
    this.#journal = journal;
  }

  status() {
    const entry = this.#entry;
    return entry ? { state: entry.state, leaseId: entry.id } : { state: 'idle' };
  }

  async acquire({ signal } = {}) {
    signal?.throwIfAborted();
    if (this.#entry?.state === 'cleanup-unconfirmed') {
      throw failure('CLEANUP_UNCONFIRMED', 'Previous Chromium cleanup was not confirmed');
    }
    if (this.#entry) throw failure('LEASE_BUSY', 'A browser lease is reserved');
    const entry = { id: randomUUID(), state: 'acquiring', lifetime: new AbortController() };
    this.#journal?.reserve(entry.id);
    this.#entry = entry;
    const activeSignal = signal ? AbortSignal.any([signal, entry.lifetime.signal]) : entry.lifetime.signal;
    if (signal) {
      const abort = () => { if (entry.state === 'active') void this.#release(entry).catch(() => {}); };
      signal.addEventListener('abort', abort, { once: true });
      entry.unlink = () => signal.removeEventListener('abort', abort);
      // `open` can synchronously abort its incoming signal before yielding.
      if (signal.aborted) abort();
    }
    return waitFor(this.#open(entry, activeSignal), signal);
  }

  async #open(entry, signal) {
    let resource;
    try {
      resource = await this.#adapter.open({ signal, leaseId: entry.id });
      if (typeof resource?.close !== 'function') throw new TypeError('adapter returned no close capability');
      this.#journal?.active(entry.id);
    } catch (cause) {
      entry.unlink?.();
      if (cause?.cleanupConfirmed === true && resource === undefined) {
        try { this.#journal?.release(entry.id); this.#entry = undefined; }
        catch (journalError) {
          throw this.#quarantine(entry, 'Startup rollback could not be recorded', new AggregateError([cause, journalError]));
        }
        throw cause;
      }
      if (typeof resource?.close === 'function') {
        entry.resource = resource;
        // Retire owned resources even when marking them active failed, but never free the durable reservation.
        await this.#release(entry, cause);
      }
      throw this.#quarantine(entry, 'Browser startup rollback was not confirmed', cause);
    }
    entry.resource = resource;
    if (signal.aborted || typeof resource.observe !== 'function') {
      const wasAborted = signal.aborted;
      await this.#release(entry);
      if (wasAborted) signal.throwIfAborted();
      throw new TypeError('adapter returned no observation capability');
    }
    entry.state = 'active';
    if (resource.exited) {
      const exit = () => { void this.#release(entry).catch(() => {}); };
      resource.exited.addEventListener('abort', exit, { once: true });
      entry.unlinkExit = () => resource.exited.removeEventListener('abort', exit);
      if (resource.exited.aborted) {
        await this.#release(entry);
        throw failure('BROWSER_DISCONNECTED', 'Owned browser or runner exited during startup');
      }
    }
    return Object.freeze({
      id: entry.id,
      observe: (url, { signal: caller, actionLimit, actionTarget } = {}) => this.#observe(entry, url, caller, actionLimit, actionTarget),
      release: () => this.#release(entry),
    });
  }

  async #observe(entry, url, signal, actionLimit, actionTarget) {
    if (this.#entry !== entry || entry.state !== 'active') throw failure('LEASE_INACTIVE', 'Browser lease is not active');
    signal?.throwIfAborted();
    if (entry.pending) throw failure('OBSERVATION_BUSY', 'Previous observation has not settled');
    const combined = signal ? AbortSignal.any([signal, entry.lifetime.signal]) : entry.lifetime.signal;
    const task = Promise.resolve().then(() => {
      combined.throwIfAborted();
      return entry.resource.observe(url, { signal: combined, ...(actionLimit===undefined?{}:{actionLimit}), ...(actionTarget===undefined?{}:{actionTarget}) });
    }).then(value => {
      combined.throwIfAborted();
      return value;
    }).finally(() => { entry.pending = undefined; });
    entry.pending = task;
    return waitFor(task, combined);
  }

  #release(entry, startupFailure) {
    if (entry.release) return entry.release;
    entry.state = 'closing';
    entry.unlink?.();
    entry.unlinkExit?.();
    entry.release = Promise.resolve().then(() => this.#close(entry, startupFailure));
    entry.lifetime.abort();
    return entry.release;
  }

  #quarantine(entry, message, cause) {
    entry.state = 'cleanup-unconfirmed';
    try { this.#journal?.quarantine(entry.id); }
    catch (journalError) { cause = new AggregateError([cause, journalError], 'Could not mark quarantine in ledger'); }
    return failure('CLEANUP_UNCONFIRMED', message, cause);
  }

  async #close(entry, startupFailure) {
    let timeout;
    const cleanup = new AbortController();
    let journalError;
    try { this.#journal?.closing(entry.id); }
    catch (error) { journalError = error; }
    try {
      const deadline = new Promise((_, reject) => {
        timeout = setTimeout(() => {
          const error = new Error('browser close timed out');
          reject(error);
          cleanup.abort(error);
        }, this.#closeTimeoutMs);
      });
      const result = await Promise.race([Promise.resolve().then(() => entry.resource.close({ signal: cleanup.signal })), deadline]);
      if (result?.confirmed !== true) throw new Error('adapter did not confirm browser exit');
      if (startupFailure || journalError) throw startupFailure ?? journalError;
      this.#journal?.release(entry.id);
      this.#entry = undefined;
    } catch (cause) {
      const errors = [startupFailure, journalError, cause].filter(Boolean);
      throw this.#quarantine(entry, 'Browser cleanup was not confirmed; the lease remains reserved',
        errors.length > 1 ? new AggregateError(errors) : cause);
    } finally {
      clearTimeout(timeout);
    }
  }
}
