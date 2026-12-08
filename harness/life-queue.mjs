import { createHash, randomUUID } from "node:crypto";
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, realpathSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { credentialFree } from "../packets/check-packet-usable.mjs";
import { boundedJsonSchema, digestSchema, runIdSchema } from "./run-contract.mjs";

const taskActions = [
  "todo_add", "todo_update", "todo_complete", "scheduled_task_create", "scheduled_task_update", "scheduled_task_delete",
];
const calendarActions = ["calendar_event_create", "calendar_event_change"];
const actionSchema = z.enum([...taskActions, ...calendarActions]);
const entrySchema = z.strictObject({
  id: runIdSchema,
  name: actionSchema,
  args: boundedJsonSchema.refine(value => value !== null && typeof value === "object" && !Array.isArray(value)),
});
const entriesSchema = z.array(entrySchema).max(40).refine(rows => new Set(rows.map(row => row.id)).size === rows.length);
const approvalSchema = z.strictObject({
  id: runIdSchema, digest: digestSchema, expectedRevision: z.int().positive(), evidence: z.unknown(),
});
const maximumQueueBytes = 65_536;
const admissionLifetime = 30 * 60_000;
const retentionLimit = 20_000;
const digest = value => createHash("sha256").update(value).digest("hex");
const opener = "```json";
const closer = "```";
const header = "# Life inbox\n\nEdit the JSON array to propose actions. Give each new proposal a fresh UUID. An exact owner approval is required before a proposal can run.\n";

export function formatLifeQueue(entries) {
  return [header, opener, JSON.stringify(entriesSchema.parse(entries), null, 2), closer, ""].join("\n");
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

function safeStrings(value, scrub) {
  if (typeof value === "string") return credentialFree(value) && scrub(value) === value;
  if (Array.isArray(value)) return value.every(child => safeStrings(child, scrub));
  return value === null || typeof value !== "object" || Object.entries(value).every(([key, child]) =>
    safeStrings(key, scrub) && safeStrings(child, scrub));
}

function parseQueue(raw, scrub) {
  const lines = raw.split(/\r?\n/u);
  const begin = lines.indexOf(opener);
  const end = lines.indexOf(closer, begin + 1);
  if (begin < 0 || end < 0 || lines.lastIndexOf(opener) !== begin ||
      lines.filter(line => line === closer).length !== 1) throw new Error("The life inbox needs one JSON array.");
  const entries = entriesSchema.parse(JSON.parse(lines.slice(begin + 1, end).join("\n")));
  return entries.map(row => {
    if (!safeStrings(row.args, scrub)) throw new Error("The life inbox contains a credential.");
    return { ...row, digest: digest(JSON.stringify(canonical(row))) };
  });
}

function assertOwner(stat, directory) {
  if ((directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1) ||
      (typeof process.getuid === "function" && stat.uid !== process.getuid()) || (stat.mode & 0o077)) {
    throw new Error("The life workspace requires private owner-controlled paths.");
  }
}

export function privateLifeDirectory(path) {
  try { mkdirSync(path, { mode: 0o700 }); } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  assertOwner(lstatSync(path), true);
  return realpathSync(path);
}

export function readLifeFile(path, maximumBytes) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  try {
    const stat = fstatSync(fd);
    assertOwner(stat, false);
    if (stat.size > maximumBytes) throw new Error("A life workspace file exceeds its size limit.");
    const bytes = Buffer.alloc(maximumBytes + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const read = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (!read) break;
      offset += read;
    }
    const after = fstatSync(fd);
    if (offset > maximumBytes || offset !== after.size || after.mtimeMs !== stat.mtimeMs ||
        after.ctimeMs !== stat.ctimeMs) throw new Error("A life workspace file changed during read.");
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, offset));
  } finally {
    closeSync(fd);
  }
}

