import { createHash, randomBytes, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createSharedFileCleanup } from "./shared-file-cleanup.mjs";
import { verifyExpenseSplitterFile } from "../imessage/expense-splitter.mjs";

export const maxShareBytes = 128_000;
export const tokenPattern = /^[A-Za-z0-9_-]{43}$/u;
export const shareDigest = text => createHash("sha256").update(text).digest("hex");
const version = 3;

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

const messagesSchema = `
  CREATE TABLE message_file_grants (
    grant_id TEXT PRIMARY KEY REFERENCES file_grants(grant_id) ON DELETE CASCADE,
    chat_id INTEGER NOT NULL CHECK(chat_id > 0),
    file_name TEXT NOT NULL CHECK(length(file_name) BETWEEN 6 AND 70)
  ) STRICT;
  CREATE INDEX message_file_grants_chat_name_idx ON message_file_grants(chat_id, file_name, grant_id);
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
    if (![0, 1, 2, version].includes(current)) throw new Error("Unsupported private Files database version.");
    if (current === 0) db.exec(schema);
    if (current < 2) db.exec(messagesSchema);
    if (current < 3) db.exec("CREATE INDEX file_grants_file_idx ON file_grants(file_id, grant_id)");
    if (current < version) db.exec(`PRAGMA user_version = ${version}`);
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
    let readVersion = version;
    if (readOnly) {
      readVersion = db.prepare("PRAGMA user_version").get().user_version;
      if (![1, 2, version].includes(readVersion)) throw new Error("Initialize private Files before starting the share listener.");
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
    const cleanup = createSharedFileCleanup(db, { readVersion, readOnly, digest: shareDigest });
    const reader = {
      cleanup,
      close: () => db.close(),
      guestRead: token => typeof token === "string" && tokenPattern.test(token)
        ? verified(selectGrant.get(shareDigest(token), now())) : undefined,
      ownerRead: fileId => verified(selectFile.get(fileId)),
    };
    if (readVersion === 1) return { ...reader, linksForChat: () => ({ links: [], hasMore: false }), grantForChat: () => undefined };
    const listSql = nameClause => `
      SELECT g.grant_id AS grantId, m.file_name AS fileName, g.expires_at AS expiresAt
      FROM message_file_grants m JOIN file_grants g ON g.grant_id = m.grant_id
      WHERE m.chat_id = ? AND g.revoked_at IS NULL AND g.expires_at > ?
        ${nameClause}
      ORDER BY m.file_name, m.grant_id LIMIT 26
    `;
    const sharesForChat = db.prepare(listSql(""));
    const sharesForChatByName = db.prepare(listSql("AND m.file_name = ?"));
    const grantForChat = db.prepare(`
      SELECT g.grant_id AS grantId, m.file_name AS fileName, g.expires_at AS expiresAt, g.revoked_at AS revokedAt
      FROM message_file_grants m JOIN file_grants g ON g.grant_id = m.grant_id
      WHERE m.grant_id = ? AND m.chat_id = ?
    `);
    const owner = {
      ...reader,
      linksForChat(chatId, fileName = null) {
        const results = fileName === null ? sharesForChat.all(chatId, now()) : sharesForChatByName.all(chatId, now(), fileName);
        return { links: results.slice(0, 25), hasMore: results.length > 25 };
      },
      grantForChat: (grantId, chatId) => grantForChat.get(grantId, chatId),
    };
    if (readOnly) return owner;
    const addMessageGrant = db.prepare("INSERT INTO message_file_grants VALUES (?, ?, ?)");
    const addFile = db.prepare("INSERT INTO shared_files VALUES (?, ?, ?, ?)");
    const addGrant = db.prepare("INSERT INTO file_grants VALUES (?, ?, ?, ?, ?, NULL)");
    const dropMessageGrant = db.prepare(`
      UPDATE file_grants SET revoked_at = max(created_at, ?)
      WHERE grant_id = ? AND revoked_at IS NULL AND expires_at > ?
        AND EXISTS (SELECT 1 FROM message_file_grants WHERE grant_id = file_grants.grant_id AND chat_id = ?)
    `);
    const dropGrant = db.prepare("UPDATE file_grants SET revoked_at = max(created_at, ?) WHERE grant_id = ? AND revoked_at IS NULL");
    return {
      ...owner,
      share(body, expiresAt, message) {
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
          if (message) addMessageGrant.run(grantId, message.chatId, message.fileName);
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
        return { fileId, grantId, token, expiresAt };
      },
      revokeForChat(grantId, chatId) {
        const at = now();
        return dropMessageGrant.run(at, grantId, at, chatId).changes === 1;
      },
      revoke: grantId => dropGrant.run(now(), grantId).changes === 1,
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
