import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { mock } from "node:test";
import { createReplicationLedger } from "./create-replication-ledger.mjs";
import { decideReplicaAction, replicaAction } from "./decide-replica-action.mjs";
import { flushOutbox } from "./flush-outbox.mjs";
import { reconcileWithReplica } from "./reconcile-with-replica.mjs";
import { chooseMemoryBackend } from "./choose-memory-backend.mjs";
import { createNullMcpClient } from "../adapters/create-null-mcp-client.mjs";
import { createReplicatedMemory } from "./create-replicated-memory.mjs";
import { listKnownMemoryPaths } from "./list-known-memory-paths.mjs";
import { restoreFailedMessage } from "./saved-notes.mjs";
import { readMemorySetting } from "./read-memory-setting.mjs";
import { createSqliteMemory } from "./create-sqlite-memory.mjs";
import { openMemoryDatabase } from "./open-memory-database.mjs";
import { runMemoryPortContract } from "./run-memory-port-contract.mjs";
import { validateMemoryPath } from "./validate-memory-path.mjs";
import { writeNoteExport } from "./write-note-export.mjs";
import { createPacketCleanupFence, packetCleanupPath } from "../packets/packet-cleanup-fence.mjs";

function createReferencePort({ honorsBaseRevision = true } = {}) {
  const notes = new Map();
  return {
    async call(name, args) {
      const found = notes.get(args.path);
      if (name === "memory_get") return found ? { ok: true, note: { path: `${args.path}.md`, ...found } } : { ok: false, error: "note not found" };
      if (name !== "memory_put") throw new Error(`unexpected tool ${name}`);
      if (honorsBaseRevision && found && args.baseRevision !== undefined && args.baseRevision !== found.revision) return { ok: false, conflict: true };
      const revision = (found?.revision ?? 0) + 1;
      notes.set(args.path, { content: args.content, revision });
      return { ok: true, note: { path: `${args.path}.md`, revision } };
    },
  };
}

runMemoryPortContract({ test, assert, createPort: createReferencePort });

const collectContract = createPort => {
  const collected = [];
  runMemoryPortContract({ test: (name, run) => collected.push({ name, run }), assert, createPort });
  return collected;
};

test("the contract runner registers exactly seven tests", () => {
  assert.equal(collectContract(createReferencePort).length, 7);
});

test("a port that ignores baseRevision fails the stale-revision test and only that one", async () => {
  const failed = [];
  for (const { name, run } of collectContract(() => createReferencePort({ honorsBaseRevision: false }))) {
    await run().catch(() => failed.push(name));
  }
  assert.equal(failed.length, 1);
  assert.match(failed[0], /old revision is a conflict/);
});

const temporaryDatabase = () => {
  const directory = mkdtempSync(join(tmpdir(), "memory-test-"));
  return { directory, file: join(directory, "memory", "memory.db") };
};

const createSqlitePort = options => {
  const { file } = temporaryDatabase();
  return createSqliteMemory({ database: openMemoryDatabase({ file }), ...options });
};

runMemoryPortContract({ test, assert, createPort: () => createSqlitePort() });

test("sqlite memory: an invalid path is refused, including a parent segment", async () => {
  const port = createSqlitePort();
  for (const path of ["../escape", "a/../b", "a b", "", "a//b", "x/".repeat(7)]) {
    assert.deepEqual(await port.call("memory_put", { path, content: "x" }), { ok: false, error: "invalid path" });
  }
  assert.deepEqual(validateMemoryPath("executive-text/standing/soul"), { ok: true });
});

test("sqlite memory: the database is in WAL mode, at version 3, with file mode 600", () => {
  const { file } = temporaryDatabase();
  const database = openMemoryDatabase({ file });
  assert.equal(database.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  assert.equal(database.prepare("PRAGMA user_version").get().user_version, 3);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(dirname(file)).mode & 0o777, 0o700);
  database.exec("PRAGMA user_version = 4");
  database.close();
  assert.throws(() => openMemoryDatabase({ file }), /newer version/);
});

test("version 1 upgrades to version 3 without losing notes or replication state", t => {
  const { directory, file } = temporaryDatabase();
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  mkdirSync(dirname(file), { recursive: true });
  const v1 = new DatabaseSync(file);
  v1.exec(`
    create table notes(path text primary key, content text not null, revision integer not null, updated_at integer not null);
    create table outbox(path text primary key, queued_revision integer not null, queued_at integer not null, attempts integer not null default 0);
    create table replica_state(path text primary key, replica_revision integer not null);
    insert into notes values ('n/keep', 'Keep this note', 4, 101);
    insert into outbox values ('n/keep', 4, 101, 1);
    insert into replica_state values ('n/keep', 3);
    pragma user_version = 1;
  `);
  v1.close();
  const upgraded = openMemoryDatabase({ file });
  try {
    assert.equal(upgraded.prepare("pragma user_version").get().user_version, 3);
    assert.equal(upgraded.prepare("select content from notes where path = 'n/keep'").get().content, "Keep this note");
    assert.equal(upgraded.prepare("select queued_revision from outbox").get().queued_revision, 4);
    assert.equal(upgraded.prepare("select replica_revision from replica_state").get().replica_revision, 3);
    assert.equal(upgraded.prepare("select count(*) as count from durable_facts").get().count, 0);
  } finally {
    upgraded.close();
  }
});

