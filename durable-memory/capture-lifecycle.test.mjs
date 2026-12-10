import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import { createTranscript } from "../history/create-transcript.mjs";
import { openMemoryDatabase } from "../memory/open-memory-database.mjs";
import { createDurableMemory } from "./create-durable-memory.mjs";

const observedAt = Date.parse("2026-11-20T17:00:00Z");
const recentCursor = "recent_distilled_through";
const archiveCursor = "backfilled_through";
const explicitReceipt = "recent_explicit_receipts";
const turn = (seq, user) => ({ seq, at: observedAt, user });
const initial = turn(1, "I chose March for the Atlas renewal.");
const oldCorrection = turn(2, "I chose April for the Atlas renewal.");
const newCorrection = turn(3, "I chose May for the Atlas renewal.");
const routine = turn(4, "The Atlas contact is Priya.");

function factFor({ seq, user }, fact, supersedes) {
  return { firstTurn: seq, lastTurn: seq, kind: "decision", quote: user, fact, ...(supersedes ? { supersedes } : {}) };
}

const march = factFor(initial, "Atlas renews in March.");
const april = factFor(oldCorrection, "Atlas renews in April.", march.fact);
const may = factFor(newCorrection, "Atlas renews in May.", march.fact);
const contact = factFor(routine, "Priya is the Atlas contact.");
const reply = fact => ({ tool_calls: [{ function: { name: "save_facts", arguments: JSON.stringify({ facts: [fact] }) } }] });
const modelTurns = messages => JSON.parse(messages.at(-1).content).exchanges.map(({ seq }) => seq);

async function setup(t, complete, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), "aa-capture-lifecycle-"));
  const database = openMemoryDatabase({ file: join(dir, "memory.db") });
  const memory = createDurableMemory({
    dataDir: dir, notesDatabase: database, complete, ...options,
    loadSkillFor: async () => ({ skill: "distill-durable-memory", resource: "SKILL.md", instructions: "Keep sourced facts." }),
  });
  t.after(async () => {
    await memory.close();
    database.close();
    await rm(dir, { recursive: true, force: true });
  });
  return {
    memory, database, dir,
    current: () => memory.store.search({ query: "Atlas", currentOnly: true }).map(row => row.fact),
    markdown: () => readFile(join(dir, "memory", "export", "durable-memory.md"), "utf8"),
  };
}

test("closing durable memory cancels a held model and fences SQLite and Markdown", { timeout: 5_000 }, async t => {
  const started = Promise.withResolvers();
  const held = Promise.withResolvers();
  const diagnostics = [];
  let attempts = 0;
  const { memory, current, markdown } = await setup(t, async (_messages, _tools, { signal }) => {
    if (++attempts === 1) throw new Error("fixture provider failure");
    started.resolve(signal);
    return held.promise;
  }, { log: line => diagnostics.push(line) });
  assert.equal((await memory.captureOwnerTurn(initial)).status, "failed");
  assert.deepEqual(diagnostics, ["Durable memory distill did not finish."]);
  const capture = memory.captureOwnerTurn(initial);
  const providerSignal = await started.promise;
  assert.equal(providerSignal.aborted, false);
  await memory.close();
  assert.equal(providerSignal.aborted, true);
  assert.deepEqual(await capture, { status: "failed", added: 0, superseded: 0, dropped: 0 });
  const before = await markdown();

  held.resolve(reply(march));
  await setImmediate();

  assert.deepEqual(current(), []);
  assert.equal(memory.store.readMeta(explicitReceipt), undefined);
  assert.equal(await markdown(), before);
  assert.doesNotMatch(before, /Atlas/);
  assert.deepEqual(diagnostics, ["Durable memory distill did not finish."]);
});

