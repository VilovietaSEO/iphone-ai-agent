import { createHash, randomBytes, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { verifyExpenseSplitterFile } from "../imessage/expense-splitter.mjs";

export const maxShareBytes = 128_000;
export const tokenPattern = /^[A-Za-z0-9_-]{43}$/u;
export const shareDigest = text => createHash("sha256").update(text).digest("hex");
const version = 1;

const schema = `
  CREATE TABLE shared_files (
    file_id TEXT PRIMARY KEY,
    body TEXT NOT NULL CHECK(length(CAST(body AS BLOB)) BETWEEN 1 AND 128000),
    body_digest TEXT NOT NULL CHECK(length(body_digest) = 64),
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE file_grants (
    grant_id TEXT PRIMARY KEY,
    file_id TEXT NOT NULL REFERENCES shared_files(file_id) ON DELETE RESTRICT,
    token_digest TEXT NOT NULL UNIQUE CHECK(length(token_digest) = 64),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL CHECK(expires_at > created_at),
    revoked_at INTEGER CHECK(revoked_at >= created_at)
  ) STRICT;
`;

function assertPrivate(stat, directory = false) {
  const rightType = directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1;
  if (!rightType || stat.uid !== process.getuid?.() || (stat.mode & 0o077)) {
    throw new Error("Private file sharing requires an owner-only store.");
  }
}

function initialize(db) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const { user_version: current } = db.prepare("PRAGMA user_version").get();
    if (current === 0) db.exec(`${schema} PRAGMA user_version = ${version}`);
    else if (current !== version) throw new Error("Unsupported private Files database version.");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function openShareStore({ dataDir, readOnly = false, now = Date.now }) {
  const directory = join(realpathSync(dataDir), "private-files");
  if (!readOnly) mkdirSync(directory, { mode: 0o700, recursive: true });
  assertPrivate(lstatSync(directory), true);
  const file = join(directory, "shares.sqlite3");
  const flags = readOnly ? constants.O_RDONLY : constants.O_RDWR | constants.O_CREAT;
  const fd = openSync(file, flags | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try { assertPrivate(fstatSync(fd)); } finally { closeSync(fd); }
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    const companion = lstatSync(file + suffix, { throwIfNoEntry: false });
    if (companion) assertPrivate(companion);
  }
  const db = new DatabaseSync(file, { readOnly, allowExtension: false });
  try {
    db.exec("PRAGMA busy_timeout = 1500; PRAGMA foreign_keys = ON");
    if (readOnly) {
      const { user_version: current } = db.prepare("PRAGMA user_version").get();
      if (current !== version) throw new Error("Initialize private Files before starting the share listener.");
    } else {
      db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON");
      initialize(db);
    }
    const selectGrant = db.prepare(`
      SELECT f.body, f.body_digest FROM file_grants g JOIN shared_files f ON f.file_id = g.file_id
      WHERE g.token_digest = ? AND g.revoked_at IS NULL AND g.expires_at > ?
    `);
    const verified = row => row && shareDigest(row.body) === row.body_digest ? row.body : undefined;
    const selectFile = db.prepare("SELECT body, body_digest FROM shared_files WHERE file_id = ?");
    const reader = {
      close: () => db.close(),
      guestRead: token => typeof token === "string" && tokenPattern.test(token)
        ? verified(selectGrant.get(shareDigest(token), now())) : undefined,
      ownerRead: fileId => verified(selectFile.get(fileId)),
    };
    if (readOnly) return reader;
    const addFile = db.prepare("INSERT INTO shared_files VALUES (?, ?, ?, ?)");
    const addGrant = db.prepare("INSERT INTO file_grants VALUES (?, ?, ?, ?, ?, NULL)");
    const dropGrant = db.prepare("UPDATE file_grants SET revoked_at = max(created_at, ?) WHERE grant_id = ? AND revoked_at IS NULL");
    return {
      ...reader,
      share(body, expiresAt) {
        if (typeof body !== "string" || Buffer.byteLength(body) > maxShareBytes) throw new Error("File is too large.");
        body = verifyExpenseSplitterFile(body);
        const createdAt = now();
        if (!Number.isSafeInteger(expiresAt) || expiresAt <= createdAt) throw new Error("Choose a future expiration.");
        const fileId = randomUUID();
        const grantId = randomUUID();
        const token = randomBytes(32).toString("base64url");
        db.exec("BEGIN IMMEDIATE");
        try {
          addFile.run(fileId, body, shareDigest(body), createdAt);
          addGrant.run(grantId, fileId, shareDigest(token), createdAt, expiresAt);
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
        return { fileId, grantId, token, expiresAt };
      },
      revoke: grantId => dropGrant.run(now(), grantId).changes === 1,
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
