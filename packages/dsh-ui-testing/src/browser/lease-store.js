import { randomBytes } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, parse, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const DB_NAME = 'browser-leases.sqlite';
const ANCHOR_NAME = '.browser-leases-provisioned';
const APPLICATION_ID = 0x4453484c;
const SCHEMA_VERSION = 1;
const NEXT = new Map([
  ['acquiring', ['acquiring', 'active', 'closing', 'cleanup-unconfirmed']],
  ['active', ['active', 'closing', 'cleanup-unconfirmed']],
  ['closing', ['closing', 'cleanup-unconfirmed']],
  ['cleanup-unconfirmed', ['cleanup-unconfirmed']],
]);
const SCHEMA = [
  `CREATE TABLE lease_store (identity TEXT NOT NULL) STRICT`,
  `CREATE TABLE lease_generations (id TEXT PRIMARY KEY) STRICT`,
  `CREATE TABLE lease (
    slot INTEGER PRIMARY KEY CHECK (slot = 1),
    id TEXT NOT NULL REFERENCES lease_generations(id),
    owner TEXT NOT NULL CHECK (json_valid(owner)),
    state TEXT NOT NULL CHECK (state IN ('acquiring','active','closing','cleanup-unconfirmed')),
    processes TEXT NOT NULL CHECK (json_valid(processes) AND json_type(processes) = 'array'),
    revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    cleanup_verified INTEGER NOT NULL CHECK (cleanup_verified = 0 OR (cleanup_verified = 1 AND state = 'closing'))
  ) STRICT`,
];

function failure(code, message, cause) {
  return Object.assign(new Error(message, { cause }), { code });
}

function unavailable(cause) {
  return failure('LEASE_STORE_UNAVAILABLE', 'The browser lease store cannot be trusted or accessed', cause);
}

function privatePath(path, directory = false, optional = false) {
  const stat = lstatSync(path, { throwIfNoEntry: !optional });
  if (!stat) return undefined;
  if ((directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1) ||
      stat.uid !== process.geteuid?.() || (stat.mode & 0o7777) !== (directory ? 0o700 : 0o600)) {
    throw new Error('Unsafe lease store path or permissions');
  }
  return stat;
}

function assertSamePath(expected, current) {
  if (expected.dev !== current.dev || expected.ino !== current.ino) throw new Error('Lease store path was replaced');
}

function validId(id) {
  return typeof id === 'string' && id.length > 0 && id.isWellFormed() && !id.includes('\0');
}

function validProcesses(value) {
  return Array.isArray(value) && value.every(entry => entry !== null && typeof entry === 'object' && !Array.isArray(entry));
}

function json(value, validate = () => true) {
  const text = JSON.stringify(value);
  if (text === undefined || !validate(JSON.parse(text))) throw new TypeError('Invalid lease metadata');
  return text;
}

