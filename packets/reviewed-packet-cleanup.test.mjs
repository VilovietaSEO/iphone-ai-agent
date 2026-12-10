import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chooseMemoryBackend } from "../memory/choose-memory-backend.mjs";
import { createNoteExports } from "../memory/create-note-exports.mjs";
import { saveConflictCopy } from "../memory/save-conflict-copy.mjs";
import { writeNoteExport } from "../memory/write-note-export.mjs";
import { createPacketStore } from "./create-packet-store.mjs";
import { createPacketCleanupFence, packetCleanupPath, taskListSource } from "./packet-cleanup-fence.mjs";
import { createReviewedPacketCleanup } from "./reviewed-packet-cleanup.mjs";

const removable = "- Private synthetic color preference.\n";
const unrelated = "- Prefers primary sources.\n";
const notes = "# USER\n\n## Basics\n";
const options = {
  rewrite: content => content.replaceAll(removable, ""),
  stamp: values => createHmac("sha256", "fixture key").update(JSON.stringify(values)).digest("hex"),
};

function fixture({ beforePut } = {}) {
  const rows = new Map();
  const writes = [];
  const memory = {
    async call(action, { path, content, baseRevision }) {
      if (action === "memory_put") beforePut?.(rows, path);
      const old = rows.get(path);
      if (action === "memory_get") {
        return old ? { ok: true, note: { path, ...old } } : { ok: false, error: "note not found" };
      }
      if (old && old.revision !== baseRevision) return { ok: false, conflict: true };
      const revision = (old?.revision ?? 0) + 1;
      writes.push(path);
      rows.set(path, { content, revision });
      return { ok: true, note: { path, revision } };
    },
  };
  const store = createPacketStore(memory, { vault: "fixture" });
  return { cleanup: createReviewedPacketCleanup(store), store, writes, memory, rows };
}

test("standing-note cleanup finds a copy in every known slot while preserving unrelated notes and dates", async () => {
  const { cleanup, store, writes } = fixture();
  const older = { at: 123, notes: { user: notes + removable + unrelated } };
  const sameDate = { at: 123, notes: { user: notes + unrelated } };
  await store.write("user", notes + removable + unrelated);
  await store.snapshot(13, older.notes, older.at);
  await store.snapshot(12, sameDate.notes, sameDate.at);
  writes.length = 0;
  const targets = await cleanup.review(options);
  assert.equal(targets.length, 2);
  assert.equal(writes.length, 0);
  assert.doesNotMatch(JSON.stringify(targets), /Private|snapshot|user/);
  await cleanup.apply({ ...options, targets });
  assert.deepEqual((await store.read("user")).content, notes + unrelated);
  assert.deepEqual(await store.readSnapshot(13), sameDate);
  assert.equal((await store.read("snapshot-12")).revision, 1);
  assert.deepEqual(await cleanup.review(options), []);
});

test("a changed or unreadable snapshot stops an older review before it rewrites standing notes", async () => {
  const { cleanup, store, writes } = fixture();
  await store.write("user", notes + removable + unrelated);
  await store.snapshot(3, { user: notes + removable }, 1);
  const targets = await cleanup.review(options);
  await store.snapshot(3, { user: notes + removable }, 2);
  writes.length = 0;
  await assert.rejects(cleanup.apply({ ...options, targets }), /reviewed standing notes changed/);
  assert.deepEqual(writes, []);
  await store.write("snapshot-03", "unreadable snapshot", 2);
  writes.length = 0;
  await assert.rejects(cleanup.review(options), /snapshot could not be read/);
  assert.deepEqual(writes, []);
});