test("sqlite memory: a row that fails its schema is reported as unreadable", async () => {
  const { file } = temporaryDatabase();
  const database = openMemoryDatabase({ file });
  database.exec("insert into notes(path, content, revision, updated_at) values ('bad/row', 'x', 1, 1)");
  database.exec("PRAGMA ignore_check_constraints = 1");
  database.exec("update notes set revision = 0 where path = 'bad/row'");
  const port = createSqliteMemory({ database });
  assert.deepEqual(await port.call("memory_get", { path: "bad/row" }), { ok: false, error: "memory row unreadable" });
});

test("sqlite memory: content over the limit is refused", async () => {
  const port = createSqlitePort();
  const result = await port.call("memory_put", { path: "big/note", content: "a".repeat(200_001) });
  assert.deepEqual(result, { ok: false, error: "note too large" });
  assert.deepEqual(await port.call("memory_get", { path: "big/note" }), { ok: false, error: "note not found" });
});

test("sqlite memory: two connections to the same file see each other's committed writes", async () => {
  const { file } = temporaryDatabase();
  const first = createSqliteMemory({ database: openMemoryDatabase({ file }) });
  const second = createSqliteMemory({ database: openMemoryDatabase({ file }) });
  await first.call("memory_put", { path: "shared/note", content: "from first" });
  assert.equal((await second.call("memory_get", { path: "shared/note" })).note.content, "from first");
  await second.call("memory_put", { path: "shared/note", content: "from second", baseRevision: 1 });
  assert.equal((await first.call("memory_get", { path: "shared/note" })).note.revision, 2);
});

test("sqlite memory: afterWrite runs once per successful put and not on a conflict", async () => {
  const written = [];
  const port = createSqlitePort({ afterWrite: entry => written.push(entry) });
  await port.call("memory_put", { path: "hook/note", content: "one" });
  await port.call("memory_put", { path: "hook/note", content: "two", baseRevision: 1 });
  await port.call("memory_put", { path: "hook/note", content: "three", baseRevision: 1 });
  assert.deepEqual(written, [
    { path: "hook/note", content: "one", revision: 1 },
    { path: "hook/note", content: "two", revision: 2 },
  ]);
});

test("sqlite memory: a throwing afterWrite does not fail the put", async () => {
  const lines = [];
  const port = createSqlitePort({ afterWrite: () => { throw new Error("disk full"); }, log: line => lines.push(line) });
  const result = await port.call("memory_put", { path: "hook/throws", content: "kept" });
  assert.equal(result.ok, true);
  assert.equal((await port.call("memory_get", { path: "hook/throws" })).note.content, "kept");
  assert.equal(lines.some(line => line.includes("kept")), false);
});

const until = async condition => {
  for (let attempt = 0; attempt < 200 && !condition(); attempt += 1) await new Promise(resolve => setTimeout(resolve, 10));
};

test("note export: the file holds the exact bytes of the note", async () => {
  const dir = join(mkdtempSync(join(tmpdir(), "memory-export-")), "export");
  const content = "# SOUL\n\n- é — “quoted”\n";
  const port = createSqlitePort({ afterWrite: entry => writeNoteExport({ dir, ...entry }) });
  await port.call("memory_put", { path: "executive-text/standing/soul", content });
  await until(() => existsSync(join(dir, "executive-text/standing/soul.md")));
  assert.equal(readFileSync(join(dir, "executive-text/standing/soul.md"), "utf8"), content);
});

test("note export: a failing write is logged and does not fail the put", async () => {
  const blocker = join(mkdtempSync(join(tmpdir(), "memory-export-")), "blocked");
  writeFileSync(blocker, "a file where a folder should be");
  const lines = [];
  const port = createSqlitePort({ afterWrite: entry => writeNoteExport({ dir: blocker, ...entry }), log: line => lines.push(line) });
  const result = await port.call("memory_put", { path: "executive-text/standing/soul", content: "private words" });
  await until(() => lines.some(line => line.includes("after-write step failed")));
  assert.equal(result.ok, true);
  assert.equal(lines.some(line => line.includes("after-write step failed")), true);
  assert.equal(lines.some(line => line.includes("private words")), false);
});

test("note export: the file has mode 600 and its folders mode 700", async () => {
  const dir = join(mkdtempSync(join(tmpdir(), "memory-export-")), "export");
  const port = createSqlitePort({ afterWrite: entry => writeNoteExport({ dir, ...entry }) });
  await port.call("memory_put", { path: "executive-text/owner-context-v1", content: "x" });
  await until(() => existsSync(join(dir, "executive-text/owner-context-v1.md")));
  assert.equal(statSync(join(dir, "executive-text/owner-context-v1.md")).mode & 0o777, 0o600);
  assert.equal(statSync(join(dir, "executive-text")).mode & 0o777, 0o700);
});

test("replication ledger: a second enqueue of a path leaves one row with the newer revision", () => {
  const ledger = createReplicationLedger({ database: openMemoryDatabase({ file: temporaryDatabase().file }) });
  ledger.enqueue("a/note", 1);
  ledger.enqueue("a/note", 2);
  assert.deepEqual(ledger.pending().map(({ path, queuedRevision }) => ({ path, queuedRevision })), [{ path: "a/note", queuedRevision: 2 }]);
});

test("replication ledger: acknowledging an older queued revision keeps the newer row and records the replica revision", () => {
  const ledger = createReplicationLedger({ database: openMemoryDatabase({ file: temporaryDatabase().file }) });
  ledger.enqueue("a/note", 1);
  ledger.enqueue("a/note", 2);
  ledger.acknowledge("a/note", 1, 7);
  assert.equal(ledger.pending().length, 1);
  assert.equal(ledger.replicaRevisionOf("a/note"), 7);
  ledger.acknowledge("a/note", 2, 8);
  assert.equal(ledger.pending().length, 0);
  assert.equal(ledger.replicaRevisionOf("a/missing"), undefined);
});