test("forget erases facts and invalidates held model and archive-read generations", { timeout: 5_000 }, async t => {
  const modelStarted = Promise.withResolvers();
  const heldModel = Promise.withResolvers();
  const archiveStarted = Promise.withResolvers();
  const heldArchive = Promise.withResolvers();
  const seen = [];
  const { memory, current, markdown } = await setup(t, async (messages, _tools, { signal }) => {
    seen.push(modelTurns(messages));
    if (seen.length === 1) return reply(march);
    modelStarted.resolve(signal);
    return heldModel.promise;
  });
  assert.equal((await memory.captureOwnerTurn(initial)).status, "saved");
  assert.deepEqual(current(), [march.fact]);

  const capture = memory.captureOwnerTurn(newCorrection);
  const oldProviderSignal = await modelStarted.promise;
  const backfill = memory.backfill(() => {
    archiveStarted.resolve();
    return heldArchive.promise;
  });
  await archiveStarted.promise;
  await memory.forget(value => value.replaceAll("Atlas", "Redacted"));
  assert.equal(oldProviderSignal.aborted, true);
  assert.equal((await capture).status, "failed");
  await backfill;
  assert.deepEqual(current(), []);
  const redacted = await markdown();
  assert.doesNotMatch(redacted, /Atlas/);

  heldModel.resolve(reply(may));
  heldArchive.resolve([oldCorrection]);
  await setImmediate();

  assert.deepEqual(seen, [[1], [3]]);
  assert.deepEqual(current(), []);
  assert.equal(memory.store.readMeta(archiveCursor), undefined);
  assert.equal(memory.store.readMeta(explicitReceipt), "[1]");
  assert.equal(await markdown(), redacted);
});

test("a stale archive result cannot displace a newer correction with the same timestamp", { timeout: 5_000 }, async t => {
  const archiveStarted = Promise.withResolvers();
  const heldArchiveModel = Promise.withResolvers();
  let archiveAttempts = 0;
  const { memory, current, markdown } = await setup(t, async messages => {
    const [seq] = modelTurns(messages);
    if (seq === initial.seq) return reply(march);
    if (seq === newCorrection.seq) return reply(may);
    assert.equal(seq, oldCorrection.seq);
    archiveAttempts++;
    if (archiveAttempts > 1) return reply(april);
    archiveStarted.resolve();
    return heldArchiveModel.promise;
  });
  assert.equal((await memory.captureOwnerTurn(initial)).added, 1);
  const readArchive = async after => after < oldCorrection.seq ? [oldCorrection] : [];
  const archive = memory.backfill(readArchive);
  await archiveStarted.promise;

  assert.deepEqual(await memory.captureOwnerTurn(newCorrection), { status: "saved", added: 0, superseded: 1, dropped: 0 });
  heldArchiveModel.resolve(reply(april));
  await archive;
  assert.equal(memory.store.readMeta(archiveCursor), undefined);
  assert.deepEqual(current(), [may.fact]);

  await memory.beforeArchive([initial]);
  await memory.backfill(readArchive);
  await memory.close();
  assert.equal(archiveAttempts, 2);
  assert.equal(memory.store.readMeta(archiveCursor), String(oldCorrection.seq));
  assert.deepEqual(current(), [may.fact]);
  const ledger = memory.store.search({ query: "Atlas", includeSuperseded: true });
  assert.deepEqual(ledger.map(({ status, fact }) => [status, fact]).sort(), [
    ["current", may.fact], ["superseded", march.fact],
  ]);
  const exported = await markdown();
  assert.match(exported, /current\) Atlas renews in May\./);
  assert.doesNotMatch(exported, /April/);
});

