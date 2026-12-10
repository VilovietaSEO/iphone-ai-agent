import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { z } from "zod";
import { memoryStore } from "../adapters/memory-store.mjs";
import { createWorker } from "../imessage/worker.mjs";
import { createPermissionRouter } from "../permission/permission-router.mjs";
import { createHarnessBroker, HarnessOperationBlocked } from "./broker.mjs";
import { createLocalRuntime } from "./local-runtime.mjs";
import { createHarnessContinuation } from "./messages-continuation.mjs";
import { createHarnessRunStore } from "./run-store.mjs";

const owner = { chatId: 41 };
const visitor = { chatId: 99 };
const runtimeTime = 1_800_000_000_000;
const approvalCode = /Approve permission ([0-9a-f]{12})/u;
const approve = code => `Approve permission ${code}`;
const timeout = 6000;

async function fixture(t) {
  const temporary = await mkdtemp(join(tmpdir(), "iphone-messages-continuation-"));
  let instant = runtimeTime;
  const now = () => instant;
  const runStore = createHarnessRunStore({ dataDir: temporary, now });
  const opened = [runStore];
  let note;
  const stateStore = memoryStore({
    async call(name, args) {
      if (name === "memory_get") {
        return note ? { ok: true, note: structuredClone(note) } : { ok: false, error: "note not found" };
      }
      assert.equal(name, "memory_put");
      if (note) assert.equal(args.baseRevision, note.revision);
      note = { revision: (note?.revision ?? 0) + 1, path: `${args.path}.md`, content: args.content };
      return { ok: true, note: { revision: note.revision, path: note.path } };
    },
  }, { vault: "Test Fixture", path: "local/state", owner: "+15551230000", zone: "America/Denver" });
  await stateStore.provision(0);
  const output = [];
  const attempts = [];
  const logs = [];
  const effects = [];
  const activeContexts = [];
  const events = new EventEmitter();
  const workers = [];
  let code = 0;
  let holdEffect;
  let holdUnrelated;
  let holdFinal;
  let failApprovalDelivery = false;
  let failFinalDelivery = false;
  const record = (text, chatId) => {
    const item = { text, chatId };
    output.push(item);
    events.emit("message", item);
  };
  t.after(async () => {
    await Promise.all(workers.map(worker => worker.shutdown({ timeoutMs: 30 })));
    for (const store of opened) store.close();
    await rm(temporary, { recursive: true });
  });

  async function message(predicate) {
    const signal = AbortSignal.timeout(timeout - 1000);
    for (;;) {
      const found = output.find(predicate);
      if (found) return found;
      await once(events, "message", { signal });
    }
  }

  function launch({ realGuest = false, reopen = false, judge, writeCheckIn } = {}) {
    const store = reopen ? createHarnessRunStore({ dataDir: temporary, now }) : runStore;
    if (reopen) opened.push(store);
    const continuation = createHarnessContinuation({ store, now });
    const router = createPermissionRouter({ adapters: [continuation.adapter], now,
      makeCode: () => (++code).toString(16).padStart(12, "0") });
    const broker = createHarnessBroker({ store, authorize: continuation.authorize,
      verifyAuthorization: continuation.verifyAuthorization, operations: [{
        name: "fixture.record", description: "Record a disposable fixture value.",
        effect: "write", approval: "required",
        schema: z.strictObject({ id: z.enum(["one", "two"]) }),
        async run({ id }, context) {
          if (holdEffect) {
            holdEffect.entered.resolve();
            await holdEffect.release.promise;
          }
          if (!await context.verifyAuthorization()) throw new HarnessOperationBlocked();
          effects.push(id);
          return { id };
        },
      }] });
    const worker = createWorker({
      store: stateStore, now, permissionRouter: router, harnessContinuation: continuation, log: line => logs.push(line), judge, writeCheckIn,
      assistant: {
        async reply(_state, text, { permissionChat, harnessTurn, signal, activeRequests }) {
          activeContexts.push({ chatId: permissionChat, requests: activeRequests() });
          if (text === "Hold unrelated" && holdUnrelated) {
            holdUnrelated.entered.resolve();
            await holdUnrelated.release.promise;
            signal.throwIfAborted();
          }
          if (!text.startsWith("Run fixture")) return "Unrelated reply.";
          const ids = text.endsWith("twice") ? ["one", "two"] : ["one"];
          const actor = { kind: "messages", chatId: permissionChat };
          const source = `
            const values = [];
            for (const id of ${JSON.stringify(ids)}) {
              try { values.push((await callTool("fixture.record", {id})).id); }
              catch { values.push("blocked"); }
            }
            finish(values);
          `;
          const run = store.createRun({ actor, backend: "local", source,
            request: { language: "javascript", code: source, backend: "local" } });
          const guest = continuation.forRun(broker, { actor, backend: "local", runId: run.runId }, harnessTurn);
          let values;
          if (realGuest) {
            values = await createLocalRuntime().run({
              ...guest, language: "javascript", runId: run.runId, source, workspace: temporary, signal,
            });
          } else {
            values = [];
            for (const [index, id] of ids.entries()) {
              const result = await guest.onOperation({ kind: "operation", sequence: index + 1,
                name: "fixture.record", args: { id } }, { signal });
              values.push(result.ok ? result.value.id : "blocked");
            }
          }
          if (holdFinal) {
            holdFinal.entered.resolve();
            await holdFinal.release.promise;
            signal.throwIfAborted();
          }
          return `Fixture result: ${values.join(", ")}.`;
        },
      },
      async send(text, attachment, { chatId } = {}) {
        assert.equal(attachment, undefined);
        attempts.push({ text, chatId });
        if (failFinalDelivery && text.startsWith("Fixture result:")) throw new Error("Final acceptance is unknown.");
        const match = approvalCode.exec(text);
        if (match && text.includes("Do you approve?")) {
          const { state } = await stateStore.load();
          const pending = state.permissionRouting.requests.find(item => item.code === match[1]);
          assert.equal(pending?.chatId, chatId);
          assert.equal(pending?.status, "pending");
          const { runId, sequence, operationId, digest } = JSON.parse(pending.payload);
          const operation = store.readOperation({ runId, actor: { kind: "messages", chatId }, sequence });
          assert.equal(operation.operationId, operationId);
          assert.equal(operation.digest, digest);
          if (failApprovalDelivery) throw new Error("Fixture Messages delivery is unconfirmed.");
        }
        record(text, chatId);
      },
    });
    workers.push(worker);
    return { worker, router };
  }

  async function pending(index = 0) {
    const texts = () => output.filter(item => item.text.startsWith("Allow ") && approvalCode.test(item.text));
    await message(() => Boolean(texts()[index]));
    const item = texts()[index];
    assert.equal(item.chatId, owner.chatId);
    return approvalCode.exec(item.text)[1];
  }

  return { launch, pending, runStore, stateStore, message, output, attempts, logs, effects, activeContexts,
    advance: milliseconds => { instant += milliseconds; },
    failPrompt: () => { failApprovalDelivery = true; },
    failFinal: () => { failFinalDelivery = true; },
    pauseUnrelated: () => (holdUnrelated = { entered: Promise.withResolvers(), release: Promise.withResolvers() }),
    pauseFinal: () => (holdFinal = { entered: Promise.withResolvers(), release: Promise.withResolvers() }),
    pauseEffect: () => (holdEffect = { entered: Promise.withResolvers(), release: Promise.withResolvers() }) };
}