test("replication ledger: known paths list every path in the replica state and the outbox", () => {
  const ledger = createReplicationLedger({ database: openMemoryDatabase({ file: temporaryDatabase().file }) });
  ledger.recordReplicaRevision("b/recorded", 3);
  ledger.enqueue("a/queued", 1);
  ledger.noteAttempt("a/queued", 1);
  assert.deepEqual(ledger.knownPaths(), ["a/queued", "b/recorded"]);
  assert.equal(ledger.pending()[0].attempts, 1);
});

test("replication ledger: the ledger survives closing and reopening the database", () => {
  const { file } = temporaryDatabase();
  const first = openMemoryDatabase({ file });
  const ledger = createReplicationLedger({ database: first });
  ledger.enqueue("a/note", 4);
  ledger.recordReplicaRevision("a/other", 9);
  first.close();
  const reopened = createReplicationLedger({ database: openMemoryDatabase({ file }) });
  assert.equal(reopened.pending()[0].queuedRevision, 4);
  assert.equal(reopened.replicaRevisionOf("a/other"), 9);
});

test("replica action: a note the replica lacks is pushed", () => {
  assert.equal(decideReplicaAction({ localExists: true, pending: false, replicaRevision: undefined, recordedReplicaRevision: undefined }), replicaAction.push);
});

test("replica action: a pending note whose replica revision is the recorded one is pushed", () => {
  assert.equal(decideReplicaAction({ localExists: true, pending: true, replicaRevision: 4, recordedReplicaRevision: 4 }), replicaAction.push);
});

test("replica action: a pending note whose replica revision changed means the local version wins", () => {
  assert.equal(decideReplicaAction({ localExists: true, pending: true, replicaRevision: 5, recordedReplicaRevision: 4 }), replicaAction.localWins);
});

test("replica action: a note that is not pending and changed in the replica is pulled", () => {
  assert.equal(decideReplicaAction({ localExists: true, pending: false, replicaRevision: 5, recordedReplicaRevision: 4 }), replicaAction.pull);
  assert.equal(decideReplicaAction({ localExists: true, pending: false, replicaRevision: 4, recordedReplicaRevision: 4 }), replicaAction.nothing);
});

test("replica action: a local note with no recorded replica revision is never overwritten by the replica", () => {
  assert.equal(decideReplicaAction({ localExists: true, pending: false, replicaRevision: 3, recordedReplicaRevision: undefined }), replicaAction.localWins);
  assert.equal(decideReplicaAction({ localExists: true, pending: true, replicaRevision: 3, recordedReplicaRevision: undefined }), replicaAction.localWins);
});

test("replica action: a note missing locally that the replica has is pulled", () => {
  assert.equal(decideReplicaAction({ localExists: false, pending: false, replicaRevision: 2, recordedReplicaRevision: undefined }), replicaAction.pull);
  assert.equal(decideReplicaAction({ localExists: false, pending: false, replicaRevision: undefined, recordedReplicaRevision: undefined }), replicaAction.nothing);
});

const createFlushFixture = replicaCall => {
  const database = openMemoryDatabase({ file: temporaryDatabase().file });
  const localMemory = createSqliteMemory({ database });
  const ledger = createReplicationLedger({ database });
  const calls = [];
  const replicaMemory = { call: async (name, args) => { calls.push({ name, args }); return replicaCall(name, args); } };
  const write = async (path, content) => {
    const result = await localMemory.call("memory_put", { path, content });
    ledger.enqueue(path, result.note.revision);
    return result;
  };
  const flush = () => flushOutbox({ localMemory, ledger, replicaMemory, vault: "Private" });
  return { calls, ledger, write, flush, localMemory };
};

test("flush outbox: a flush pushes with the recorded base revision and acknowledges", async () => {
  const fixture = createFlushFixture(async () => ({ ok: true, note: { path: "n/one.md", revision: 6 } }));
  fixture.ledger.recordReplicaRevision("n/one", 5);
  await fixture.write("n/one", "text");
  assert.deepEqual(await fixture.flush(), { pushed: 1, remaining: 0 });
  assert.deepEqual(fixture.calls[0].args, { vault: "Private", path: "n/one", content: "text", baseRevision: 5 });
  assert.equal(fixture.ledger.replicaRevisionOf("n/one"), 6);
});

test("flush outbox: a note written again while its push is in flight stays queued", async () => {
  let fixture;
  fixture = createFlushFixture(async () => {
    await fixture.write("n/busy", "newer");
    return { ok: true, note: { path: "n/busy.md", revision: 1 } };
  });
  await fixture.write("n/busy", "older");
  assert.deepEqual(await fixture.flush(), { pushed: 1, remaining: 1 });
  assert.equal(fixture.ledger.pending()[0].queuedRevision, 2);
});

test("flush outbox: a failure leaves the note queued and counts an attempt", async () => {
  const lines = [];
  const fixture = createFlushFixture(async () => { throw new Error("offline"); });
  await fixture.write("n/down", "private words");
  const result = await flushOutbox({ localMemory: fixture.localMemory, ledger: fixture.ledger, replicaMemory: { call: async () => { throw new Error("offline"); } }, vault: "Private", log: line => lines.push(line) });
  assert.deepEqual(result, { pushed: 0, remaining: 1 });
  assert.equal(fixture.ledger.pending()[0].attempts, 1);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].includes("private words"), false);
});

