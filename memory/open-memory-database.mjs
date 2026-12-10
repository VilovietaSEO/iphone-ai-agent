import { chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrateDurableMemory } from "../durable-memory/migrate-durable-memory.mjs";

const schemaVersion = 3;

const schema = [
  "create table if not exists notes(path text primary key, content text not null, revision integer not null check (revision > 0), updated_at integer not null)",
  "create table if not exists outbox(path text primary key, queued_revision integer not null, queued_at integer not null, attempts integer not null default 0)",
  "create table if not exists replica_state(path text primary key, replica_revision integer not null)",
];

export function openMemoryDatabase({ file }) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  chmodSync(dirname(file), 0o700);
  const database = new DatabaseSync(file);
  try {
    chmodSync(file, 0o600);
    database.exec("PRAGMA busy_timeout = 5000");
    database.exec("PRAGMA journal_mode = WAL");
    database.exec("PRAGMA synchronous = NORMAL");
    database.exec("PRAGMA foreign_keys = ON");
    database.exec("PRAGMA secure_delete = ON");
    let { user_version: found } = database.prepare("PRAGMA user_version").get();
    if (found > schemaVersion) throw new Error("This memory database was made by a newer version.");
    if (found < schemaVersion) {
      database.exec("BEGIN IMMEDIATE");
      ({ user_version: found } = database.prepare("PRAGMA user_version").get());
      if (found > schemaVersion) throw new Error("This memory database was made by a newer version.");
      if (found < 1) for (const statement of schema) database.exec(statement);
      if (found < 2) migrateDurableMemory(database);
      if (found < 3) database.exec(`
        CREATE TABLE worker_goals (
          state_path TEXT NOT NULL REFERENCES notes(path) ON DELETE CASCADE,
          goal_id TEXT NOT NULL,
          position INTEGER NOT NULL CHECK (position >= 0),
          payload TEXT NOT NULL CHECK (json_valid(payload)),
          PRIMARY KEY (state_path, goal_id)
        ) STRICT;
        CREATE INDEX worker_goals_order ON worker_goals(state_path, position);
      `);
      database.exec(`PRAGMA user_version = ${schemaVersion}`);
      database.exec("COMMIT");
    }
    return database;
  } catch (error) {
    if (database.isTransaction) database.exec("ROLLBACK");
    database.close();
    throw error;
  }
}