async function assertSequentialApproval(t, realGuest) {
  const f = await fixture(t);
  const { worker } = f.launch({ realGuest });
  const original = worker.arrive(1, "Run fixture twice", owner);
  const first = await f.pending();
  assert.equal(f.effects.length, 0);
  await worker.arrive(2, approve(first), visitor);
  assert.match(f.output.at(-1).text, /no longer pending in this chat/u);
  assert.equal(f.output.at(-1).chatId, visitor.chatId);
  await worker.arrive(3, "How is the weather?", owner);
  assert.deepEqual(f.output.at(-1), { text: "Unrelated reply.", chatId: owner.chatId });
  assert.equal(f.effects.length, 0);
  await worker.arrive(4, approve(first), owner);

  const second = await f.pending(1);
  assert.notEqual(first, second);
  assert.deepEqual(f.effects, ["one"]);
  await worker.arrive(5, approve(first), owner);
  assert.match(f.output.at(-1).text, /already (?:used|received)/u);
  await worker.arrive(6, approve(second), owner);
  assert.equal((await original).receipt.outcome, "accepted");
  assert.deepEqual(await worker.shutdown(), { disposition: "drained" });
  assert.deepEqual(f.effects, ["one", "two"]);
  assert.deepEqual(f.output.filter(item => item.text.startsWith("Fixture result")), [
    { text: "Fixture result: one, two.", chatId: owner.chatId },
  ]);
  assert.equal(f.output.some(item => item.text === "The approved code operation completed."), false);
  const { state } = await f.stateStore.load();
  assert.deepEqual(state.permissionRouting.requests.map(item => item.status), ["confirmed", "confirmed"]);
}

test("the Messages worker continues two exact approvals and delivers one final reply", { timeout }, t =>
  assertSequentialApproval(t, false));