test("flush outbox: a failing note first in the queue does not block the note behind it", async () => {
  const fixture = createFlushFixture(async (name, args) => {
    if (args.path === "n/a-poison") throw new Error("offline");
    return { ok: true, note: { path: `${args.path}.md`, revision: 1 } };
  });
  await fixture.write("n/a-poison", "bad");
  await fixture.write("n/good", "fine");
  assert.deepEqual(await fixture.flush(), { pushed: 1, remaining: 1 });
  assert.deepEqual(fixture.ledger.pending().map(row => [row.path, row.attempts]), [["n/a-poison", 1]]);
  assert.equal(fixture.ledger.replicaRevisionOf("n/good"), 1);
});

test("flush outbox: a schema failure on one note does not block the note behind it", async () => {
  const fixture = createFlushFixture(async (name, args) => args.path === "n/a-poison"
    ? { nonsense: true }
    : { ok: true, note: { path: `${args.path}.md`, revision: 1 } });
  await fixture.write("n/a-poison", "bad");
  await fixture.write("n/good", "fine");
  assert.deepEqual(await fixture.flush(), { pushed: 1, remaining: 1 });
});

test("flush outbox: a failed note waits, doubling up to ten minutes, before it is tried again", async () => {
  const fixture = createFlushFixture(async () => { throw new Error("offline"); });
  await fixture.write("n/down", "text");
  const clock = { at: 1_000_000 };
  const nextTry = new Map();
  const flush = () => flushOutbox({ localMemory: fixture.localMemory, ledger: fixture.ledger, replicaMemory: { call: async (name, args) => { fixture.calls.push({ name, args }); throw new Error("offline"); } }, vault: "Private", now: () => clock.at, nextTry });
  const waitUntilTried = async () => {
    const before = fixture.calls.length;
    let waited = 0;
    while (fixture.calls.length === before) {
      await flush();
      if (fixture.calls.length === before) { clock.at += 1000; waited += 1000; }
    }
    return waited;
  };
  await flush();
  assert.equal(fixture.calls.length, 1);
  assert.equal(await waitUntilTried(), 30_000);
  assert.equal(await waitUntilTried(), 60_000);
  assert.equal(await waitUntilTried(), 120_000);
  for (let turn = 0; turn < 4; turn += 1) await waitUntilTried();
  assert.equal(await waitUntilTried(), 600_000);
});

test("flush outbox: a conflict keeps the vault text under conflicts, records its revision and the local version is pushed in the same flush", async () => {
  const vault = createReferencePort();
  await vault.call("memory_put", { path: "n/conflict", content: "vault edit" });
  const lines = [];
  const fixture = createFlushFixture((name, args) => vault.call(name, args));
  const conflictsDir = join(mkdtempSync(join(tmpdir(), "memory-conflicts-")), "conflicts");
  fixture.ledger.recordReplicaRevision("n/conflict", 0);
  await fixture.write("n/conflict", "local edit");
  const replicaMemory = { call: (name, args) => vault.call(name, args) };
  const result = await flushOutbox({ localMemory: fixture.localMemory, ledger: fixture.ledger, replicaMemory, vault: "Private", conflictsDir, log: line => lines.push(line) });
  assert.deepEqual(result, { pushed: 1, remaining: 0 });
  assert.equal((await vault.call("memory_get", { path: "n/conflict" })).note.content, "local edit");
  const [kept] = readdirSync(conflictsDir);
  assert.equal(readFileSync(join(conflictsDir, kept), "utf8"), "vault edit");
  assert.equal(fixture.ledger.replicaRevisionOf("n/conflict"), 2);
  assert.deepEqual(lines, ["1 note(s) changed in the vault and here; the local versions were kept."]);
});

test("flush outbox: a newer note supersedes a conflict retry before old text is written again", async () => {
  const vault = createReferencePort();
  await vault.call("memory_put", { path: "n/conflict", content: "older remote note" });
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  let held = false;
  const fixture = createFlushFixture((name, args) => vault.call(name, args));
  const conflictsDir = join(mkdtempSync(join(tmpdir(), "memory-conflicts-")), "conflicts");
  const flush = () => flushOutbox({ localMemory: fixture.localMemory, ledger: fixture.ledger,
    replicaMemory: { call: async (name, args) => {
      fixture.calls.push({ name, args });
      if (name === "memory_get" && !held) {
        held = true;
        const snapshot = await vault.call(name, args);
        entered.resolve();
        await release.promise;
        return snapshot;
      }
      return vault.call(name, args);
    } }, vault: "Private", conflictsDir });
  fixture.ledger.recordReplicaRevision("n/conflict", 0);
  await fixture.write("n/conflict", "superseded local note");
  const interrupted = flush();
  await entered.promise;
  await fixture.write("n/conflict", "corrected local note");
  release.resolve();
  assert.deepEqual(await interrupted, { pushed: 0, remaining: 1 });
  assert.equal(fixture.calls.filter(call => call.name === "memory_put").length, 1);
  assert.equal(existsSync(conflictsDir), false);
  assert.equal(fixture.ledger.pending()[0].queuedRevision, 2);
  assert.deepEqual(await flush(), { pushed: 1, remaining: 0 });
  assert.equal((await vault.call("memory_get", { path: "n/conflict" })).note.content, "corrected local note");
});

