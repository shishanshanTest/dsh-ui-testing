import { BrowserManager } from './manager.js';

function fault(code, message, cause) {
  return Object.assign(new Error(message, { cause }), { code });
}

/** Layer the persistent journal and process proofs over the existing lease state machine. */
export async function createDurableBrowserManager({ store, supervisor, launcher, ownerPid = process.pid, closeTimeoutMs }) {
  const owner = await supervisor.identify(ownerPid);
  if (!owner || owner.pid !== ownerPid || await supervisor.verify(owner) !== 'same') throw new Error('Host identity not established');
  const local = new Map();
  const fence = row => ({ revision: row.revision, owner: row.owner, state: row.state, processes: row.processes });
  const current = (id, mine = true) => {
    const row = store.current();
    if (!row || row.id !== id || (mine && JSON.stringify(row.owner) !== JSON.stringify(owner))) {
      throw fault('LEASE_INACTIVE', 'Durable reservation no longer belongs to this lease');
    }
    return row;
  };
  const set = (id, state, processes, row = current(id)) => {
    store.transition(id, state, processes, fence(row));
    return { id, state, owner: row.owner, processes: processes ?? row.processes, revision: row.revision + 1 };
  };
  const gone = async records => {
    for (const { identity } of records) {
      if (await supervisor.verify(identity) !== 'gone') return false;
      if (identity.pgid === identity.pid && await supervisor.verifyGroup(identity) !== 'empty') return false;
    }
    return true;
  };
  const requireOwnership = async (records, { allowGone = false } = {}) => {
    const known = new Map(records.map(record => [record.identity.pid, record]));
    const next = [...records];
    for (const record of records) {
      const status = await supervisor.verify(record.identity);
      if (status === 'mismatch' || (status !== 'same' && status !== 'gone')) throw new Error('Process identity mismatch or unknown');
      if (status === 'gone' && !allowGone) throw new Error('Owned process exited before activation');
      if (record.role === 'descendant') continue;
      if (status === 'gone') {
        if (await supervisor.verifyGroup(record.identity) !== 'empty') throw new Error('Owned process group still occupied after leader exit');
        continue;
      }
      for (const child of await supervisor.snapshotTree(record.identity)) {
        if (child.uid !== owner.uid) throw new Error('Process tree has an unexpected owner');
        const previous = known.get(child.pid);
        if (previous) {
          if (previous.identity.startedAt !== child.startedAt || previous.identity.executable !== child.executable ||
              previous.identity.uid !== child.uid || previous.identity.pgid !== child.pgid) throw new Error('Process identity changed during supervision');
        } else {
          const item = { role: 'descendant', identity: child };
          known.set(child.pid, item);
          next.push(item);
        }
      }
    }
    return next;
  };
  const journal = {
    reserve(id) { store.reserve({ id, owner }); local.set(id, { sealed: false }); },
    active: id => set(id, 'active'),
    closing: id => set(id, 'closing'),
    quarantine(id) { local.delete(id); set(id, 'cleanup-unconfirmed'); },
    release(id) {
      const proved = local.get(id)?.cleanupProof;
      if (proved) {
        store.confirmCleanup(id, fence(proved));
        store.release(id, { ...fence(proved), revision: proved.revision + 1, requireWitness: true });
      } else {
        const row = current(id);
        if (row.state !== 'acquiring' || row.processes.length !== 0 || row.revision !== 1) throw new Error('No verified startup rollback or cleanup witness');
        store.release(id, fence(row));
      }
      local.delete(id);
    },
  };
  const manager = new BrowserManager({
    async open({ signal, leaseId }) {
      const registration = local.get(leaseId);
      let attempted = false;
      const supervise = async ({role, pid, executable, signal: handshakeSignal}) => {
        if (registration.sealed || !['runner','browser'].includes(role)) throw new Error('Invalid process admission');
        const admission = handshakeSignal ? AbortSignal.any([signal, handshakeSignal]) : signal;
        admission.throwIfAborted();
        const before = current(leaseId);
        const parent = role === 'runner' ? owner : before.processes.find(x => x.role === 'runner')?.identity;
        if (!parent || before.processes.some(x => x.role === role || x.identity.pid === pid)) throw new Error('Duplicate or out-of-order process admission');
        const identity = await supervisor.identify(pid);
        if (await supervisor.verify(parent) !== 'same' || !identity || identity.uid !== owner.uid ||
            identity.pid !== pid || identity.ppid !== parent.pid || identity.pgid !== pid || identity.executable !== executable ||
            await supervisor.verify(identity) !== 'same') throw new Error('Cannot establish owned process identity');
        admission.throwIfAborted();
        set(leaseId, 'acquiring', [...before.processes, { role, identity }], before);
      };
      try {
        signal.throwIfAborted();
        attempted = true;
        const r = await launcher.open({ signal, leaseId, supervise });
        registration.sealed = true;
        const acquisition = current(leaseId);
        const records = acquisition.processes;
        if (!records.some(x => x.role === 'runner') || !records.some(x => x.role === 'browser') ||
            typeof r?.close !== 'function' || typeof r?.observe !== 'function' || !r.exited || typeof r.verifyOwnedArtifactsGone !== 'function') {
          throw new Error('Launcher supplied no full owned-resource supervision contract');
        }
        // Abort is handled after returning the supervised close capability, not by abandoning a live runner.
        let admitted = false;
        let startupError;
        try {
          set(leaseId, 'acquiring', await requireOwnership(records), acquisition);
          admitted = true;
        } catch (error) { startupError = error; }
        return {
          exited: startupError ? AbortSignal.abort(startupError) : r.exited,
          observe: async (url, options) => {
            if (!admitted) throw startupError;
            const row = current(leaseId);
            const processes = await requireOwnership(row.processes);
            options.signal.throwIfAborted();
            set(leaseId, 'active', processes, row);
            return r.observe(url, options);
          },
          close: async ({signal}) => {
            signal.throwIfAborted();
            const before = current(leaseId);
            const records = await requireOwnership(before.processes, { allowGone: true });
            signal.throwIfAborted();
            const verifiedSnapshot = set(leaseId, 'closing', records, before);
            // Only the launcher's live owned handle may request graceful shutdown, not a PID from SQLite.
            const absent = await gone(records);
            signal.throwIfAborted();
            if (!absent) {
              if ((await r.close({signal}))?.confirmed !== true) throw new Error('Launcher did not confirm graceful shutdown');
            }
            signal.throwIfAborted();
            if (!await gone(records) || await r.verifyOwnedArtifactsGone() !== true) throw new Error('Process or owned artifact still present or unverified');
            signal.throwIfAborted();
            registration.cleanupProof = verifiedSnapshot;
            return { confirmed: true };
          },
        };
      } catch (cause) {
        registration.sealed = true;
        const error = new Error('Durable browser startup failed', { cause });
        // A rejected launcher after spawn can have unrecorded children; only pre-dispatch cancellation has proof.
        if (!attempted) error.cleanupConfirmed = true;
        throw error;
      }
    },
  }, { closeTimeoutMs, journal });

  async function reconcile() {
    const row = store.current();
    if (!row) return { state: 'idle' };
    // Fencing alone does not permit another owner to touch a live lease.
    let ownerStatus;
    try { ownerStatus = await supervisor.verify(row.owner); }
    catch { return { state: 'cleanup-unconfirmed', leaseId: row.id }; }
    if (ownerStatus === 'same') return { state: 'held', leaseId: row.id };
    if (ownerStatus !== 'gone') return { state: 'cleanup-unconfirmed', leaseId: row.id };
    // A durable witness is created only after live shutdown plus owned-artifact verification.
    // No evidence can be synthesized on startup from a missing PID or an empty group alone.
    if (row.state === 'closing' && row.cleanupVerified === true) {
      let absent = false;
      try { absent = await gone(row.processes); } catch { /* preserve reservation */ }
      if (absent) {
        store.release(row.id, { ...fence(row), requireWitness: true });
        return { state: 'reconciled', leaseId: row.id };
      }
    }
    if (row.state !== 'cleanup-unconfirmed') store.transition(row.id, 'cleanup-unconfirmed', undefined, fence(row));
    return { state: 'cleanup-unconfirmed', leaseId: row.id };
  }
  return Object.freeze({ acquire: opts => manager.acquire(opts), status: () => {
    const state = manager.status();
    if (state.state !== 'idle') return state;
    const row = store.current();
    return row ? {state: row.state, leaseId: row.id} : state;
  }, reconcile });
}
