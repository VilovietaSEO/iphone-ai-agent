import { chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const schemaVersion = 1;

const schema = [
  "create table if not exists notes(path text primary key, content text not null, revision integer not null check (revision > 0), updated_at integer not null)",
  "create table if not exists outbox(path text primary key, queued_revision integer not null, queued_at integer not null, attempts integer not null default 0)",
  "create table if not exists replica_state(path text primary key, replica_revision integer not null)",
];

export function openMemoryDatabase({ file }) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  chmodSync(dirname(file), 0o700);
  const database = new DatabaseSync(file);
  chmodSync(file, 0o600);
  database.exec("PRAGMA journal_mode = WAL");
  database.exec("PRAGMA synchronous = NORMAL");
  database.exec("PRAGMA busy_timeout = 5000");
  const { user_version: found } = database.prepare("PRAGMA user_version").get();
  if (found > schemaVersion) {
    database.close();
    throw new Error("This memory database was made by a newer version.");
  }
  if (found < schemaVersion) {
    for (const statement of schema) database.exec(statement);
    database.exec(`PRAGMA user_version = ${schemaVersion}`);
  }
  return database;
}