test("flush outbox: a committed note ahead of its queue entry is recovered before dispatch", async () => {
  const fixture = createFlushFixture(async () => ({ ok: true, note: { path: "n/busy.md", revision: 1 } }));
  await fixture.write("n/busy", "previous revision");
  await fixture.localMemory.call("memory_put", { path: "n/busy", content: "committed revision", baseRevision: 1 });
  assert.deepEqual(await fixture.flush(), { pushed: 0, remaining: 1 });
  assert.equal(fixture.ledger.queuedRevisionOf("n/busy"), 2);
  assert.equal(fixture.calls.length, 0);
  assert.deepEqual(await fixture.flush(), { pushed: 1, remaining: 0 });
  assert.equal(fixture.calls[0].args.content, "committed revision");
});

test("flush outbox: an older failed request cannot add attempts or cooldown to the next revision", async () => {
  let fixture;
  fixture = createFlushFixture(async () => {
    await fixture.write("n/busy", "corrected local note");
    throw new Error("transport failed");
  });
  await fixture.write("n/busy", "superseded local note");
  assert.deepEqual(await fixture.flush(), { pushed: 0, remaining: 1 });
  const [pending] = fixture.ledger.pending();
  assert.equal(pending.queuedRevision, 2);
  assert.equal(pending.attempts, 0);
  fixture.ledger.enqueue("n/busy", 1);
  assert.equal(fixture.ledger.pending()[0].queuedRevision, 2);
});

test("flush outbox: a conflict that cannot be resolved leaves the note queued", async () => {
  const fixture = createFlushFixture(async () => ({ ok: false, conflict: true }));
  await fixture.write("n/conflict", "text");
  const conflictsDir = join(mkdtempSync(join(tmpdir(), "memory-conflicts-")), "conflicts");
  const result = await flushOutbox({ localMemory: fixture.localMemory, ledger: fixture.ledger, replicaMemory: { call: async () => ({ ok: false, conflict: true }) }, vault: "Private", conflictsDir });
  assert.deepEqual(result, { pushed: 0, remaining: 1 });
  assert.equal(fixture.ledger.replicaRevisionOf("n/conflict"), undefined);
});

test("flush outbox: an empty outbox makes no replica call", async () => {
  const fixture = createFlushFixture(async () => ({ ok: true, note: { path: "x.md", revision: 1 } }));
  assert.deepEqual(await fixture.flush(), { pushed: 0, remaining: 0 });
  assert.equal(fixture.calls.length, 0);
});

test("flush outbox: a replica result with extra fields is accepted", async () => {
  const fixture = createFlushFixture(async () => ({ ok: true, conflict: false, extra: 1, note: { path: "n/extra.md", revision: 3, title: "t" } }));
  await fixture.write("n/extra", "text");
  assert.deepEqual(await fixture.flush(), { pushed: 1, remaining: 0 });
  assert.equal(fixture.ledger.replicaRevisionOf("n/extra"), 3);
});

const createReconcileFixture = () => {
  const database = openMemoryDatabase({ file: temporaryDatabase().file });
  const localMemory = createSqliteMemory({ database });
  const ledger = createReplicationLedger({ database });
  const replicaMemory = createReferencePort();
  const replicaCalls = [];
  const reachable = { value: true };
  const replica = { call: async (name, args) => {
    replicaCalls.push(name);
    if (!reachable.value) throw new Error("offline");
    return replicaMemory.call(name, args);
  } };
  const conflictsDir = join(mkdtempSync(join(tmpdir(), "memory-conflicts-")), "conflicts");
  const paths = ["n/one", "n/two", "n/three"];
  const reconcile = () => reconcileWithReplica({ localMemory, ledger, replicaMemory: replica, vault: "Private", paths, conflictsDir });
  return { localMemory, ledger, replicaMemory, reachable, replicaCalls, conflictsDir, reconcile };
};

const localText = async (fixture, path) => (await fixture.localMemory.call("memory_get", { path })).note?.content;

test("reconcile: an empty local database restores every known path the replica has", async () => {
  const fixture = createReconcileFixture();
  await fixture.replicaMemory.call("memory_put", { path: "n/one", content: "first" });
  await fixture.replicaMemory.call("memory_put", { path: "n/two", content: "second" });
  assert.deepEqual(await fixture.reconcile(), { reachable: true });
  assert.equal(await localText(fixture, "n/one"), "first");
  assert.equal(await localText(fixture, "n/two"), "second");
  assert.equal(await localText(fixture, "n/three"), undefined);
  assert.equal(fixture.ledger.replicaRevisionOf("n/one"), 1);
  assert.equal(fixture.ledger.pending().length, 0);
});

test("reconcile: a replica pull cannot overwrite a local note created after the absence check", async () => {
  const fixture = createReconcileFixture();
  await fixture.replicaMemory.call("memory_put", { path: "n/one", content: "old replica content" });
  const localMemory = { call: async (name, args) => {
    if (name === "memory_put" && args.path === "n/one") {
      const saved = await fixture.localMemory.call("memory_put", { path: args.path, content: "new local content", baseRevision: 0 });
      assert.equal(saved.ok, true);
      fixture.ledger.enqueue(args.path, saved.note.revision);
    }
    return fixture.localMemory.call(name, args);
  } };
  await reconcileWithReplica({ localMemory, ledger: fixture.ledger, replicaMemory: fixture.replicaMemory,
    vault: "Private", paths: ["n/one"], conflictsDir: fixture.conflictsDir });
  assert.equal(await localText(fixture, "n/one"), "new local content");
  assert.equal(fixture.ledger.replicaRevisionOf("n/one"), undefined);
  assert.equal(fixture.ledger.queuedRevisionOf("n/one"), 1);
});