test("a reviewed standing-note cleanup discovers older exports and refreshes them from the authoritative notes", async t => {
  const dir = await mkdtemp(join(tmpdir(), "reviewed-note-exports-"));
  const { memoryPort, database, noteExports } = chooseMemoryBackend({ backend: "local", dataDir: dir });
  t.after(async () => { database.close(); await rm(dir, { recursive: true, force: true }); });
  const port = createPacketStore(memoryPort, {});
  const cleanup = createReviewedPacketCleanup(port, undefined, noteExports);
  const user = "executive-text/standing/user";
  const preferences = "executive-text/standing/preferences";
  const soul = "executive-text/standing/soul";
  await port.write("user", notes + unrelated);
  await port.write("preferences", notes + removable + unrelated);
  await noteExports.read(user);
  await noteExports.read(preferences);
  await noteExports.publish({ path: user, content: notes + removable + "- Superseded preference.\n" });
  await noteExports.publish({ path: soul, content: notes + removable });
  const targets = await cleanup.review(options);
  assert.equal(targets.length, 3);
  await noteExports.publish({ path: user, content: notes + removable + "- Changed after review.\n" });
  await assert.rejects(cleanup.apply({ ...options, targets }), /reviewed standing notes changed/);
  assert.match((await port.read("preferences")).content, /synthetic color/);
  await cleanup.apply({ ...options, targets: await cleanup.review(options) });
  assert.deepEqual(await port.read("user"), { revision: 1, content: notes + unrelated });
  assert.equal(await noteExports.read(user), notes + unrelated);
  assert.equal(await noteExports.read(preferences), notes + unrelated);
  assert.equal(await port.read("soul"), null);
  assert.equal(await noteExports.read(soul), null);
  assert.deepEqual(await cleanup.review(options), []);
});