function transaction(db, begin, work, recheck) {
  db.exec(begin);
  try {
    const result = work();
    recheck();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    // Some SQLite I/O errors abort the transaction themselves.
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Open the fixed ledger under an existing, canonical, user-private POSIX directory.
 * Initialization is explicit and one-shot: interruption after creating the anchor is
 * fail-closed. The anchor stays outside SQLite to distinguish missing from never provisioned.
 * Callers must keep this root and its ancestors under trusted filesystem control and pass
 * only non-secret JSON metadata. This store does not establish process identity or prove exit.
 */
export function openLeaseStore(root, { initialize = false } = {}) {
  let db;
  try {
    if (typeof root !== 'string' || !isAbsolute(root) || resolve(root) !== root ||
        root === parse(root).root || realpathSync(root) !== root) throw new Error('Lease root must be canonical');
    const rootStat = privatePath(root, true);
    const file = join(root, DB_NAME);
    const anchor = join(root, ANCHOR_NAME);
    const checkSidecars = fresh => {
      const journal = privatePath(`${file}-journal`, false, true);
      if ((fresh && journal) || privatePath(`${file}-wal`, false, true) || privatePath(`${file}-shm`, false, true)) {
        throw new Error('Unexpected lease store sidecar');
      }
    };
    const fresh = !privatePath(file, false, true);
    if (fresh) {
      if (initialize !== true) throw new Error('Lease store is missing');
      checkSidecars(true);
      // Exclusive anchor first: a failed provision must never silently retry with an empty ledger.
      writeFileSync(anchor, randomBytes(16).toString('hex'), { flag: 'wx', mode: 0o600, flush: true });
      writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
    }
    const fileStat = privatePath(file);
    const anchorStat = privatePath(anchor);
    const identity = readFileSync(anchor, 'utf8');
    if (!/^[a-f0-9]{32}$/.test(identity)) throw new Error('Invalid lease store anchor');

    const recheck = () => {
      assertSamePath(rootStat, privatePath(root, true));
      if (realpathSync(root) !== root) throw new Error('Lease root stopped being canonical');
      assertSamePath(fileStat, privatePath(file));
      assertSamePath(anchorStat, privatePath(anchor));
      checkSidecars(false);
    };
    recheck();
    const url = pathToFileURL(file);
    url.searchParams.set('mode', 'rw'); // Do not let SQLite create a DB between the path check and open.
    db = new DatabaseSync(url, { timeout: 2_000, allowExtension: false });
    db.exec('PRAGMA trusted_schema = OFF; PRAGMA synchronous = FULL');

    const verifyVersion = () => {
      if (db.prepare('PRAGMA application_id').get().application_id !== APPLICATION_ID ||
          db.prepare('PRAGMA user_version').get().user_version !== SCHEMA_VERSION) {
        throw new Error('Unknown lease store schema version');
      }
    };
    if (fresh) transaction(db, 'BEGIN IMMEDIATE', () => {
      db.exec(`${SCHEMA.join(';')}; PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = ${SCHEMA_VERSION}`);
      db.prepare('INSERT INTO lease_store VALUES (?)').run(identity);
    }, recheck);

    const schemaCookie = db.prepare('PRAGMA schema_version');
    const expectedSchemaCookie = transaction(db, 'BEGIN', () => {
      verifyVersion();
      if (db.prepare('PRAGMA journal_mode').get().journal_mode !== 'delete') throw new Error('Unexpected lease journal mode');
      const checks = db.prepare('PRAGMA quick_check(1)').all();
      const definitions = db.prepare('SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL').all().map(row => row.sql);
      const identities = db.prepare('SELECT identity FROM lease_store LIMIT 2').all();
      if (checks.length !== 1 || checks[0].quick_check !== 'ok' || definitions.length !== SCHEMA.length ||
          !SCHEMA.every(definition => definitions.includes(definition)) || identities.length !== 1 || identities[0].identity !== identity) {
        throw new Error('Invalid lease store integrity, schema or identity');
      }
      return schemaCookie.get().schema_version;
    }, recheck);

    const select = db.prepare(`SELECT lease.*, lease_generations.id AS generation_id
      FROM lease LEFT JOIN lease_generations ON lease.id = lease_generations.id LIMIT 2`);
    const used = db.prepare('SELECT 1 FROM lease_generations WHERE id = ?');
    const remember = db.prepare('INSERT INTO lease_generations (id) VALUES (?)');
    const insert = db.prepare(`INSERT INTO lease VALUES (1, ?, ?, 'acquiring', '[]', 1, 0)`);
    const update = db.prepare(`UPDATE lease SET state = ?, processes = ?, revision = revision + 1, cleanup_verified = 0
      WHERE slot = 1 AND id = ? AND revision = ?`);
    const confirm = db.prepare(`UPDATE lease SET cleanup_verified = 1, revision = revision + 1
      WHERE slot = 1 AND id = ? AND revision = ? AND owner = ? AND state = 'closing' AND cleanup_verified = 0`);
    const remove = db.prepare('DELETE FROM lease WHERE slot = 1 AND id = ? AND revision = ? AND owner = ? AND state = ?');
    let closed = false;

    function readLease() {
      const rows = select.all();
      if (rows.length === 0) return null;
      const [row] = rows;
      const { id, state, revision, cleanup_verified: witness } = row;
      if (rows.length !== 1 || row.slot !== 1 || !validId(id) || row.generation_id !== id || !NEXT.has(state) ||
          !Number.isSafeInteger(revision) || revision < 1 || (witness !== 0 && !(witness === 1 && state === 'closing')) ||
          typeof row.owner !== 'string' || typeof row.processes !== 'string') {
        throw new Error('Malformed browser lease');
      }
      const processes = JSON.parse(row.processes);
      if (!validProcesses(processes)) throw new Error('Malformed lease process identities');
      const lease = { id, owner: JSON.parse(row.owner), state, processes };
      // Retain the four-field public record shape while letting recovery fence its snapshot.
      Object.defineProperties(lease, { revision: { value: revision }, cleanupVerified: { value: witness === 1 } });
      return { lease, processText: row.processes, ownerText: row.owner };
    }

    function operate(write, work) {
      try {
        if (closed) throw new Error('Lease store is closed');
        recheck();
        return transaction(db, write ? 'BEGIN IMMEDIATE' : 'BEGIN', () => {
          verifyVersion();
          if (schemaCookie.get().schema_version !== expectedSchemaCookie) throw new Error('Lease schema changed after open');
          return work(readLease());
        }, recheck);
      } catch (error) {
        if (['LEASE_BUSY', 'CLEANUP_UNCONFIRMED', 'LEASE_INACTIVE', 'LEASE_INVALID_STATE', 'LEASE_REVISION_MISMATCH'].includes(error.code)) throw error;
        throw unavailable(error);
      }
    }

    function ownerMatch(entry, id, revision) {
      if (entry?.lease.id !== id) throw failure('LEASE_INACTIVE', 'Browser lease generation is not current');
      if (revision !== undefined && entry.lease.revision !== revision) {
        throw failure('LEASE_REVISION_MISMATCH', 'Browser lease changed since verification');
      }
      return entry.lease;
    }

    function expectedRevision(id, options) {
      if (!validId(id)) throw new TypeError('Invalid lease generation');
      if (options === undefined) return undefined;
      const revision = options?.revision;
      if (!Number.isSafeInteger(revision) || revision < 1) throw new TypeError('Invalid expected lease revision');
      return revision;
    }

    function requireSnapshot(entry, options) {
      if (!options) return;
      const lease = entry.lease;
      if ((Object.hasOwn(options, 'owner') && JSON.stringify(lease.owner) !== json(options.owner)) ||
          (Object.hasOwn(options, 'state') && lease.state !== options.state) ||
          (Object.hasOwn(options, 'processes') && JSON.stringify(lease.processes) !== json(options.processes, validProcesses))) {
        throw failure('LEASE_REVISION_MISMATCH', 'Browser lease snapshot changed since verification');
      }
    }

    const store = {
      current() { return operate(false, entry => entry?.lease ?? null); },
      reserve({ id, owner }) {
        if (!validId(id)) throw new TypeError('Invalid lease generation');
        const ownerText = json(owner);
        operate(true, entry => {
          if (entry?.lease.state === 'cleanup-unconfirmed') throw failure('CLEANUP_UNCONFIRMED', 'Previous browser cleanup is unconfirmed');
          if (entry) throw failure('LEASE_BUSY', 'A browser lease is reserved');
          if (used.get(id)) throw failure('LEASE_INACTIVE', 'Browser lease generation cannot be reused');
          remember.run(id);
          insert.run(id, ownerText);
        });
      },
      transition(id, state, processes, options) {
        const revision = expectedRevision(id, options);
        const processText = processes === undefined ? undefined : json(processes, validProcesses);
        operate(true, entry => {
          const lease = ownerMatch(entry, id, revision);
          requireSnapshot(entry, options);
          if (!NEXT.get(lease.state).includes(state)) throw failure('LEASE_INVALID_STATE', 'Invalid browser lease transition');
          if (update.run(state, processText ?? entry.processText, id, lease.revision).changes !== 1) {
            throw new Error('Lease transition did not update its generation');
          }
        });
      },
      confirmCleanup(id, options) {
        const revision = expectedRevision(id, options);
        operate(true, entry => {
          const lease = ownerMatch(entry, id, revision);
          requireSnapshot(entry, options);
          if (lease.state !== 'closing' || lease.cleanupVerified) throw failure('LEASE_INVALID_STATE', 'Only a closing lease without a witness can record verified cleanup');
          if (confirm.run(id, lease.revision, entry.ownerText).changes !== 1) throw new Error('Cleanup witness did not update its generation');
        });
      },
      release(id, options) {
        const revision = expectedRevision(id, options);
        operate(true, entry => {
          const lease = ownerMatch(entry, id, revision);
          requireSnapshot(entry, options);
          // The durable manager supplies the proved snapshot. Preserve the original
          // low-level trusted API for pre-existing synthetic/administrative callers.
          if (options?.requireWitness && (lease.state !== 'closing' || !lease.cleanupVerified)) {
            throw failure('LEASE_INVALID_STATE', 'Browser cleanup witness is missing');
          }
          if (lease.state === 'active') throw failure('LEASE_INVALID_STATE', 'Active browser lease must enter cleanup before release');
          if (remove.run(id, lease.revision, entry.ownerText, lease.state).changes !== 1) throw new Error('Lease release did not remove its generation');
        });
      },
      close() {
        if (!closed) db.close();
        closed = true;
      },
    };
    store.current(); // Reject malformed on-disk rows before returning an opened store.
    return store;
  } catch (error) {
    db?.close();
    throw error.code === 'LEASE_STORE_UNAVAILABLE' ? error : unavailable(error);
  }
}