test("a failed receipt or checkpoint rolls back facts and replays safely", { timeout: 5_000 }, async t => {
  const seen = [];
  const { memory, database, current, markdown } = await setup(t, async messages => {
    const ids = modelTurns(messages);
    seen.push(ids);
    return reply(ids[0] === initial.seq ? march : contact);
  });
  function rejectMeta(key) {
    database.exec(`create temp trigger fail_metadata before insert on meta when new.key = '${key}'
      begin select raise(abort, 'fixture metadata write failure'); end;`);
  }
  const clearFailure = () => database.exec("drop trigger fail_metadata");

  rejectMeta(explicitReceipt);
  assert.equal((await memory.captureOwnerTurn(initial)).status, "failed");
  assert.deepEqual(current(), []);
  assert.equal(memory.store.readMeta(explicitReceipt), undefined);
  clearFailure();
  assert.equal((await memory.captureOwnerTurn(initial)).status, "saved");
  assert.deepEqual(current(), [march.fact]);
  assert.equal(memory.store.readMeta(explicitReceipt), "[1]");

  const readRecent = async after => [initial, routine].filter(row => row.seq > after);
  rejectMeta(recentCursor);
  assert.deepEqual(await memory.captureRecentMemory(readRecent), { status: "failed", through: 0, added: 0, superseded: 0 });
  assert.deepEqual(current(), [march.fact]);
  assert.equal(memory.store.readMeta(recentCursor), undefined);
  assert.equal(memory.store.readMeta(explicitReceipt), "[1]");
  clearFailure();

  assert.deepEqual(await memory.captureRecentMemory(readRecent), { status: "complete", through: 4, added: 1, superseded: 0 });
  assert.equal(memory.readRecentThrough(), 4);
  assert.equal(memory.store.readMeta(recentCursor), "4");
  assert.deepEqual(current().sort(), [march.fact, contact.fact].sort());
  assert.deepEqual(seen, [[1], [1], [4], [4]]);
  await memory.close();
  const exported = await markdown();
  assert.match(exported, /Atlas renews in March\./);
  assert.match(exported, /Priya is the Atlas contact\./);
});

function failFactDelete(database) {
  database.exec(`create temp trigger fail_deletion before delete on durable_facts
    begin select raise(abort, 'fixture scrub fault'); end;`);
}

test("ordinary admission retries both failed redactions before launching a model or export", { timeout: 5_000 }, async t => {
  const birch = turn(5, "I chose January for the Birch renewal.");
  const cedar = turn(6, "I chose June for the Cedar renewal.");
  const facts = new Map([[1, march], [5, factFor(birch, "Birch renews in January.")], [6, factFor(cedar, "Cedar renews in June.")]]);
  const seen = [];
  const { memory, database, markdown } = await setup(t, async messages => {
    const [seq] = modelTurns(messages);
    if (seq === 6) assert.equal(database.prepare("select count(*) as count from durable_facts").get().count, 0);
    seen.push(seq);
    return reply(facts.get(seq));
  });
  assert.equal((await memory.captureOwnerTurn(initial)).status, "saved");
  assert.equal((await memory.captureOwnerTurn(birch)).status, "saved");
  await memory.backfill();
  assert.match(await markdown(), /Atlas renews in March/);

  failFactDelete(database);
  await assert.rejects(memory.forget(text => text.replaceAll("Atlas", "Redacted")), /fixture scrub fault/);
  await assert.rejects(memory.forget(text => text.replaceAll("Birch", "Redacted")), /fixture scrub fault/);
  await assert.rejects(markdown(), { code: "ENOENT" });
  assert.throws(() => memory.store.search({ query: "Atlas" }), /redaction is still pending/);
  assert.equal(database.prepare("select count(*) as count from durable_facts").get().count, 2);
  assert.equal((await memory.captureOwnerTurn(cedar)).status, "failed");
  assert.equal((await memory.captureRecentMemory(() => assert.fail("Read admitted during pending redaction."))).status, "failed");
  await memory.backfill(() => assert.fail("Archive admitted during pending redaction."));
  assert.throws(() => memory.readRecentThrough(), /fixture scrub fault/);
  assert.deepEqual(seen, [1, 5]);
  await assert.rejects(markdown(), { code: "ENOENT" });

  database.exec("drop trigger fail_deletion");
  assert.equal((await memory.captureOwnerTurn(cedar)).status, "saved");
  assert.deepEqual(seen, [1, 5, 6]);
  assert.deepEqual(memory.store.search({ query: "Atlas Birch" }), []);
  assert.equal(memory.store.search({ query: "Cedar" })[0].fact, facts.get(6).fact);
  await memory.close();
  const exported = await markdown();
  assert.match(exported, /Cedar renews in June/);
  assert.doesNotMatch(exported, /Atlas|Birch/);
});