test("cleanup drains an older export write and verifies the exact replacement", async t => {
  const dir = await mkdtemp(join(tmpdir(), "reviewed-note-race-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = "executive-text/standing/user";
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  t.after(() => release.resolve());
  const exports = createNoteExports({ dir, paths: [path], async write(entry) {
    if (entry.content === removable) {
      entered.resolve();
      await release.promise;
    }
    await writeNoteExport(entry);
  } });
  const earlier = exports.publish({ path, content: removable });
  await entered.promise;
  const refresh = exports.replace({ path, before: removable, after: unrelated, confirmSource: () => {} });
  release.resolve();
  await Promise.all([earlier, refresh]);
  assert.equal(await exports.read(path), unrelated);
});

async function replicatedFixture(t, options) {
  const dir = await mkdtemp(join(tmpdir(), "reviewed-vault-notes-"));
  const vault = fixture(options);
  const { memoryPort, database, noteExports, replicated } = chooseMemoryBackend({
    backend: "auto", dataDir: dir, mcp: vault.memory, vault: "reviewed",
  });
  replicated.stop();
  t.after(async () => { replicated.stop(); database.close(); await rm(dir, { recursive: true, force: true }); });
  const store = createPacketStore(memoryPort, {});
  const cleanup = createReviewedPacketCleanup(store, undefined, noteExports, replicated);
  return { ...vault, cleanup, store, replicated };
}

test("reviewed cleanup rewrites divergent and vault-only notes without merging unrelated details", async t => {
  const { cleanup, store, rows, replicated } = await replicatedFixture(t);
  const user = packetCleanupPath("user");
  const snapshot = packetCleanupPath("snapshot-03");
  const vaultOnly = "- Preserve this vault detail.\n";
  await store.write("user", notes + removable + unrelated);
  rows.set(user, { content: notes + removable + vaultOnly, revision: 7 });
  rows.set(snapshot, { content: JSON.stringify({ at: 25, notes: { user: notes + removable + vaultOnly } }), revision: 2 });
  const targets = await cleanup.review(options);
  assert.equal(targets.length, 2);
  let entries;
  await cleanup.apply({ ...options, targets, onWriting: async receipt => {
    entries = receipt;
    await replicated.holdNotes(receipt.map(({ name }) => packetCleanupPath(name)));
  } });
  assert.equal(await cleanup.verify({ ...options, entries, verifyReplica: replicated.verifyHeldNote }), true);
  assert.equal(await cleanup.verify({ ...options, entries }), false);
  assert.equal((await store.read("user")).content, notes + unrelated);
  assert.equal(await store.read("snapshot-03"), null);
  assert.deepEqual(rows.get(user), { content: notes + vaultOnly, revision: 8 });
  assert.deepEqual(JSON.parse(rows.get(snapshot).content), { at: 25, notes: { user: notes + vaultOnly } });
  assert.deepEqual(await cleanup.review(options), []);
});

test("a vault edit while sync drains invalidates the reviewed cleanup before either write", async t => {
  const { cleanup, store, rows, writes, replicated } = await replicatedFixture(t);
  const path = packetCleanupPath("user");
  await store.write("user", notes + removable);
  rows.set(path, { content: notes + removable, revision: 2 });
  const targets = await cleanup.review(options);
  await assert.rejects(cleanup.apply({ ...options, targets, onWriting: async () => {
    await replicated.holdNotes([path]);
    rows.set(path, { content: notes + removable + unrelated, revision: 3 });
  } }), /reviewed standing notes changed/);
  assert.deepEqual(writes, []);
  assert.equal((await store.read("user")).content, notes + removable);
  assert.equal(rows.get(path).content, notes + removable + unrelated);
});

test("a conditional vault write conflict leaves cleanup incomplete and the local note intact", async t => {
  const path = packetCleanupPath("user");
  const changed = { content: notes + removable + unrelated, revision: 4 };
  const { cleanup, store, rows, writes, replicated } = await replicatedFixture(t, {
    beforePut: (entries, target) => {
      assert.equal(target, path);
      entries.set(path, changed);
    },
  });
  await store.write("user", notes + removable);
  rows.set(path, { content: notes + removable, revision: 3 });
  const targets = await cleanup.review(options);
  let entries;
  await assert.rejects(cleanup.apply({ ...options, targets, onWriting: async receipt => {
    entries = receipt;
    await replicated.holdNotes([path]);
  } }), /could not be confirmed/);
  assert.equal(await cleanup.verify({ ...options, entries, verifyReplica: replicated.verifyHeldNote }), false);
  assert.deepEqual(writes, []);
  assert.equal((await store.read("user")).content, notes + removable);
  assert.deepEqual(rows.get(path), changed);
});

test("an approved cleanup finds archived remnants after a switch to local memory", async t => {
  const dir = await mkdtemp(join(tmpdir(), "reviewed-conflict-copies-"));
  const { memoryPort, database, noteExports, conflictCopies } = chooseMemoryBackend({ backend: "local", dataDir: dir });
  t.after(async () => { database.close(); await rm(dir, { recursive: true, force: true }); });
  const conflictsDir = join(dir, "memory", "conflicts");
  const path = packetCleanupPath("user");
  const store = createPacketStore(memoryPort, {});
  const receipt = createPacketCleanupFence(dir);
  const cleanup = createReviewedPacketCleanup(store, undefined, noteExports, undefined, conflictCopies);
  await store.write("user", notes + unrelated);
  await saveConflictCopy({ conflictsDir, path, content: notes + removable + unrelated });
  const [archive] = await conflictCopies.list();
  const temp = join(conflictsDir, archive + ".12345.tmp");
  const other = join(conflictsDir, archive.replace("user-", "user-extra-"));
  await writeFile(temp, notes + removable + "- Kept from the interrupted save.\n");
  await writeFile(other, notes + removable);
  const targets = await cleanup.review(options);
  assert.equal(targets.length, 1);
  assert.doesNotMatch(JSON.stringify(targets), /Private|user/);
  await cleanup.apply({ ...options, targets, onWriting: receipt.write });
  const entries = await createPacketCleanupFence(dir).read();
  assert.doesNotMatch(JSON.stringify(entries), /Private|12345/);
  assert.equal(await cleanup.verify({ ...options, entries }), true);
  assert.equal(await readFile(join(conflictsDir, archive), "utf8"), notes + unrelated);
  assert.equal(await readFile(temp, "utf8"), notes + "- Kept from the interrupted save.\n");
  assert.equal(await readFile(other, "utf8"), notes + removable);
  assert.deepEqual(await store.read("user"), { revision: 1, content: notes + unrelated });
  assert.deepEqual(await cleanup.review(options), []);
  await writeFile(temp, notes + removable);
  assert.equal(await cleanup.verify({ ...options, entries }), false);
});

test("a matching archive created while replication drains invalidates the approval before writes", async t => {
  const dir = await mkdtemp(join(tmpdir(), "reviewed-conflict-revalidation-"));
  const { memoryPort, database, noteExports, conflictCopies } = chooseMemoryBackend({ backend: "local", dataDir: dir });
  t.after(async () => { database.close(); await rm(dir, { recursive: true, force: true }); });
  const store = createPacketStore(memoryPort, {});
  const cleanup = createReviewedPacketCleanup(store, undefined, noteExports, undefined, conflictCopies);
  await store.write("user", notes + removable);
  const targets = await cleanup.review(options);
  const conflictsDir = join(dir, "memory", "conflicts");
  await assert.rejects(cleanup.apply({ ...options, targets, async onWriting() {
    await saveConflictCopy({ conflictsDir, path: packetCleanupPath("user"), content: notes + removable + unrelated });
  } }), /reviewed standing notes changed/);
  assert.equal((await store.read("user")).content, notes + removable);
  const [archive] = await conflictCopies.list();
  assert.equal(await readFile(join(conflictsDir, archive), "utf8"), notes + removable + unrelated);
});

test("a matching archive symlink cannot be read as a reviewed source", async t => {
  const dir = await mkdtemp(join(tmpdir(), "reviewed-conflict-symlink-"));
  const { memoryPort, database, noteExports, conflictCopies } = chooseMemoryBackend({ backend: "local", dataDir: dir });
  t.after(async () => { database.close(); await rm(dir, { recursive: true, force: true }); });
  const store = createPacketStore(memoryPort, {});
  const cleanup = createReviewedPacketCleanup(store, undefined, noteExports, undefined, conflictCopies);
  const outside = join(dir, "other-copy");
  await writeFile(outside, removable);
  const conflictsDir = join(dir, "memory", "conflicts");
  await mkdir(conflictsDir);
  await symlink(outside, join(conflictsDir, "executive-text-standing-user-2026-12-07T00-00-00.000Z.md"));
  await assert.rejects(cleanup.review(options), { code: "ELOOP" });
  assert.equal(await readFile(outside, "utf8"), removable);
});

test("reviewed task-list cleanup rewrites the exact note and export, and refuses drift during the drain", async t => {
  const dir = await mkdtemp(join(tmpdir(), "reviewed-tasklist-"));
  const path = packetCleanupPath(taskListSource);
  const { memoryPort, database, noteExports } = chooseMemoryBackend({ backend: "local", dataDir: dir, paths: [path] });
  t.after(async () => { database.close(); await rm(dir, { recursive: true, force: true }); });
  const port = createPacketStore(memoryPort, {});
  const mirror = createPacketStore(memoryPort, { base: "executive-text" });
  const source = { read: () => mirror.read(taskListSource), write: (text, revision) => mirror.write(taskListSource, text, revision) };
  const cleanup = createReviewedPacketCleanup(port, undefined, noteExports, undefined, undefined, source);
  await source.write(notes + removable + unrelated);
  assert.equal(await noteExports.read(path), null);
  await noteExports.publish({ path, content: notes + removable + unrelated });
  const targets = await cleanup.review(options);
  assert.deepEqual(targets.map(item => [item.category, item.action]), [["derived", "rewrite"]]);
  await assert.rejects(cleanup.apply({ ...options, targets, async onWriting() {
    await source.write(notes + removable + unrelated + "- Changed during drain.\n", 1);
  } }), /reviewed standing notes changed/);
  assert.match((await source.read()).content, /synthetic color/);
  const fresh = await cleanup.review(options);
  let entries;
  await cleanup.apply({ ...options, targets: fresh, onWriting(held) { entries = held; } });
  assert.equal((await source.read()).content, notes + unrelated + "- Changed during drain.\n");
  assert.equal(await noteExports.read(path), (await source.read()).content);
  assert.equal(await cleanup.verify({ ...options, entries }), true);
  await noteExports.publish({ path, content: notes + removable });
  assert.equal(await cleanup.verify({ ...options, entries }), false);
});
