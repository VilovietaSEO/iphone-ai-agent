import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openMemoryDatabase } from "../memory/open-memory-database.mjs";
import { createDurableStore } from "./create-durable-store.mjs";
import { createRecentMemoryCapture } from "./create-recent-memory-capture.mjs";
import { distillDurableFacts } from "./distill-durable-facts.mjs";

const turn = (seq, user = "Here is what happened today.") => ({ seq, at: 10_000 + seq, user });
const candidate = source => ({
  fact: "Atlas renews in May.", kind: "decision", quote: source.user, firstTurn: source.seq, lastTurn: source.seq,
});
const response = (facts = []) => ({
  tool_calls: [{ function: { name: "save_facts", arguments: JSON.stringify({ facts }) } }],
});
const memoryCalls = (messages) => JSON.parse(messages.at(-1).content).exchanges.map(({ seq }) => seq);
const cursor = "recent_distilled_through";
const explicitReceipts = "recent_explicit_receipts";

function setup(t, { complete = async () => response(), ...options } = {}) {
  const temp = mkdtempSync(join(tmpdir(), "aa-recent-capture-"));
  const database = openMemoryDatabase({ file: join(temp, "memory.db") });
  const store = createDurableStore({ database });
  const distill = (exchanges, signal, metadata) => distillDurableFacts({
    exchanges, signal, store, complete, ...metadata,
    loadSkillFor: async () => ({ skill: "distill-durable-memory", resource: "SKILL.md", instructions: "Keep sourced facts." }),
  });
  const capture = createRecentMemoryCapture({ store, distill, ...options });
  t.after(async () => {
    await capture.settled();
    database.close();
    rmSync(temp, { recursive: true, force: true });
  });
  return { capture, store };
}

test("routine and generated turns defer without reserving a provider attempt", async t => {
  const { capture, store } = setup(t, {
    timeoutSignal: () => assert.fail("The deadline should only begin for an explicit cue."),
    complete: () => assert.fail("The provider should not run."),
  });
  const normal = await capture.captureOwnerTurn(turn(1, "Do you remember when Atlas renews?"));
  assert.deepEqual(normal, { status: "deferred", added: 0, superseded: 0, dropped: 0 });
  const generated = await capture.captureOwnerTurn(turn(2, "[Runtime note: Alex did not text. You sent the next message on your own at 2026-11-15T16:00:00.000Z.]"));
  assert.equal(generated.status, "deferred");
  assert.equal(store.readMeta(explicitReceipts), undefined);
});

test("direct success records zero-fact coverage and recent synthesis skips it", async t => {
  const seen = [];
  const { capture, store } = setup(t, { complete: async messages => { seen.push(memoryCalls(messages)); return response(); } });
  const original = turn(3, "Remember Atlas is billed monthly.");
  const result = await capture.captureOwnerTurn(original);
  assert.deepEqual(result, { status: "saved", added: 0, superseded: 0, dropped: 0 });
  assert.deepEqual(JSON.parse(store.readMeta(explicitReceipts)), [3]);

  async function readRecent(after, limit) {
    assert.equal(limit, 5);
    return [original].filter(row => row.seq > after);
  }
  assert.deepEqual(await capture.captureRecentMemory(readRecent), { status: "complete", through: 3, added: 0, superseded: 0 });
  assert.equal(store.readMeta(cursor), "3");
  assert.equal((await capture.captureRecentMemory(readRecent)).status, "idle");
  assert.deepEqual(seen, [[3]]);
});