test("reconcile: a replica changed behind our back with nothing pending is pulled", async () => {
  const fixture = createReconcileFixture();
  await fixture.replicaMemory.call("memory_put", { path: "n/one", content: "first" });
  await fixture.reconcile();
  await fixture.replicaMemory.call("memory_put", { path: "n/one", content: "edited in the vault", baseRevision: 1 });
  await fixture.reconcile();
  assert.equal(await localText(fixture, "n/one"), "edited in the vault");
  assert.equal(fixture.ledger.replicaRevisionOf("n/one"), 2);
});

test("reconcile: both changed keeps the local version and saves the replica's text under conflicts", async () => {
  const fixture = createReconcileFixture();
  await fixture.replicaMemory.call("memory_put", { path: "n/one", content: "first" });
  await fixture.reconcile();
  const local = await fixture.localMemory.call("memory_put", { path: "n/one", content: "local edit" });
  fixture.ledger.enqueue("n/one", local.note.revision);
  await fixture.replicaMemory.call("memory_put", { path: "n/one", content: "vault edit", baseRevision: 1 });
  await fixture.reconcile();
  assert.equal(await localText(fixture, "n/one"), "local edit");
  const [kept] = readdirSync(fixture.conflictsDir);
  assert.match(kept, /^n-one-.*\.md$/);
  assert.equal(readFileSync(join(fixture.conflictsDir, kept), "utf8"), "vault edit");
  assert.equal(fixture.ledger.replicaRevisionOf("n/one"), 2);
  assert.equal(fixture.ledger.pending().length, 1);
});

test("reconcile: a local-only edit with no recorded replica revision stays local and the vault text goes to conflicts", async () => {
  const fixture = createReconcileFixture();
  await fixture.replicaMemory.call("memory_put", { path: "n/one", content: "vault version" });
  await fixture.localMemory.call("memory_put", { path: "n/one", content: "LOCAL-ONLY EDIT" });
  await fixture.reconcile();
  assert.equal(await localText(fixture, "n/one"), "LOCAL-ONLY EDIT");
  const [kept] = readdirSync(fixture.conflictsDir);
  assert.equal(readFileSync(join(fixture.conflictsDir, kept), "utf8"), "vault version");
  assert.equal(fixture.ledger.replicaRevisionOf("n/one"), 1);
  assert.deepEqual(fixture.ledger.pending().map(row => row.path), ["n/one"]);
});

test("reconcile: a replica result with extra fields is accepted", async () => {
  const fixture = createReconcileFixture();
  await fixture.replicaMemory.call("memory_put", { path: "n/one", content: "first" });
  const original = fixture.replicaMemory.call.bind(fixture.replicaMemory);
  fixture.replicaMemory.call = async (name, args) => {
    const result = await original(name, args);
    return result.ok ? { ...result, conflict: false, extra: 1, note: { ...result.note, title: "t" } } : result;
  };
  assert.deepEqual(await fixture.reconcile(), { reachable: true });
  assert.equal(await localText(fixture, "n/one"), "first");
});

test("reconcile: an unreachable replica returns reachable false and changes nothing", async () => {
  const fixture = createReconcileFixture();
  await fixture.localMemory.call("memory_put", { path: "n/one", content: "local only" });
  fixture.reachable.value = false;
  assert.deepEqual(await fixture.reconcile(), { reachable: false });
  assert.equal(fixture.ledger.pending().length, 0);
  assert.deepEqual(fixture.ledger.knownPaths(), []);
  assert.equal((await fixture.localMemory.call("memory_get", { path: "n/one" })).note.revision, 1);
});

test("reconcile: a second reconcile makes no local write", async () => {
  const fixture = createReconcileFixture();
  await fixture.replicaMemory.call("memory_put", { path: "n/one", content: "first" });
  await fixture.localMemory.call("memory_put", { path: "n/two", content: "only here" });
  await fixture.reconcile();
  const revisions = async () => [await fixture.localMemory.call("memory_get", { path: "n/one" }), await fixture.localMemory.call("memory_get", { path: "n/two" })].map(result => result.note.revision);
  const before = await revisions();
  await fixture.reconcile();
  assert.deepEqual(await revisions(), before);
  assert.deepEqual(fixture.ledger.pending().map(row => row.path), ["n/two"]);
});

const createReplicatedFixture = (replicaPort, options = {}) => {
  const database = openMemoryDatabase({ file: temporaryDatabase().file });
  const localMemory = createSqliteMemory({ database });
  const ledger = createReplicationLedger({ database });
  const replicaCalls = [];
  const replicaMemory = { call: (name, args) => { replicaCalls.push(name); return replicaPort.call(name, args); } };
  const conflictsDir = join(mkdtempSync(join(tmpdir(), "memory-conflicts-")), "conflicts");
  const memory = createReplicatedMemory({ localMemory, ledger, replicaMemory, vault: "Private", paths: ["n/one"], conflictsDir, ...options });
  return { memory, ledger, replicaCalls };
};

runMemoryPortContract({ test, assert, createPort: () => createReplicatedFixture(createReferencePort()).memory });

const drain = async () => { for (let turn = 0; turn < 5; turn += 1) await new Promise(resolve => setImmediate(resolve)); };