test("a late opening draft cannot displace the pending approval in Messages", { timeout }, async t => {
  const f = await fixture(t);
  const opening = Promise.withResolvers();
  const { worker } = f.launch({ writeCheckIn: () => opening.promise });
  const original = worker.arrive(1, "Run fixture", owner);
  await f.pending();
  opening.resolve({ text: "Late opening draft." });
  await new Promise(resolve => setImmediate(resolve));
  await worker.arrive(2, "I approve.", owner);
  assert.equal((await original).receipt.outcome, "accepted");
  assert.deepEqual(f.effects, ["one"]);
  assert.ok(f.output.every(item => item.text !== "Late opening draft."));
});

test("the Messages worker continues the same isolated Mac guest across two exact approvals", {
  timeout, skip: process.platform !== "darwin",
}, t => assertSequentialApproval(t, true));

test("unknown final Messages acceptance keeps the confirmed operation receipt and does not resend", { timeout }, async t => {
  const f = await fixture(t);
  const { worker } = f.launch();
  f.failFinal();
  const original = worker.arrive(1, "Run fixture", owner);
  await worker.arrive(2, approve(await f.pending()), owner);
  const outcome = await original;
  assert.deepEqual(outcome.receipt, { outcome: "unknown", totalParts: 1, acceptedParts: 0 });
  assert.equal(outcome.receiptPersisted, true);
  await worker.arrive(3, "Permission status", owner);
  assert.match(f.output.at(-1).text, /Code workspace operation .* confirmed/u);
  await worker.shutdown();
  const { state } = await f.stateStore.load();
  assert.match(state.history.at(-1).assistant, /Messages receipt unknown/u);
  assert.deepEqual(f.attempts.filter(item => item.text.startsWith("Fixture result")), [
    { text: "Fixture result: one.", chatId: owner.chatId },
  ]);
  assert.equal(f.attempts.some(item => item.text === "The approved code operation completed."), false);
  assert.ok(f.logs.some(line => line.includes("final code reply has an incomplete Messages receipt")));
  assert.deepEqual(f.effects, ["one"]);
});

test("plain Stop cancels the original waiting code even while another chat has work", { timeout }, async t => {
  const f = await fixture(t);
  const { worker } = f.launch({ judge: async (_kind, prompt) => prompt.endsWith("\nStop") ? "stop" : "separate" });
  const original = worker.arrive(1, "Run fixture", owner);
  const code = await f.pending();
  await worker.arrive(2, "Stop", visitor);
  assert.deepEqual(f.output.at(-1), { text: "Unrelated reply.", chatId: visitor.chatId });
  const hold = f.pauseUnrelated();
  const unrelated = worker.arrive(3, "Hold unrelated", visitor);
  await hold.entered.promise;
  await worker.arrive(4, "Stop", owner);
  assert.equal((await original).disposition, "aborted");
  hold.release.resolve();
  assert.equal((await unrelated).receipt.outcome, "accepted");
  assert.equal(f.output.some(item => item.text === "Unrelated reply." && item.chatId === visitor.chatId), true);
  await worker.arrive(5, approve(code), owner);
  await worker.shutdown();
  assert.equal(f.effects.length, 0);
  assert.equal(f.output.filter(item => item.text === "Stopped." && item.chatId === owner.chatId).length, 1);
  assert.equal(f.output.some(item => item.text.startsWith("Fixture result")), false);
  assert.match(f.output.at(-1).text, /no longer pending in this chat/u);
});

test("another chat cannot steer a code turn after the last frame and before the final reply", { timeout }, async t => {
  const f = await fixture(t);
  const steering = [];
  const { worker } = f.launch({ judge: async (_kind, prompt) => {
    steering.push(prompt);
    return prompt.endsWith("\nStop") ? "stop" : "add";
  } });
  const hold = f.pauseFinal();
  const original = worker.arrive(1, "Run fixture", owner);
  try {
    await worker.arrive(2, approve(await f.pending()), owner);
    await hold.entered.promise;
    assert.deepEqual(f.effects, ["one"]);
    await worker.arrive(3, "Add this detail", visitor);
    await worker.arrive(4, "Stop", visitor);
    assert.deepEqual(steering, []);
    assert.deepEqual(f.activeContexts.filter(item => item.chatId === visitor.chatId).map(item => item.requests), [[], []]);
    assert.deepEqual(f.output.filter(item => item.chatId === visitor.chatId), [
      { text: "Unrelated reply.", chatId: visitor.chatId },
      { text: "Unrelated reply.", chatId: visitor.chatId },
    ]);
  } finally {
    hold.release.resolve();
  }
  assert.equal((await original).receipt.outcome, "accepted");
  await worker.shutdown();
  assert.deepEqual(f.output.filter(item => item.chatId === owner.chatId).slice(1), [
    { text: "Fixture result: one.", chatId: owner.chatId },
  ]);
});