function openQueue(dataDir, queuePath) {
  const dir = privateLifeDirectory(join(realpathSync(dataDir), "life-queue"));
  const file = join(dir, "queue.sqlite3");
  const fd = openSync(file, constants.O_CREAT | constants.O_RDWR | constants.O_NONBLOCK | constants.O_NOFOLLOW, 0o600);
  try { assertOwner(fstatSync(fd), false); } finally { closeSync(fd); }
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    const stat = lstatSync(file + suffix, { throwIfNoEntry: false });
    if (stat) assertOwner(stat, false);
  }
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA busy_timeout = 100; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; BEGIN IMMEDIATE");
    const { user_version: version } = db.prepare("PRAGMA user_version").get();
    if (version > 1) throw new Error("This life inbox was created by a newer version.");
    if (version === 0) db.exec(`CREATE TABLE life_queue_actions (
        id TEXT PRIMARY KEY,
        digest TEXT NOT NULL CHECK (length(digest) = 64),
        expected_revision INTEGER NOT NULL CHECK (expected_revision > 0),
        approved_until INTEGER NOT NULL,
        claim TEXT,
        revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1)),
        status TEXT NOT NULL CHECK (status IN ('admitted', 'dispatching', 'confirmed', 'blocked', 'stale', 'unknown')),
        updated_at INTEGER NOT NULL,
        CHECK ((claim IS NULL AND status = 'admitted') OR status <> 'admitted')
      ) STRICT;
      CREATE INDEX life_queue_pending ON life_queue_actions(status, approved_until);
      CREATE TABLE life_queue_workspace (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        queue_path TEXT NOT NULL
      ) STRICT;
      CREATE TABLE life_projection_receipts (
        name TEXT PRIMARY KEY CHECK (name IN ('agenda', 'tasks')),
        source_version INTEGER NOT NULL CHECK (source_version >= 0),
        digest TEXT NOT NULL CHECK (length(digest) = 64)
      ) STRICT;
      PRAGMA user_version = 1;`);
    db.prepare("INSERT INTO life_queue_workspace VALUES (1, ?) ON CONFLICT(singleton) DO NOTHING").run(queuePath);
    const binding = db.prepare("SELECT queue_path FROM life_queue_workspace WHERE singleton = 1").get();
    if (binding?.queue_path !== queuePath) throw new Error("Life inbox storage is already bound to another workspace.");
    db.exec("COMMIT");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

const expiredDispatch = (record, timestamp) => record.status === "dispatching" && record.approvedUntil <= timestamp;
const settled = new Set(["confirmed", "stale", "blocked", "unknown"]);

