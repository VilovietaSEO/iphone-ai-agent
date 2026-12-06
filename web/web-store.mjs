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
      CREATE TABLE IF NOT EXISTS push_devices (
        endpoint TEXT PRIMARY KEY, session TEXT NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE,
        subscription TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS push_outbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT, endpoint TEXT NOT NULL REFERENCES push_devices(endpoint) ON DELETE CASCADE,
        ready_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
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
  try {
    transaction(() => {
      const add = (table, column, definition) => {
        if (!db.prepare(`PRAGMA table_info(${table})`).all().some(field => field.name === column)) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
        }
      };
      add("jobs", "media_kind", "TEXT");
      add("jobs", "media_data", "BLOB");
      add("jobs", "media_hash", "TEXT");
      add("reminders", "revision", "INTEGER NOT NULL DEFAULT 0");
      add("timeline", "reminder_id", "TEXT");
      add("timeline", "reminder_revision", "INTEGER");
      add("push_outbox", "reminder_id", "TEXT");
    });
  } catch (error) {
    db.close();
    throw error;
  }
  const rowOwner = () => db.prepare("SELECT issuer, subject FROM owner WHERE slot = 1").get();
  const authEpoch = () => db.prepare("SELECT value FROM auth_epoch WHERE slot = 1").get().value;
  const pending = () => db.prepare("SELECT count(*) AS total FROM jobs WHERE done = 0").get().total;
  const append = (role, text, at = now()) => {
    db.prepare("INSERT INTO timeline (role, text, at) VALUES (?, ?, ?)").run(role, text, at);
  };
  const newPairing = () => {
    const code = token(18);
    db.prepare("INSERT OR REPLACE INTO pairing VALUES (1, ?, ?)").run(hash(code), now() + flowLifetime);
    return code;
  };
  const revoke = () => db.exec("UPDATE auth_epoch SET value = value + 1; DELETE FROM sessions; DELETE FROM flows");
  const reminderTimeValid = (dueAt, at = now()) => dueAt > at && dueAt <= at + 366 * 24 * 60 * 60 * 1000;
  const cancelReminder = db.prepare("UPDATE reminders SET delivered = 2, revision = revision + 1 WHERE id = ?");
  const rescheduleReminder = db.prepare("UPDATE reminders SET text = ?, due_at = ?, delivered = 0, revision = revision + 1 WHERE id = ?");

  return {
    id: db.prepare("SELECT id FROM installation WHERE slot = 1").get().id,
    close: () => db.close(),
    hasOwner: () => Boolean(rowOwner()),
    createPairing() {
      return transaction(() => {
        if (rowOwner()) return null;
        return newPairing();
      });
    },
    revokeAll: () => transaction(revoke),
    recoverOwner({ archive }) {
      return transaction(() => {
        if (!rowOwner()) return null;
        let archived;
        if (archive) {
          archived = "archive_" + randomUUID().replaceAll("-", "");
          for (const table of ["timeline", "jobs", "reminders"]) {
            db.exec(`CREATE TABLE ${archived}_${table} AS SELECT * FROM ${table}; DELETE FROM ${table}`);
          }
        }
        revoke();
        db.exec("DELETE FROM owner");
        return { code: newPairing(), archived };
      });
    },
    beginFlow({ state, nonce, verifier }, code, provider = "google") {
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
          hash(handle), now() + flowLifetime, JSON.stringify({ state, nonce, verifier, provider, pairingDigest, epoch: authEpoch() }),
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
    enqueue(requestKey, text, media) {
      return transaction(() => {
        const mediaHash = media ? hash(media.bytes) : null;
        const existing = db.prepare("SELECT id, text, media_hash, media_kind FROM jobs WHERE request_key = ?").get(requestKey);
        if (existing) return existing.text === text && existing.media_hash === mediaHash &&
          existing.media_kind === (media?.kind ?? null) ? { id: existing.id } : { conflict: true };
        if (pending() >= 8) return { full: true };
        const { lastInsertRowid: id } = db.prepare(
          "INSERT INTO jobs (request_key, text, media_kind, media_data, media_hash) VALUES (?, ?, ?, ?, ?)",
        ).run(requestKey, text, media?.kind ?? null, media?.bytes ?? null, mediaHash);
        append("user", media ? [media.kind === "photo" ? "Photo" : "Voice note", text].filter(Boolean).join(" · ") : text);
        return { id };
      });
    },
    nextJob: () => db.prepare("SELECT id, text, staged, media_kind AS mediaKind, media_data AS mediaData FROM jobs WHERE done = 0 ORDER BY id LIMIT 1").get(),
    jobPending: id => Boolean(db.prepare("SELECT id FROM jobs WHERE id = ? AND done = 0").get(id)),
    stage(id, text) {
      const result = db.prepare("UPDATE jobs SET staged = ? WHERE id = ? AND done = 0").run(text, id);
      if (result.changes !== 1) throw new Error("Web reply could not be staged.");
    },
    finish(id) {
      transaction(() => {
        const job = db.prepare("SELECT staged, done FROM jobs WHERE id = ?").get(id);
        if (!job || job.done) return;
        if (!job?.staged) throw new Error("The committed web reply is missing.");
        append("assistant", job.staged);
        db.prepare("UPDATE jobs SET done = 1, media_data = NULL WHERE id = ?").run(id);
      });
    },
    history() {
      return db.prepare(`SELECT CASE media_kind WHEN 'photo' THEN 'Photo · ' || text WHEN 'voice' THEN 'Voice note · ' || text
        ELSE text END AS user, staged AS assistant FROM jobs WHERE done = 1 ORDER BY id DESC LIMIT 8`)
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
        if (!reminderTimeValid(dueAt)) return { invalid: true };
        if (db.prepare("SELECT count(*) AS total FROM reminders WHERE delivered = 0").get().total >= 24) return { full: true };
        db.prepare("INSERT INTO reminders (id, text, due_at) VALUES (?, ?, ?)").run(id, text, dueAt);
        return { id };
      });
    },
    reminders: () => db.prepare("SELECT id, text, due_at AS dueAt, revision FROM reminders WHERE delivered = 0 ORDER BY due_at").all(),
    changeReminder(id, { action, revision, text, dueAt }) {
      return transaction(() => {
        const saved = db.prepare("SELECT text, due_at, delivered, revision FROM reminders WHERE id = ?").get(id);
        if (!saved || saved.delivered === 2) return { missing: true };
        if (saved.revision !== revision) return { conflict: true };
        if (saved.delivered && action !== "snooze") return { conflict: true };
        if (action === "cancel") cancelReminder.run(id);
        else {
          const time = now();
          if (action === "snooze") dueAt = Math.max(time, saved.due_at) + 10 * 60_000;
          if (!reminderTimeValid(dueAt, time)) return { invalid: true };
          if (saved.delivered && db.prepare("SELECT count(*) AS total FROM reminders WHERE delivered = 0").get().total >= 24) {
            return { full: true };
          }
          rescheduleReminder.run(text ?? saved.text, dueAt, id);
        }
        db.prepare("DELETE FROM push_outbox WHERE reminder_id = ?").run(id);
        return { id };
      });
    },
    deliverReminders({ push = false } = {}) {
      transaction(() => {
        const time = now();
        const due = db.prepare("SELECT id, text, revision FROM reminders WHERE delivered = 0 AND due_at <= ? ORDER BY due_at").all(time);
        if (!due.length) return;
        db.prepare("UPDATE reminders SET delivered = 1, revision = revision + 1 WHERE delivered = 0 AND due_at <= ?").run(time);
        const entry = db.prepare("INSERT INTO timeline (role, text, at, reminder_id, reminder_revision) VALUES ('reminder', ?, ?, ?, ?)");
        const enqueuePush = db.prepare(`INSERT INTO push_outbox (endpoint, ready_at, reminder_id)
          SELECT push_devices.endpoint, ?, ? FROM push_devices JOIN sessions ON sessions.digest = push_devices.session WHERE sessions.expires > ?`);
        for (const item of due) {
          entry.run(item.text, time, item.id, item.revision + 1);
          if (push) enqueuePush.run(time, item.id, time);
        }
      });
    },
    subscribePush(handle, subscription) {
      return transaction(() => {
        const session = hash(handle);
        db.prepare("DELETE FROM sessions WHERE expires <= ?").run(now());
        if (!db.prepare("SELECT digest FROM sessions WHERE digest = ?").get(session)) return { unauthorized: true };
        if (!db.prepare("SELECT endpoint FROM push_devices WHERE endpoint = ?").get(subscription.endpoint) &&
            db.prepare("SELECT count(*) AS total FROM push_devices").get().total >= 8) return { full: true };
        db.prepare(`INSERT INTO push_devices VALUES (?, ?, ?) ON CONFLICT (endpoint)
          DO UPDATE SET session = excluded.session, subscription = excluded.subscription`)
          .run(subscription.endpoint, session, JSON.stringify(subscription));
        return { subscribed: true };
      });
    },
    unsubscribePush: (handle, endpoint) => db.prepare("DELETE FROM push_devices WHERE session = ? AND endpoint = ?").run(hash(handle), endpoint),
    pushRegistered: (handle, endpoint) => Boolean(db.prepare("SELECT 1 FROM push_devices WHERE session = ? AND endpoint = ?").get(hash(handle), endpoint)),
    nextPush() {
      const item = db.prepare(`SELECT push_outbox.id, subscription, attempts FROM push_outbox
        JOIN push_devices USING (endpoint) JOIN sessions ON sessions.digest = push_devices.session
        WHERE ready_at <= ? AND sessions.expires > ? ORDER BY push_outbox.id LIMIT 1`).get(now(), now());
      if (item) return { ...item, subscription: JSON.parse(item.subscription) };
    },
    settlePush({ id, attempts, subscription }, outcome) {
      if (outcome === "gone") db.prepare("DELETE FROM push_devices WHERE endpoint = ? AND subscription = ?")
        .run(subscription.endpoint, JSON.stringify(subscription));
      if (outcome === "retry" && attempts < 2) {
        db.prepare("UPDATE push_outbox SET attempts = attempts + 1, ready_at = ? WHERE id = ?")
          .run(now() + (attempts + 1) * 60_000, id);
      } else db.prepare("DELETE FROM push_outbox WHERE id = ?").run(id);
    },
  };
}
