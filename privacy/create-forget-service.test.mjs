import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ensureOwnerContext, memoryStore, openOwnerContext } from "../adapters/memory-store.mjs";
import { createAutonomy } from "../autonomy/create-autonomy.mjs";
import { createDurableMemory } from "../durable-memory/create-durable-memory.mjs";
import { createTranscript } from "../history/create-transcript.mjs";
import { createWorker } from "../imessage/worker.mjs";
import { openShareStore } from "../files/share-store.mjs";
import { expenseSplitterHtml } from "../imessage/expense-splitter.mjs";
import { chooseMemoryBackend } from "../memory/choose-memory-backend.mjs";
import { createSqliteMemory } from "../memory/create-sqlite-memory.mjs";
import { openMemoryDatabase } from "../memory/open-memory-database.mjs";
import { createPacketStore } from "../packets/create-packet-store.mjs";
import { createForgetService } from "./create-forget-service.mjs";
import { createForgetMatcher } from "./forget-matcher.mjs";

const phrase = "indigo field notebook";
const at = Date.parse("2026-12-01T18:00:00Z");
const zone = "America/Denver";
const owner = "+15551234567";
const chat = { chatId: 14 };
const scheduled = {
  id: "aaaaaaaa-2222-4444-8888-000000000001", title: "Check the indigo field notebook",
  instruction: "Check on it.", category: "watch", enabled: true, frequency: "daily",
  firstAt: new Date(at).toISOString(), nextAt: at,
};
const notes = "# USER\n\n## Basics\n- Uses an indigo field notebook.\n- Uses a dark blue journal in the field.\n- Keep replies short.\n";