export function createLifeQueue({
  file, dataDir, serializeOwnerState, verifyAdmission, dispatchCalendar, readOwnerRevision,
  now = Date.now, scrub = value => value,
}) {
  if (typeof serializeOwnerState !== "function") throw new TypeError("The life inbox requires the existing task owner.");
  if (dispatchCalendar !== undefined &&
      (typeof dispatchCalendar !== "function" || typeof readOwnerRevision !== "function")) {
    throw new TypeError("Life Calendar actions require the owning permission adapter and state revision reader.");
  }
  const queuePath = join(realpathSync(dirname(file)), basename(file));
  const db = openQueue(dataDir, queuePath);
  const read = db.prepare(`SELECT id, digest, expected_revision AS expectedRevision, approved_until AS approvedUntil,
    claim, revoked, status, updated_at AS updatedAt FROM life_queue_actions WHERE id = ?`);
  const approve = db.prepare(`INSERT INTO life_queue_actions (id, digest, expected_revision, approved_until, status, updated_at)
    SELECT ?, ?, ?, ?, 'admitted', ? WHERE (SELECT count(*) FROM life_queue_actions) < ?
    ON CONFLICT(id) DO NOTHING`);
  const pending = db.prepare("SELECT id, digest FROM life_queue_actions WHERE status = 'admitted' ORDER BY approved_until, id");
  const expire = db.prepare(`UPDATE life_queue_actions SET status = 'blocked', updated_at = ?
    WHERE status = 'admitted' AND approved_until <= ?`);
  const expireClaims = db.prepare(`UPDATE life_queue_actions SET status = 'unknown', updated_at = ?
    WHERE status = 'dispatching' AND approved_until <= ?`);
  const rejectStale = db.prepare(`UPDATE life_queue_actions SET status = 'stale', updated_at = ?
    WHERE id = ? AND digest = ? AND status = 'admitted'`);
  const claimAction = db.prepare(`UPDATE life_queue_actions SET claim = ?, status = 'dispatching', updated_at = ?
    WHERE id = ? AND digest = ? AND status = 'admitted' AND revoked = 0 AND approved_until > ?`);
  const finish = db.prepare(`UPDATE life_queue_actions SET status = ?, updated_at = ?
    WHERE id = ? AND claim = ? AND status IN ('dispatching', 'unknown')`);
  const revokeAction = db.prepare(`UPDATE life_queue_actions SET revoked = 1, updated_at = ?,
    status = CASE WHEN status = 'admitted' THEN 'blocked' ELSE status END
    WHERE id = ? AND digest = ? AND status IN ('admitted', 'dispatching') AND revoked = 0`);
  const projection = db.prepare("SELECT source_version AS sourceVersion, digest FROM life_projection_receipts WHERE name = ?");
  const recordProjection = db.prepare(`INSERT INTO life_projection_receipts (name, source_version, digest) VALUES (?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET source_version = excluded.source_version, digest = excluded.digest`);
  let closed = false;

  function inspect() {
    const raw = readLifeFile(queuePath, maximumQueueBytes);
    return raw === null ? [] : parseQueue(raw, scrub);
  }

  function receipt(id) {
    const row = read.get(runIdSchema.parse(id));
    if (!row) return null;
    const at = now();
    const status = expiredDispatch(row, at) ? "unknown"
      : row.status === "admitted" && row.approvedUntil <= at ? "blocked" : row.status;
    return { id: row.id, digest: row.digest, expectedRevision: row.expectedRevision, status, at: row.updatedAt };
  }

  async function admit(input) {
    const { id, digest: expectedDigest, expectedRevision, evidence } = approvalSchema.parse(input);
    const current = inspect().find(row => row.id === id && row.digest === expectedDigest);
    if (!current) return { status: "stale" };
    if (calendarActions.includes(current.name) && typeof dispatchCalendar !== "function") return { status: "unavailable" };
    const binding = { id, digest: expectedDigest, expectedRevision, name: current.name, args: current.args };
    const approved = typeof verifyAdmission === "function" && await verifyAdmission(structuredClone(binding), evidence);
    if (closed || approved !== true) return { status: "blocked" };
    if (!inspect().some(row => row.id === id && row.digest === expectedDigest)) return { status: "stale" };
    const known = receipt(id);
    if (known) return known.digest === expectedDigest && known.expectedRevision === expectedRevision ? known : { status: "stale" };
    const at = now();
    approve.run(id, expectedDigest, expectedRevision, at + admissionLifetime, at, retentionLimit);
    const saved = receipt(id);
    if (!saved) return { status: "unavailable" };
    return saved.digest === expectedDigest && saved.expectedRevision === expectedRevision ? saved : { status: "stale" };
  }

  function revoke({ id, digest: expectedDigest }) {
    const result = revokeAction.run(now(), runIdSchema.parse(id), digestSchema.parse(expectedDigest));
    return result.changes === 1;
  }

  async function drain({ signal } = {}) {
    if (closed || signal?.aborted) return [];
    const visible = new Map(inspect().map(row => [row.id, row]));
    const at = now();
    expire.run(at, at);
    expireClaims.run(at, at);
    const completed = [];
    // Remove authority for missing or edited rows, independent of order in the editable file.
    for (const { id, digest } of pending.all()) {
      if (visible.get(id)?.digest !== digest) rejectStale.run(now(), id, digest);
    }
    for (const row of visible.values()) {
      if (closed || signal?.aborted) break;
      const bound = read.get(row.id);
      if (bound?.status !== "admitted" || bound.digest !== row.digest) continue;
      const current = inspect().some(entry => entry.id === row.id && entry.digest === row.digest);
      if (!current) {
        rejectStale.run(now(), row.id, row.digest);
        continue;
      }
      const claim = randomUUID();
      const when = now();
      if (claimAction.run(claim, when, row.id, row.digest, when).changes !== 1) continue;
      const canProceed = () => {
        const latest = read.get(row.id);
        return !closed && !signal?.aborted && latest?.claim === claim && latest.status === "dispatching" &&
          !latest.revoked && latest.approvedUntil > now() && inspect().some(entry => entry.id === row.id && entry.digest === row.digest);
      };
      let status = "blocked";
      try {
        if (canProceed()) {
          const request = { name: row.name, args: row.args, expectedRevision: bound.expectedRevision };
          let result;
          if (taskActions.includes(row.name)) {
            result = await serializeOwnerState({ ...request, canProceed });
          } else if (typeof dispatchCalendar === "function") {
            const currentRevision = await readOwnerRevision(signal);
            if (currentRevision !== bound.expectedRevision) result = { status: "stale" };
            else if (!canProceed()) result = { status: "blocked" };
            else result = await dispatchCalendar({ ...request, operationId: row.id, digest: row.digest, signal,
              async canProceed() {
                if (!canProceed()) return false;
                try {
                  return await readOwnerRevision(signal) === bound.expectedRevision && canProceed();
                } catch { return false; }
              },
            });
          } else result = { status: "blocked" };
          status = settled.has(result?.status) ? result.status : "unknown";
        }
      } catch {
        // The owner may have committed before the response failed. Never replay this ID.
        status = "unknown";
      }
      finish.run(status, now(), row.id, claim);
      completed.push(receipt(row.id));
    }
    return completed;
  }

  function publishProjection(name, sourceVersion, body, write) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const previous = projection.get(name);
      const fresh = !previous || previous.sourceVersion <= sourceVersion;
      if (fresh) {
        write();
        recordProjection.run(name, sourceVersion, digest(body));
      }
      db.exec("COMMIT");
      return fresh;
    } catch (error) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw error;
    }
  }

  return {
    inspect, admit, revoke, drain, receipt, publishProjection,
    projectionMatches: (name, body) => projection.get(name)?.digest === digest(body),
    close() { if (!closed) { closed = true; db.close(); } },
  };
}