test("a failed recent batch retries the same oldest rows and uses a bounded peek", async t => {
  let failed = false;
  const seen = [];
  const { capture, store } = setup(t, {
    complete: async messages => {
      seen.push(memoryCalls(messages));
      if (!failed) {
        failed = true;
        throw new Error("fixture model unavailable");
      }
      return response();
    },
  });
  const rows = [2, 4, 7, 11, 12, 20].map(seq => turn(seq));
  const read = async (after, limit) => rows.filter(row => row.seq > after).slice(0, limit);
  assert.deepEqual(await capture.captureRecentMemory(read), { status: "failed", through: 0, added: 0, superseded: 0 });
  assert.equal(store.readMeta(cursor), undefined);
  assert.deepEqual(await capture.captureRecentMemory(read), { status: "more", through: 11, added: 0, superseded: 0 });
  assert.deepEqual(await capture.captureRecentMemory(read), { status: "complete", through: 20, added: 0, superseded: 0 });
  assert.deepEqual(seen, [[2, 4, 7, 11], [2, 4, 7, 11], [12, 20]]);
  assert.equal(store.readMeta(cursor), "20");
});

test("explicit eight-second deadlines include queue wait and fence an uncooperative model", async t => {
  const launched = Promise.withResolvers();
  const held = Promise.withResolvers();
  const clocks = [];
  let calls = 0;
  const source = turn(1, "I chose May for the Atlas renewal.");
  const { capture, store } = setup(t, {
    timeoutSignal: delay => {
      const controller = new AbortController();
      clocks.push({ delay, controller });
      return controller.signal;
    },
    complete: async () => {
      calls++;
      launched.resolve();
      return held.promise;
    },
  });
  const cancelledBeforeEntry = new AbortController();
  cancelledBeforeEntry.abort();
  assert.equal((await capture.captureOwnerTurn(source, cancelledBeforeEntry.signal)).status, "failed");
  assert.equal(clocks.length, 0);
  const pending = capture.captureOwnerTurn(source);
  await launched.promise;
  const caller = new AbortController();
  const queued = capture.captureOwnerTurn(turn(2, "I chose June for the Atlas renewal."), caller.signal);
  try {
    assert.deepEqual(clocks.map(({ delay }) => delay), [8_000, 8_000]);
    caller.abort();
    assert.equal((await queued).status, "failed");
    clocks[0].controller.abort();
    assert.equal((await pending).status, "failed");
    await capture.settled();
    assert.equal(calls, 1);
    held.resolve(response([candidate(source)]));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(store.readMeta(explicitReceipts), undefined);
    assert.deepEqual(store.search({ query: "Atlas", currentOnly: true }), []);
  } finally {
    for (const { controller } of clocks) controller.abort();
    held.resolve(response());
  }
});

test("saturated batches subdivide and a saturated single turn stays pending", async t => {
  const first = turn(1, "I chose May for the Atlas renewal.");
  const second = turn(2, "The April budget is signed.");
  const seen = [];
  const bulkStarted = Promise.withResolvers();
  const heldBulk = Promise.withResolvers();
  let saturateSecond = true;
  const { capture, store } = setup(t, {
    complete: async messages => {
      const ids = memoryCalls(messages);
      seen.push(ids);
      if (ids.length > 1) {
        bulkStarted.resolve();
        return heldBulk.promise;
      }
      if (ids[0] === 2 && saturateSecond) return response(Array(12).fill(candidate(first)));
      return response();
    },
  });
  const read = async after => [first, second].filter(row => row.seq > after);
  const pending = capture.captureRecentMemory(read);
  try {
    await bulkStarted.promise;
    assert.deepEqual(await capture.captureOwnerTurn(first), { status: "saved", added: 0, superseded: 0, dropped: 0 });
    assert.deepEqual(JSON.parse(store.readMeta(explicitReceipts)), [1]);
  } finally {
    heldBulk.resolve(response(Array(12).fill(candidate(first))));
  }
  assert.deepEqual(await pending, { status: "failed", through: 1, added: 0, superseded: 0 });
  assert.equal(store.readMeta(cursor), "1");
  assert.equal(store.stats().count, 0);
  saturateSecond = false;
  assert.deepEqual(await capture.captureRecentMemory(read), { status: "complete", through: 2, added: 0, superseded: 0 });
  assert.deepEqual(seen, [[1, 2], [1], [2], [2]]);
});