async function fixture(t, backend = "local") {
  const dataDir = await mkdtemp(join(tmpdir(), "executive-text-forget-"));
  const vaultDatabase = backend === "scraper" ? openMemoryDatabase({ file: join(dataDir, "fixture-vault", "memory.db") }) : undefined;
  const mcp = vaultDatabase && createSqliteMemory({ database: vaultDatabase });
  const vault = vaultDatabase && "fixture-vault";
  const statePath = "executive-text/worker-state";
  const { memoryPort, database: notesDatabase, noteExports, localState } = chooseMemoryBackend({ backend, dataDir, mcp, vault, statePath });
  const packet = createPacketStore(memoryPort, { vault });
  const store = memoryStore(memoryPort, { vault, path: statePath, owner, zone, localState });
  const complete = async () => { throw new Error("This fixture disallows live model calls."); };
  const sent = [];
  const memories = [];
  t.after(async () => {
    for (const item of memories) await item.close();
    notesDatabase?.close();
    vaultDatabase?.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  await store.save({ owner, zone, version: 1, cursor: 1,
    tasks: [scheduled],
    history: [{ user: "I use an indigo field notebook. Keep replies short.", assistant: "Thanks.", at }],
  });
  await packet.write("user", notes);
  await packet.snapshot(13, { user: notes }, at);
  await ensureOwnerContext(memoryPort, vault, "Uses an indigo field notebook. Keep replies short.");

  async function start({ interruptPacketWrite = false } = {}) {
    const ownerContextStore = await openOwnerContext(memoryPort, vault);
    const transcript = createTranscript({ dir: dataDir });
    await transcript.load();
    const durableMemory = createDurableMemory({ dataDir, notesDatabase, complete });
    memories.push(durableMemory);
    const autonomy = createAutonomy({
      mcp: mcp ?? memoryPort, memoryPort, vault, noteExports, ownerContextStore, dataDir, complete, zone,
      readOwnerContext: ownerContextStore.current, durableStore: durableMemory.store,
    });
    await autonomy.start();
    const forgetAutonomy = interruptPacketWrite ? { ...autonomy, reviewedPacketCleanup: {
      ...autonomy.reviewedPacketCleanup, async apply() { throw new Error("Fixture lost the packet write."); },
    } } : autonomy;
    const worker = createWorker({
      store, zone, now: () => at, transcript,
      assistant: { reply: async () => "I can stop that task." },
      send: async text => { sent.push(text); },
      forgetPlan: createForgetService({ dataDir, durableMemory, transcript, autonomy: forgetAutonomy, now: () => at }),
    });
    return { worker, durableMemory, transcript, autonomy };
  }
  const first = await start();
  await first.transcript.append({ at, user: "I use an indigo field notebook. Keep replies short.", assistant: "Thanks." });
  first.durableMemory.store.add({
    fact: "The owner uses an indigo field notebook.", kind: "preference",
    source: "chat", observedAt: at, quote: "I use an indigo field notebook.", firstTurn: 1, lastTurn: 1,
  });
  first.durableMemory.store.add({
    fact: "Uses a dark blue journal in the field.", kind: "preference",
    source: "chat", observedAt: at, quote: "I use an indigo field notebook.", firstTurn: 1, lastTurn: 1,
  });
  await first.durableMemory.backfill();
  return { dataDir, packet, store, sent, start, first };
}

test("Forget previews and binds an exact later approval through a restarted worker", async t => {
  const f = await fixture(t);
  await f.first.worker.arrive(2, `Please remove ${phrase} from your memory.`, chat);
  const preview = (await f.store.load()).state.forgetPlan;
  assert.equal(preview?.status, "preview", f.sent.at(-1));
  assert.doesNotMatch(JSON.stringify(preview), /indigo|notebook/);
  assert.doesNotMatch(f.sent.at(-1), /indigo|notebook/);
  assert.ok(f.first.durableMemory.store.search({ query: phrase }).length);
  assert.match((await f.packet.read("user")).content, /indigo/);
  await f.first.durableMemory.close();
  const second = await f.start();
  await second.worker.arrive(3, `Confirm Forget ${preview.code}`, { chatId: 99 });
  assert.equal((await f.store.load()).state.forgetPlan.status, "preview");
  await second.worker.arrive(4, `Confirm Forget ${preview.code}`, chat);
  const saved = (await f.store.load()).state;
  assert.equal(saved.forgetPlan.status, "completed", f.sent.at(-1));
  assert.match(f.sent.at(-1), /Cleanup verified/);
  assert.doesNotMatch(f.sent.at(-1), /indigo|notebook/);
  assert.equal(saved.tasks.length, 0);
  assert.match(saved.history[0].user, /Keep replies short/);
  assert.doesNotMatch(saved.history[0].user, /indigo/);
  assert.equal(second.durableMemory.store.search({ query: phrase }).length, 0);
  assert.equal(await second.transcript.ownerSaid(phrase), null);
  assert.match((await f.packet.read("user")).content, /Keep replies short/);
  assert.doesNotMatch((await f.packet.read("user")).content, /indigo/);
  assert.doesNotMatch((await f.packet.read("user")).content, /dark blue journal/);
  assert.doesNotMatch(JSON.stringify(await f.packet.readSnapshot(13)), /indigo/);
  assert.doesNotMatch(await readFile(join(f.dataDir, "memory", "export", "durable-memory.md"), "utf8"), /indigo/);
});

test("a fresh preview accepts a natural approval and cleanup stays verified after restart", async t => {
  const f = await fixture(t);
  await f.first.worker.arrive(2, `Forget ${phrase} from your memory.`, chat);
  assert.equal((await f.store.load()).state.forgetPlan.previewAccepted, true);
  await f.first.durableMemory.close();

  const second = await f.start();
  await second.worker.arrive(3, "I approve.", chat);
  assert.equal((await f.store.load()).state.forgetPlan.status, "preview");
  assert.ok(second.durableMemory.store.search({ query: phrase }).length);
  await second.worker.arrive(4, "Forget status", chat);
  await second.worker.arrive(5, "I approve.", chat);
  assert.equal((await f.store.load()).state.forgetPlan.status, "completed", f.sent.at(-1));
  assert.match(f.sent.at(-1), /Cleanup verified/);
  assert.doesNotMatch(f.sent.at(-1), /indigo|notebook/);
  await second.durableMemory.close();

  const restarted = await f.start();
  const { state } = await f.store.load();
  assert.equal(state.forgetPlan.status, "completed");
  assert.deepEqual(state.tasks, []);
  assert.ok(state.history.some(turn => turn.user === "I approve."));
  assert.equal(restarted.durableMemory.store.search({ query: phrase }).length, 0);
  assert.equal(await restarted.transcript.ownerSaid(phrase), null);
  const freshNotes = (await f.packet.read("user")).content;
  assert.match(freshNotes, /Keep replies short/);
  assert.doesNotMatch(freshNotes, /indigo|dark blue journal/);
});

test("a new matching turn still invalidates a delivered preview", async t => {
  const f = await fixture(t);
  await f.first.worker.arrive(2, `Forget ${phrase} from your memory.`, chat);
  const { state, revision } = await f.store.load();
  state.history.push({ user: "I still have that indigo field notebook.", assistant: "Understood.", at });
  await f.store.save(state, revision);
  await f.first.worker.arrive(3, "I approve.", chat);
  assert.equal((await f.store.load()).state.forgetPlan.status, "stale");
  assert.ok(f.first.durableMemory.store.search({ query: phrase }).length);
});

test("a changed matching owner after preview requires a fresh preview and keeps the old data", async t => {
  const f = await fixture(t);
  await f.first.worker.arrive(2, `Forget ${phrase} from your memory.`, chat);
  const plan = (await f.store.load()).state.forgetPlan;
  assert.equal(plan?.status, "preview", f.sent.at(-1));
  const user = await f.packet.read("user");
  await f.packet.write("user", user.content + "- New note about the indigo field notebook.\n", user.revision);
  await f.first.worker.arrive(3, `Confirm Forget ${plan.code}`, chat);
  assert.equal((await f.store.load()).state.forgetPlan.status, "stale");
  assert.equal((await f.store.load()).state.tasks.length, 1);
  assert.ok(f.first.durableMemory.store.search({ query: phrase }).length);
});

test("the vault-primary path removes reviewed remote copies and a previously exported local mirror", async t => {
  const f = await fixture(t, "scraper");
  const path = "executive-text/standing/user";
  await f.packet.write("snapshot-03", JSON.stringify({ at, notes: { user: notes } }));
  const { createNoteExports } = await import("../memory/create-note-exports.mjs");
  const exported = createNoteExports({ dir: join(f.dataDir, "memory", "export"), paths: [path] });
  await exported.publish({ path, content: notes });
  await f.first.worker.arrive(2, `Please forget ${phrase} about me.`, chat);
  const plan = (await f.store.load()).state.forgetPlan;
  assert.equal(plan?.status, "preview", f.sent.at(-1));
  await f.first.worker.arrive(3, `Confirm Forget ${plan.code}`, chat);
  assert.equal((await f.store.load()).state.forgetPlan.status, "completed", f.sent.at(-1));
  assert.doesNotMatch((await f.packet.read("user")).content, /indigo|dark blue/);
  assert.doesNotMatch(JSON.stringify(await f.packet.readSnapshot(3)), /indigo|dark blue/);
  assert.match(await exported.read(path), /Keep replies short/);
  assert.doesNotMatch(await exported.read(path), /indigo|dark blue/);
});

test("an interrupted owner stays incomplete after restart and never repeats the deletion", async t => {
  const f = await fixture(t);
  await f.first.worker.arrive(2, `Forget ${phrase} from your memory.`, chat);
  const plan = (await f.store.load()).state.forgetPlan;
  assert.equal(plan?.status, "preview");
  const interrupted = await f.start({ interruptPacketWrite: true });
  await interrupted.worker.arrive(3, `Confirm Forget ${plan.code}`, chat);
  const saved = (await f.store.load()).state;
  assert.equal(saved.forgetPlan.status, "incomplete", f.sent.at(-1));
  assert.equal(saved.tasks.length, 0);
  assert.match((await f.packet.read("user")).content, /indigo/);
  const restored = await f.start();
  await restored.worker.arrive(4, "Forget status", chat);
  assert.match(f.sent.at(-1), /still|incomplete/);
  assert.deepEqual((await f.store.load()).state.forgetPlan.receipt, saved.forgetPlan.receipt);
  assert.match((await f.packet.read("user")).content, /indigo/);
});

test("an opaque selector handles casing and punctuation while preserving surrounding material", () => {
  const { selectorFor, rewriter } = createForgetMatcher(Buffer.alloc(32, 4));
  const selector = selectorFor(["indigo field notebook", "field notebook series"]);
  const rewrite = rewriter(selector);
  assert.equal(rewrite("Keep this. INDIGO: field notebook series. Keep that."), "Keep this. […]. Keep that.");
  assert.equal(rewrite("indigold field notebook"), "indigold field notebook");
  assert.equal(rewrite("- Keep indigo\n- Field notebook is in use"), "- Keep indigo\n- Field notebook is in use");
  assert.doesNotMatch(JSON.stringify(selector), /indigo|notebook/);
});

test("Forget deletes matching shared snapshots and grants while preserving unrelated files", async t => {
  const f = await fixture(t);
  const original = expenseSplitterHtml({ title: "Trip expenses", currency: "USD", people: ["Sam", "Robin"], expenses: [
    { description: "Indigo field notebook", minorUnits: 700, paidBy: 0, splitAmong: [0, 1] },
  ] });
  const unrelated = expenseSplitterHtml({ title: "Meals", currency: "USD", people: ["Sam", "Robin"], expenses: [] });
  const writer = openShareStore({ dataDir: f.dataDir });
  const until = Date.now() + 60_000;
  const target = writer.share(original, until, { chatId: chat.chatId, fileName: "Trip expenses.html" });
  const stopped = writer.share(original, until);
  const retained = writer.share(unrelated, until);
  writer.revoke(stopped.grantId);
  writer.close();

  const { state, revision } = await f.store.load();
  state.permissionRouting = { grants: [], requests: [
    { code: "000000000001", chatId: chat.chatId, adapter: "share_expense_file", fingerprint: "1".repeat(64), label: "Expense file sharing",
      requestedAt: at, expiresAt: at + 60_000, status: "pending",
      payload: JSON.stringify({ fileName: "Indigo field notebook.html" }) },
    { code: "000000000002", chatId: chat.chatId, adapter: "share_expense_file", fingerprint: "2".repeat(64), label: "Expense file sharing",
      requestedAt: at, expiresAt: at + 60_000, status: "pending", payload: JSON.stringify({ fileName: "Meals.html" }) },
  ] };
  await f.store.save(state, revision);
  const preflight = openShareStore({ dataDir: f.dataDir, readOnly: true });
  t.after(() => preflight.close());
  await f.first.worker.arrive(2, `Forget ${phrase} from your memory.`, chat);
  const plan = (await f.store.load()).state.forgetPlan;
  assert.equal(plan.status, "preview");
  assert.equal(plan.scope.targets.filter(item => item.category === "shared_files").length, 2);
  assert.match(f.sent.at(-1), /shared files and their access links \(2\)/u);
  assert.doesNotMatch(JSON.stringify(plan), /indigo|notebook|Trip expenses/u);
  assert.equal(preflight.guestRead(target.token), original);
  await f.first.worker.arrive(3, "Yes, please.", chat);
  const settled = (await f.store.load()).state;
  assert.equal(settled.forgetPlan.status, "completed", f.sent.at(-1));
  assert.ok(settled.forgetPlan.receipt.verified.includes("shared_files"));
  assert.match(f.sent.at(-1), /shared files and their access links/u);
  assert.doesNotMatch(f.sent.at(-1), /indigo|notebook/u);
  assert.equal(settled.permissionRouting.requests[0].payload, undefined);
  assert.match(settled.permissionRouting.requests[1].payload, /Meals/u);
  assert.equal(preflight.guestRead(target.token), undefined);
  assert.equal(preflight.ownerRead(target.fileId), undefined);
  assert.equal(preflight.ownerRead(stopped.fileId), undefined);
  assert.equal(preflight.guestRead(retained.token), unrelated);
  const restarted = openShareStore({ dataDir: f.dataDir, readOnly: true });
  try {
    assert.equal(restarted.guestRead(target.token), undefined);
    assert.equal(restarted.ownerRead(retained.fileId), unrelated);
  } finally { restarted.close(); }
});

test("a matching share created after a Forget preview makes the approval stale", async t => {
  const f = await fixture(t);
  const content = expenseSplitterHtml({ title: "Indigo field notebook", currency: "USD", people: ["Sam", "Robin"], expenses: [] });
  const writer = openShareStore({ dataDir: f.dataDir });
  t.after(() => writer.close());
  const until = Date.now() + 60_000;
  const initial = writer.share(content, until);
  await f.first.worker.arrive(2, `Forget ${phrase} from your memory.`, chat);
  const afterPreview = writer.share(content, until);
  await f.first.worker.arrive(3, "I approve.", chat);
  assert.equal((await f.store.load()).state.forgetPlan.status, "stale");
  assert.equal(writer.guestRead(initial.token), content);
  assert.equal(writer.guestRead(afterPreview.token), content);
});