test("a reopened worker uses its saved-value scrub and retries from the idle cursor peek", { timeout: 5_000 }, async t => {
  const { memory, database, dir, markdown } = await setup(t, async () => reply(march));
  assert.equal((await memory.captureOwnerTurn(initial)).status, "saved");
  failFactDelete(database);
  await assert.rejects(memory.forget(text => text.replaceAll("Atlas", "Redacted")), /fixture scrub fault/);
  await memory.close();
  await assert.rejects(markdown(), { code: "ENOENT" });

  const reopened = createDurableMemory({
    dataDir: dir, notesDatabase: database, scrub: text => text.replaceAll("Atlas", "Redacted"),
    complete: () => assert.fail("A redaction retry should need no model call."),
  });
  try {
    assert.throws(() => reopened.store.search({ query: "Atlas" }), /redaction is still pending/);
    assert.throws(() => reopened.readRecentThrough(), /fixture scrub fault/);
    assert.equal(database.prepare("select count(*) as count from durable_facts").get().count, 1);
    await assert.rejects(markdown(), { code: "ENOENT" });

    database.exec("drop trigger fail_deletion");
    assert.equal(reopened.readRecentThrough(), 0);
    assert.deepEqual(reopened.store.search({ query: "Atlas" }), []);
  } finally {
    await reopened.close();
  }
  assert.doesNotMatch(await markdown(), /Atlas/);
});

test("reviewed transcript cleanup fences a held capture and prevents replay by either memory reader", { timeout: 5_000 }, async t => {
  const entered = Promise.withResolvers();
  const heldReply = Promise.withResolvers();
  const seen = [];
  let transcript;
  const { memory, current, dir } = await setup(t, async messages => {
    const ids = modelTurns(messages);
    seen.push(ids);
    if (ids.includes(3)) {
      entered.resolve();
      return heldReply.promise;
    }
    return reply(march);
  }, { ownerTurnIsCurrent: turn => transcript.ownerTurnIsCurrent(turn) });
  transcript = createTranscript({ dir, now: () => observedAt, keep: 10, baseTokens: 0 });
  for (const source of [initial, oldCorrection, newCorrection]) {
    assert.equal((await transcript.append({ ...source, assistant: "Noted." })).seq, source.seq);
  }
  assert.equal((await memory.captureOwnerTurn(initial)).status, "saved");
  assert.ok(await transcript.commit(transcript.plan(), "## Decisions\n- Atlas renewal changed. [t2]"));
  const capture = memory.captureOwnerTurn(newCorrection);
  await entered.promise;
  const key = randomBytes(32);
  const stamp = value => createHmac("sha256", key).update(JSON.stringify(value)).digest("hex");
  const rewrite = text => text.includes("Atlas renewal") ? "[Reviewed content removed]" : text;
  const reviewed = await transcript.reviewCleanup({ rewrite, stamp });
  const rows = memory.store.reviewRemoval(memory.store.search({ query: "Atlas" }).map(item => item.id), stamp);
  await memory.fenceReviewedSources(async () => {
    await transcript.applyReviewedCleanup({ targets: reviewed, rewrite, stamp });
    heldReply.resolve(reply(may));
    await setImmediate();
    await memory.removeReviewedFacts(rows, stamp);
  });
  assert.equal((await capture).status, "failed");
  assert.equal((await memory.captureOwnerTurn(newCorrection)).status, "deferred");
  await memory.backfill(transcript.readArchive);
  await memory.captureRecentMemory(transcript.readRecentOwnerTurns);
  assert.deepEqual(seen, [[1], [3]]);
  assert.deepEqual(current(), []);
  assert.equal(memory.store.readMeta(archiveCursor), "2", "the cursor advances past suppressed source turns");
});