test("replicated memory: startup skips a protected standing note restored from the cleanup record", async t => {
  const dataDir = mkdtempSync(join(tmpdir(), "memory-held-replica-"));
  const source = "user";
  const path = packetCleanupPath(source);
  const unrelated = packetCleanupPath("tools");
  const fence = createPacketCleanupFence(dataDir);
  await fence.write([{ name: source, stamp: "a".repeat(64), note: true, exported: false }]);
  const vault = createReferencePort();
  await vault.call("memory_put", { path, content: "older hosted note" });
  await vault.call("memory_put", { path: unrelated, content: "unrelated hosted note" });
  const observed = [];
  const mcp = { async call(name, args) { observed.push([name, args.path]); return vault.call(name, args); } };
  const { memoryPort, replicated, database } = chooseMemoryBackend({ backend: "auto", mcp, vault: "Private", dataDir,
    paths: [path, unrelated], heldPaths: (await fence.read()).map(({ name }) => packetCleanupPath(name)) });
  t.after(() => { replicated.stop(); database.close(); rmSync(dataDir, { recursive: true, force: true }); });
  await replicated.start();
  assert.deepEqual(observed, [["memory_get", unrelated]]);
  assert.equal((await memoryPort.call("memory_get", { path })).ok, false);
  assert.equal((await memoryPort.call("memory_get", { path: unrelated })).note.content, "unrelated hosted note");
  assert.equal(await replicated.verifyHeldNote(path, "cleaned note"), false);
  assert.equal(await replicated.verifyHeldNote(path, "older hosted note"), true);
});

test("replicated memory: holds drain a dispatched upload and preserve the corrected revision in the queue", async () => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const vault = createReferencePort();
  const path = "n/one";
  const { memory, ledger } = createReplicatedFixture({ async call(name, args) {
    if (name === "memory_put") {
      entered.resolve();
      await release.promise;
    }
    return vault.call(name, args);
  } });
  await memory.call("memory_put", { path, content: "first version" });
  const flushing = memory.flushNow();
  await entered.promise;
  const holding = memory.holdNotes([path]);
  await memory.call("memory_put", { path, content: "corrected note" });
  release.resolve();
  await Promise.all([flushing, holding]);
  await memory.flushNow();
  assert.equal(ledger.queuedRevisionOf(path), 2);
  assert.equal(await memory.verifyHeldNote(path, "corrected note"), false);
  await vault.call("memory_put", { path, content: "corrected note", baseRevision: 1 });
  assert.equal(await memory.verifyHeldNote(path, "corrected note"), true);
  memory.stop();
});

test("replicated memory: a put returns at once when the replica never answers", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { memory, replicaCalls } = createReplicatedFixture({ call: () => new Promise(() => {}) });
  const result = await memory.call("memory_put", { path: "n/one", content: "now" });
  assert.equal(result.ok, true);
  t.mock.timers.tick(2000);
  await drain();
  assert.equal(replicaCalls.length, 1);
  assert.equal((await memory.call("memory_get", { path: "n/one" })).note.content, "now");
  memory.stop();
});

test("replicated memory: a get never calls the replica", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { memory, replicaCalls } = createReplicatedFixture(createReferencePort());
  await memory.call("memory_get", { path: "n/one" });
  await memory.call("memory_put", { path: "n/one", content: "text" });
  await memory.call("memory_get", { path: "n/one" });
  assert.deepEqual(replicaCalls, []);
  memory.stop();
});

test("replicated memory: a put is pushed after the debounce and the queue drains after an outage", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const replica = createReferencePort();
  const outage = { down: false };
  const clock = { at: 0 };
  const { memory, ledger, replicaCalls } = createReplicatedFixture({
    call: (name, args) => outage.down ? Promise.reject(new Error("offline")) : replica.call(name, args),
  }, { now: () => clock.at });
  await memory.call("memory_put", { path: "n/one", content: "first" });
  t.mock.timers.tick(1999);
  await drain();
  assert.equal(replicaCalls.length, 0);
  t.mock.timers.tick(1);
  await drain();
  assert.equal((await replica.call("memory_get", { path: "n/one" })).note.content, "first");
  assert.equal(ledger.pending().length, 0);
  outage.down = true;
  await memory.call("memory_put", { path: "n/one", content: "second" });
  t.mock.timers.tick(2000);
  await drain();
  assert.equal(ledger.pending().length, 1);
  outage.down = false;
  clock.at += 60000;
  t.mock.timers.tick(60000);
  await drain();
  assert.equal((await replica.call("memory_get", { path: "n/one" })).note.content, "second");
  assert.equal(ledger.pending().length, 0);
  memory.stop();
});

test("replicated memory: nothing is pushed until a reconcile has read the path, and the first push carries the vault revision", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const vaultPort = createReferencePort();
  await vaultPort.call("memory_put", { path: "n/one", content: "vault version" });
  const outage = { down: true };
  const puts = [];
  const { memory, ledger } = createReplicatedFixture({
    call: (name, args) => {
      if (name === "memory_put") puts.push(args);
      return outage.down ? Promise.reject(new Error("offline")) : vaultPort.call(name, args);
    },
  });
  await memory.call("memory_put", { path: "n/one", content: "LOCAL-ONLY EDIT" });
  await memory.start();
  t.mock.timers.tick(2000);
  await drain();
  assert.deepEqual(puts, []);
  outage.down = false;
  t.mock.timers.tick(60000);
  for (let turn = 0; turn < 200 && ledger.pending().length > 0; turn += 1) await new Promise(resolve => setImmediate(resolve));
  assert.equal(puts.length, 1);
  assert.equal(puts[0].baseRevision, 1);
  assert.equal((await vaultPort.call("memory_get", { path: "n/one" })).note.content, "LOCAL-ONLY EDIT");
  assert.equal(ledger.pending().length, 0);
  memory.stop();
});

