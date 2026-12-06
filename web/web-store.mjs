import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
const flowLifetime = 10 * 60 * 1000;
const limit = 80;
const hash = value => createHash("sha256").update(value).digest("hex");
const token = bytes => randomBytes(bytes).toString("base64url");
const sameHash = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function openWebStore(dataDir, now = Date.now) {
  const dir = join(dataDir, "web-app");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const file = join(dir, "web.sqlite");
  const db = new DatabaseSync(file);
  try {
    chmodSync(file, 0o600);
    db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS installation (slot INTEGER PRIMARY KEY CHECK (slot = 1), id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS auth_epoch (slot INTEGER PRIMARY KEY CHECK (slot = 1), value INTEGER NOT NULL);
      INSERT OR IGNORE INTO auth_epoch VALUES (1, 0);
      CREATE TABLE IF NOT EXISTS owner (slot INTEGER PRIMARY KEY CHECK (slot = 1), issuer TEXT NOT NULL, subject TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pairing (slot INTEGER PRIMARY KEY CHECK (slot = 1), digest TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS flows (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL, email TEXT);
      CREATE TABLE IF NOT EXISTS jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT, request_key TEXT NOT NULL UNIQUE, text TEXT NOT NULL,
        staged TEXT, done INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS pending_jobs ON jobs (id) WHERE done = 0;
      CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY, text TEXT NOT NULL, due_at INTEGER NOT NULL, delivered INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS pending_reminders ON reminders (due_at) WHERE delivered = 0;
      CREATE TABLE IF NOT EXISTS timeline (
        id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL
      );
    `);
    db.prepare("INSERT OR IGNORE INTO installation VALUES (1, ?)").run(randomUUID());
  } catch (error) {
    db.close();
    throw error;
  }

  const transaction = operation => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw error;
    }
  };
  const rowOwner = () => db.prepare("SELECT issuer, subject FROM owner WHERE slot = 1").get();
  const authEpoch = () => db.prepare("SELECT value FROM auth_epoch WHERE slot = 1").get().value;
  const pending = () => db.prepare("SELECT count(*) AS total FROM jobs WHERE done = 0").get().total;
  const append = (role, text, at = now()) => {
    db.prepare("INSERT INTO timeline (role, text, at) VALUES (?, ?, ?)").run(role, text, at);
  };

  return {
    id: db.prepare("SELECT id FROM installation WHERE slot = 1").get().id,
    close: () => db.close(),
    hasOwner: () => Boolean(rowOwner()),
    createPairing() {
      return transaction(() => {
        if (rowOwner()) return null;
        const code = token(18);
        db.prepare("INSERT OR REPLACE INTO pairing VALUES (1, ?, ?)").run(hash(code), now() + flowLifetime);
        return code;
      });
    },
    revokeAll: () => transaction(() => {
      db.exec("UPDATE auth_epoch SET value = value + 1; DELETE FROM sessions; DELETE FROM flows");
    }),
    beginFlow({ state, nonce, verifier }, code) {
      return transaction(() => {
        const pairingDigest = code ? hash(code) : null;
        if (!rowOwner()) {
          const invite = db.prepare("SELECT digest FROM pairing WHERE expires > ?").get(now());
          if (!sameHash(invite?.digest, pairingDigest)) return { error: "Enter the current setup code from the agent host." };
        }
        db.prepare("DELETE FROM flows WHERE expires <= ?").run(now());
        if (db.prepare("SELECT count(*) AS total FROM flows").get().total >= 64) {
          return { error: "Too many sign-in attempts. Please try again shortly." };
        }
        const handle = token(32);
        db.prepare("INSERT INTO flows VALUES (?, ?, ?)").run(
          hash(handle), now() + flowLifetime, JSON.stringify({ state, nonce, verifier, pairingDigest, epoch: authEpoch() }),
        );
        return { handle, lifetime: flowLifetime / 1000 };
      });
    },
    takeFlow(handle) {
      if (!handle) return null;
      const flow = db.prepare("DELETE FROM flows WHERE digest = ? RETURNING expires, payload").get(hash(handle));
      return flow?.expires > now() ? JSON.parse(flow.payload) : null;
    },
    createSession({ issuer, subject, email }, flow) {
      return transaction(() => {
        if (flow.epoch !== authEpoch()) return null;
        const current = rowOwner();
        if (current && (current.issuer !== issuer || current.subject !== subject)) return null;
        if (!current) {
          const invite = db.prepare("SELECT digest FROM pairing WHERE expires > ?").get(now());
          if (!sameHash(invite?.digest, flow.pairingDigest)) return null;
          db.prepare("INSERT INTO owner VALUES (1, ?, ?)").run(issuer, subject);
          db.exec("DELETE FROM pairing");
        }
        db.prepare("DELETE FROM sessions WHERE expires <= ?").run(now());
        const session = token(32);
        db.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(hash(session), now() + sessionLifetime, email?.slice(0, 254) ?? null);
        return { session, lifetime: sessionLifetime / 1000 };
      });
    },
    session(handle) {
      return handle ? db.prepare("SELECT email FROM sessions WHERE digest = ? AND expires > ?").get(hash(handle), now()) : null;
    },
    logout(handle) {
      if (handle) db.prepare("DELETE FROM sessions WHERE digest = ?").run(hash(handle));
    },
    enqueue(requestKey, text) {
      return transaction(() => {
        const existing = db.prepare("SELECT id, text FROM jobs WHERE request_key = ?").get(requestKey);
        if (existing) return existing.text === text ? { id: existing.id } : { conflict: true };
        if (pending() >= 8) return { full: true };
        const { lastInsertRowid: id } = db.prepare("INSERT INTO jobs (request_key, text) VALUES (?, ?)").run(requestKey, text);
        append("user", text);
        return { id };
      });
    },
    nextJob: () => db.prepare("SELECT id, text FROM jobs WHERE done = 0 ORDER BY id LIMIT 1").get(),
    stage(id, text) {
      const result = db.prepare("UPDATE jobs SET staged = ? WHERE id = ? AND done = 0").run(text, id);
      if (result.changes !== 1) throw new Error("Web reply could not be staged.");
    },
    finish(id) {
      transaction(() => {
        const job = db.prepare("SELECT staged, done FROM jobs WHERE id = ?").get(id);
        if (job?.done) return;
        if (!job?.staged) throw new Error("The committed web reply is missing.");
        append("assistant", job.staged);
        db.prepare("UPDATE jobs SET done = 1 WHERE id = ?").run(id);
      });
    },
    history() {
      return db.prepare("SELECT text AS user, staged AS assistant FROM jobs WHERE done = 1 ORDER BY id DESC LIMIT 8")
        .all().reverse().map(pair => ({ user: pair.user.slice(0, 2000), assistant: pair.assistant.slice(0, 1600) }));
    },
    timeline(after) {
      const entries = after === null
        ? db.prepare("SELECT * FROM timeline ORDER BY id DESC LIMIT ?").all(limit).reverse()
        : db.prepare("SELECT * FROM timeline WHERE id > ? ORDER BY id LIMIT ?").all(after, limit);
      return { entries, pending: pending() };
    },
    sendNotice: text => append("notice", text),
    addReminder(id, text, dueAt) {
      return transaction(() => {
        const existing = db.prepare("SELECT text, due_at FROM reminders WHERE id = ?").get(id);
        if (existing) return existing.text === text && existing.due_at === dueAt ? { id } : { conflict: true };
        const time = now();
        if (dueAt <= time || dueAt > time + 366 * 24 * 60 * 60 * 1000) return { invalid: true };
        if (db.prepare("SELECT count(*) AS total FROM reminders WHERE delivered = 0").get().total >= 24) return { full: true };
        db.prepare("INSERT INTO reminders (id, text, due_at) VALUES (?, ?, ?)").run(id, text, dueAt);
        return { id };
      });
    },
    reminders: () => db.prepare("SELECT id, text, due_at AS dueAt FROM reminders WHERE delivered = 0 ORDER BY due_at").all(),
    deliverReminders() {
      transaction(() => {
        const time = now();
        const due = db.prepare("SELECT text FROM reminders WHERE delivered = 0 AND due_at <= ? ORDER BY due_at").all(time);
        if (!due.length) return;
        db.prepare("UPDATE reminders SET delivered = 1 WHERE delivered = 0 AND due_at <= ?").run(time);
        for (const record of due) append("reminder", record.text, time);
      });
    },
  };
}