test("the host task seam requires the current revision and invokes only the existing state-owned task tools", { timeout }, async t => {
  const f = await fixture(t);
  const { worker } = f.launch();
  const { revision } = await f.stateStore.load();
  const rejected = await worker.serializeOwnerState({ expectedRevision: revision, name: "gmail_send", args: {} });
  assert.deepEqual(rejected, { status: "blocked", revision });
  const wrote = await worker.serializeOwnerState({
    expectedRevision: revision, name: "todo_add", args: { title: "Fixture task" },
  });
  assert.equal(wrote.status, "confirmed");
  assert.equal(wrote.result.item.title, "Fixture task");
  const stale = await worker.serializeOwnerState({
    expectedRevision: revision, name: "todo_complete", args: { id: wrote.result.item.id },
  });
  assert.deepEqual(stale, { status: "stale", revision: wrote.revision });
  const list = await worker.serializeOwnerState({ expectedRevision: wrote.revision, name: "todo_list", args: {} });
  assert.equal(list.result.items.length, 1);
  assert.equal(list.revision, wrote.revision);
});

test("a declined, expired, or unconfirmed prompt never executes its held frame", { timeout }, async t => {
  const f = await fixture(t);
  const { worker } = f.launch();
  const first = worker.arrive(1, "Run fixture", owner);
  const code = await f.pending();
  await worker.arrive(2, `Decline permission ${code}`, owner);
  await first;
  const next = worker.arrive(3, "Run fixture", owner);
  const expiredCode = await f.pending(1);
  f.advance(31 * 60_000);
  await worker.arrive(4, approve(expiredCode), owner);
  await next;
  f.failPrompt();
  await worker.arrive(5, "Run fixture", owner);
  await worker.shutdown();
  assert.equal(f.effects.length, 0);
  assert.equal(f.output.filter(item => item.text === "Fixture result: blocked.").length, 3);
  const { state } = await f.stateStore.load();
  assert.equal(state.permissionRouting.requests.some(item => item.status === "pending"), false);
});

test("revocation during the actual operation check blocks it before the synthetic write", { timeout }, async t => {
  const f = await fixture(t);
  const { worker } = f.launch();
  const hold = f.pauseEffect();
  const original = worker.arrive(1, "Run fixture", owner);
  await worker.arrive(2, approve(await f.pending()), owner);
  await hold.entered.promise;
  await worker.arrive(3, "Revoke permissions", owner);
  hold.release.resolve();
  await original;
  await worker.shutdown();
  assert.equal(f.effects.length, 0);
  assert.equal(f.output.at(-1).text, "Fixture result: blocked.");
  assert.equal(f.output.some(item => item.text === "The approved code operation stopped before dispatch."), false);
});

test("a new worker without its predecessor's guest reports stopped and never restarts a pending operation", { timeout }, async t => {
  const f = await fixture(t);
  void f.launch().worker.arrive(1, "Run fixture", owner).catch(() => {});
  const code = await f.pending();
  const { worker } = f.launch({ reopen: true });
  await worker.arrive(2, approve(code), owner);
  const receipt = await f.message(item => item.text === "The approved code operation stopped before dispatch.");
  assert.equal(receipt.chatId, owner.chatId);
  await worker.arrive(3, approve(code), owner);
  assert.equal(f.effects.length, 0);
  assert.match(f.output.at(-1).text, /no longer pending/u);
});

test("a new worker reconciles a claimed operation from its durable receipt rather than redispatching", { timeout }, async t => {
  const f = await fixture(t);
  const original = f.launch();
  void original.worker.arrive(1, "Run fixture", owner).catch(() => {});
  const code = await f.pending();
  // Represent loss after the exact owner approval and durable claim, before the receipt was saved.
  const { state, revision } = await f.stateStore.load();
  const { dispatch } = original.router.command(state, { action: "approve", code }, owner.chatId);
  const { authority: _authority, ...ref } = JSON.parse(dispatch.payload);
  const actor = { kind: "messages", chatId: owner.chatId };
  const claim = f.runStore.claimOperation({ actor, ref, approval: "owner-approved" });
  assert.equal(claim.state, "claimed");
  await f.stateStore.save(state, revision);
  const { worker } = f.launch({ reopen: true });
  await worker.arrive(2, approve(code), owner);
  assert.match(f.output.at(-1).text, /couldn.t confirm whether the approved code operation completed/u);
  assert.equal(f.output.at(-1).chatId, owner.chatId);
  f.runStore.settleOperation({ actor, ref, claimId: claim.claimId, outcome: "confirmed" });
  await worker.arrive(3, approve(code), owner);
  assert.equal(f.output.at(-1).text, "The approved code operation completed.");
  assert.equal(f.effects.length, 0);
});