test("replicated memory: steady writes are still flushed ten seconds after the first one", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { memory, replicaCalls } = createReplicatedFixture(createReferencePort());
  await memory.call("memory_put", { path: "n/one", content: "write 0" });
  for (let write = 1; write <= 6; write += 1) {
    t.mock.timers.tick(1500);
    await memory.call("memory_put", { path: "n/one", content: `write ${write}` });
  }
  await drain();
  assert.equal(replicaCalls.length, 0);
  t.mock.timers.tick(1000);
  await drain();
  assert.ok(replicaCalls.length > 0);
  memory.stop();
});

test("replicated memory: start returns at once when the local database has notes and waits for a restore when it is empty", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const slow = { call: () => new Promise(() => {}) };
  const filled = createReplicatedFixture(slow);
  await filled.memory.call("memory_put", { path: "n/one", content: "local" });
  await filled.memory.start();
  filled.memory.stop();
  const vault = createReferencePort();
  await vault.call("memory_put", { path: "n/one", content: "from the vault" });
  const empty = createReplicatedFixture({ call: async (name, args) => { await new Promise(resolve => setImmediate(resolve)); return vault.call(name, args); } });
  await empty.memory.start();
  assert.equal((await empty.memory.call("memory_get", { path: "n/one" })).note.content, "from the vault");
  empty.memory.stop();
});

test("replicated memory: start rejects with the restore message when the vault is unreachable and the local database is empty", async () => {
  const { memory } = createReplicatedFixture({ call: () => Promise.reject(new Error("offline")) });
  await assert.rejects(memory.start(), { message: restoreFailedMessage });
  memory.stop();
});

test("replicated memory: start resolves when the vault is unreachable but the local database has notes", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { memory } = createReplicatedFixture({ call: () => Promise.reject(new Error("offline")) });
  await memory.call("memory_put", { path: "n/one", content: "local" });
  await memory.start();
  memory.stop();
});

const packetNameList = ["soul", "preferences", "tools", "user", "agents", "heartbeat", "memory", "picture"];

test("known memory paths: eight packets, fourteen snapshot slots and the three given paths in order", () => {
  const paths = listKnownMemoryPaths({ packetNames: packetNameList, statePath: "s/state", ownerContextPath: "s/owner", taskListPath: "s/tasks" });
  assert.equal(paths.length, 25);
  assert.equal(paths[0], "executive-text/standing/soul");
  assert.equal(paths[8], "executive-text/standing/snapshot-00");
  assert.equal(paths[21], "executive-text/standing/snapshot-13");
  assert.deepEqual(paths.slice(22), ["s/state", "s/owner", "s/tasks"]);
});

test("memory setting: the default is auto and a blank value counts as unset", () => {
  assert.deepEqual(readMemorySetting({}), { backend: "auto" });
  assert.deepEqual(readMemorySetting({ EA_MEMORY: "  " }), { backend: "auto" });
  assert.deepEqual(readMemorySetting({ EA_MEMORY: " Local " }), { backend: "local" });
});

test("memory setting: an invalid value returns the error", () => {
  assert.deepEqual(readMemorySetting({ EA_MEMORY: "cloud" }), { error: "EA_MEMORY must be auto, local or scraper." });
});

const chooseFixture = (overrides = {}) => {
  const lines = [];
  const dataDir = mkdtempSync(join(tmpdir(), "memory-choose-"));
  const mcp = { connected: true, calls: [], has: () => true, call: async (name, args) => { mcp.calls.push({ name, args }); return { ok: false, error: "note not found" }; } };
  const chosen = chooseMemoryBackend({ backend: "auto", mcp, vault: "Private", dataDir, paths: ["n/one"], log: line => lines.push(line), ...overrides });
  return { chosen, lines, dataDir, mcp };
};

test("choose backend: auto with a connected client and a vault is replicated", () => {
  const { chosen, dataDir } = chooseFixture();
  assert.equal(chosen.kind, "replicated");
  assert.equal(typeof chosen.replicated.start, "function");
  assert.equal(existsSync(join(dataDir, "memory", "memory.db")), true);
  chosen.replicated.stop();
});

test("choose backend: auto with the null client is local with no replica", () => {
  const { chosen } = chooseFixture({ mcp: createNullMcpClient() });
  assert.equal(chosen.kind, "local");
  assert.equal(chosen.replicated, undefined);
});

test("choose backend: scraper returns the vault port and local never replicates", async () => {
  const { chosen, mcp } = chooseFixture({ backend: "scraper" });
  assert.equal(chosen.kind, "scraper");
  await chosen.memoryPort.call("memory_get", { path: "n/one" });
  assert.deepEqual(mcp.calls[0].args, { vault: "Private", path: "n/one" });
  const local = chooseFixture({ backend: "local" });
  assert.equal(local.chosen.kind, "local");
  assert.equal(local.chosen.replicated, undefined);
});

test("choose backend: scraper never opens the local database", () => {
  const { dataDir } = chooseFixture({ backend: "scraper" });
  assert.equal(existsSync(join(dataDir, "memory", "memory.db")), false);
});

test("choose backend: the chosen kind is logged once", () => {
  const { lines } = chooseFixture({ mcp: createNullMcpClient() });
  assert.equal(lines.filter(line => line.includes("local")).length, 1);
});
