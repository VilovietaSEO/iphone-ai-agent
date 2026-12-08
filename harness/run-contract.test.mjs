import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  finalFrameSchema, maximumArtifactBytes, maximumFrameBytes, maximumOperations,
  operationFrameSchema, operationResultSchema, runCodeSchema, runReceiptSchema, runResultSchema,
} from "./run-contract.mjs";
import { createHarnessRunStore } from "./run-store.mjs";

const actor = { kind: "messages", chatId: 12345 };
const otherActor = { kind: "messages", chatId: 54321 };
const originalSource = "print('owner-only synthetic source')";
const scriptRevision = "ab".repeat(32);

function fixture(t) {
  const dataDir = mkdtempSync(join(tmpdir(), "harness-store-test-"));
  const connectionClosers = [];
  t.after(() => {
    for (const close of connectionClosers.reverse()) close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  return {
    dataDir,
    open(options = {}) {
      const store = createHarnessRunStore({ dataDir, ...options });
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        store.close();
      };
      connectionClosers.push(close);
      return { store, close };
    },
  };
}

function createRun(store, backend = "local") {
  return store.createRun({ actor, request: { language: "python", code: originalSource }, backend });
}

function recordEffect(store, runId, args = { target: "synthetic fixture" }, sequence = 1) {
  return store.recordOperation({
    actor, runId, effect: "write", binding: { endpoint: "account.test", revision: 9 },
    frame: { kind: "operation", sequence, name: "services.update", args },
  });
}

function operationRef({ runId, operationId, sequence, digest }) {
  return { runId, operationId, sequence, digest };
}

test("run_code accepts the same three strict language requests on either backend", () => {
  for (const language of ["python", "javascript", "typescript"]) {
    for (const backend of ["local", "remote"]) {
      assert.deepEqual(runCodeSchema.parse({ language, code: "code", backend }), { language, code: "code", backend });
    }
  }
  assert.equal(runCodeSchema.parse({ language: "python", code: "pass" }).backend, "auto");
  const script = { skill: "calendar-tools", revision: scriptRevision, script: "daily.py", args: ["tomorrow"] };
  assert.deepEqual(runCodeSchema.parse({ language: "python", code: script }).code, script);
  for (const code of [
    { ...script, script: "../../bin/shell" },
    { ...script, script: "/bin/bash" },
    { ...script, revision: "mutable-latest" },
    { ...script, executable: "arbitrary" },
    { ...script, args: [{ executable: "/bin/bash" }] },
    "😀".repeat(8193),
  ]) assert.equal(runCodeSchema.safeParse({ language: "python", code }).success, false);
  assert.equal(runCodeSchema.safeParse({ language: "python", code: "pass", actor }).success, false);
  assert.equal(runCodeSchema.safeParse({ language: "shell", code: "echo no" }).success, false);
  assert.equal(runCodeSchema.safeParse({ language: "javascript", code: "1", backend: "unrestricted" }).success, false);
});

test("wire frames reject untrusted actor fields, deep JSON and oversized UTF-8", () => {
  const operation = { kind: "operation", sequence: 1, name: "files.read", args: { label: "test" } };
  assert.deepEqual(operationFrameSchema.parse(operation), operation);
  const goodResult = { kind: "result", sequence: 1, ok: true, value: [1, null, { inside: true }] };
  assert.deepEqual(operationResultSchema.parse(goodResult), goodResult);
  assert.deepEqual(finalFrameSchema.parse({ kind: "final", value: null }), { kind: "final", value: null });
  assert.equal(operationFrameSchema.safeParse({ ...operation, actor }).success, false);
  assert.equal(operationFrameSchema.safeParse({ ...operation, args: [] }).success, false);
  assert.equal(operationFrameSchema.safeParse({ ...operation, name: "shell -c" }).success, false);
  assert.equal(operationFrameSchema.safeParse({ ...operation, sequence: maximumOperations + 1 }).success, false);
  assert.equal(operationResultSchema.safeParse({ kind: "result", sequence: 1, ok: false, error: "😀".repeat(193) }).success, false);
  assert.equal(finalFrameSchema.safeParse({ kind: "final", value: "😀".repeat(maximumFrameBytes / 4) }).success, false);
  const loop = {};
  loop.self = loop;
  assert.equal(finalFrameSchema.safeParse({ kind: "final", value: loop }).success, false);
  assert.equal(runResultSchema.safeParse({ summary: "😀".repeat(1025) }).success, false);
});

test("run and operation binding survives reopening, isolates actors and rejects a changed operation", t => {
  const vault = fixture(t);
  const { store, close } = vault.open();
  const local = createRun(store);
  const remote = createRun(store, "remote");
  assert.equal(local.sourceHash, remote.sourceHash);
  assert.notEqual(local.runId, remote.runId);
  assert.equal(store.readRun({ actor, runId: remote.runId }).backend, "remote");
  assert.throws(() => store.createRun({
    actor, backend: "local", request: { language: "python", backend: "remote", code: originalSource },
  }), /backend does not match/);
  assert.throws(() => store.createRun({
    actor, backend: "local", request: { language: "python", code: originalSource }, source: "print('different')",
  }), /source does not match/);

  assert.throws(() => recordEffect(store, local.runId, {}, 2), /out of order/);
  const initial = recordEffect(store, local.runId, { a: true, b: "synthetic target" });
  const unchanged = recordEffect(store, local.runId, { b: "synthetic target", a: true });
  assert.deepEqual(unchanged, initial);
  assert.deepEqual(store.readAudit({ actor, runId: local.runId }).map(row => row.outcome), ["pending"]);
  close();

  const { store: restored } = vault.open();
  assert.deepEqual(restored.readRun({ actor, runId: local.runId }), local);
  assert.deepEqual(restored.readOperation({ runId: local.runId, actor, sequence: 1 }), initial);
  assert.throws(() => restored.readRun({ actor: otherActor, runId: local.runId }), /unavailable/);
  assert.throws(() => restored.readAudit({ actor: otherActor, runId: local.runId }), /unavailable/);
  assert.throws(() => recordEffect(restored, local.runId, { b: "changed", a: true }), /different inputs/);
  assert.throws(() => restored.claimOperation({
    actor, ref: { ...operationRef(initial), digest: "00".repeat(32) }, approval: "owner-approved",
  }), /identity/);
  const folder = join(vault.dataDir, "harness-runs");
  assert.equal(statSync(folder).mode & 0o077, 0);
  assert.equal(statSync(join(folder, "runs.sqlite3")).mode & 0o077, 0);
});

test("a durable write claim is single-use across handles and resumes only from the exact settled result", t => {
  const vault = fixture(t);
  const { store: worker, close } = vault.open();
  const { store: reopened } = vault.open();
  const { runId } = createRun(worker);
  const ref = operationRef(recordEffect(worker, runId));

  const claim = worker.claimOperation({ actor, ref, approval: "owner-approved" });
  assert.equal(claim.state, "claimed");
  assert.equal(claim.receipt.approval, "owner-approved");
  close();

  const reread = reopened.claimOperation({ actor, ref, approval: "owner-approved" });
  assert.equal(reread.state, "unknown");
  assert.equal(reread.claimId, undefined);
  for (const outcome of ["completed", "blocked", "cancelled"]) {
    assert.throws(() => reopened.finishRun({ actor, runId, outcome }), /requires an unknown outcome/);
  }
  const result = { reply: "private result for this paused operation" };
  const recorded = reopened.settleOperation({
    actor, ref, claimId: claim.claimId, outcome: "confirmed", result, retainResult: true,
  });
  assert.equal(recorded.outcome, "confirmed");
  assert.equal(reopened.settleOperation({
    actor, ref, claimId: claim.claimId, outcome: "confirmed", result, retainResult: true,
  }).resultHash, recorded.resultHash);
  assert.throws(() => reopened.settleOperation({
    actor, ref, claimId: claim.claimId, outcome: "unknown",
  }), /different terminal receipt/);
  assert.deepEqual(reopened.claimOperation({ actor, ref, approval: "owner-approved" }), {
    state: "confirmed", receipt: recorded, result,
  });

  const audit = reopened.readAudit({ actor, runId });
  assert.deepEqual(audit.map(row => row.outcome), ["pending", "claimed", "confirmed"]);
  assert.deepEqual(audit.map(row => row.argsHash), Array(3).fill(recorded.argsHash));
  assert.doesNotMatch(JSON.stringify(audit), /paused operation|synthetic fixture|owner-only synthetic source|"chatId":|"claimId":/);
});

test("declines cannot dispatch and unknown write receipts remain terminal", t => {
  const { store } = fixture(t).open();
  const { runId } = createRun(store);
  const denied = operationRef(recordEffect(store, runId));
  assert.equal(store.claimOperation({ actor, ref: denied, approval: "denied" }).state, "blocked");
  assert.equal(store.claimOperation({ actor, ref: denied, approval: "owner-approved" }).state, "blocked");

  const uncertain = operationRef(recordEffect(store, runId, { different: true }, 2));
  const claim = store.claimOperation({ actor, ref: uncertain, approval: "owner-approved" });
  store.settleOperation({ actor, ref: uncertain, claimId: claim.claimId, outcome: "unknown" });
  assert.equal(store.claimOperation({ actor, ref: uncertain, approval: "owner-approved" }).state, "unknown");
  assert.equal(store.finishRun({ actor, runId, outcome: "unknown" }).outcome, "unknown");
  assert.throws(() => recordEffect(store, runId, {}, 3), /finished/);
  assert.throws(() => store.finishRun({ actor, runId, outcome: "completed" }), /different terminal receipt/);
});

test("artifact references are bounded and actor-bound, and only the small result reaches the run receipt", t => {
  const { store } = fixture(t).open();
  const { runId } = createRun(store);
  const second = createRun(store, "remote");
  const bytes = Buffer.from("large-by-comparison private intermediate content");
  const ref = store.writeArtifact({ actor, runId, bytes, mediaType: "text/plain" });
  assert.deepEqual(store.readArtifact({ actor, runId, ref }), bytes);
  assert.throws(() => store.readArtifact({ actor: otherActor, runId, ref }), /unavailable/);
  assert.throws(() => store.readArtifact({ actor, runId: second.runId, ref }), /unavailable/);
  assert.throws(() => store.readArtifact({ actor, runId, ref: { ...ref, bytes: 0 } }), /does not match/);
  assert.throws(() => store.writeArtifact({
    actor, runId, bytes: Buffer.alloc(maximumArtifactBytes + 1), mediaType: "application/octet-stream",
  }), /byte limit/);
  assert.throws(() => store.finishRun({
    actor, runId: second.runId, outcome: "completed", result: { summary: "done", artifacts: [ref] },
  }), /unapproved artifact/);

  const receipt = store.finishRun({
    actor, runId, outcome: "completed", result: { summary: "done", artifacts: [ref] },
  });
  assert.deepEqual(runReceiptSchema.parse(receipt), receipt);
  assert.deepEqual(store.readReceipt({ actor, runId }), receipt);
  assert.deepEqual(receipt.result, { summary: "done", artifacts: [ref] });
  assert.doesNotMatch(JSON.stringify(receipt), /private intermediate content|owner-only synthetic source/);
  assert.throws(() => store.readReceipt({ actor: otherActor, runId }), /unavailable/);
});

test("persistence rejects registered credentials and symlinked databases", t => {
  const vault = fixture(t);
  const fixtureSecret = "synthetic-value-from-private-configuration";
  const { store } = vault.open({ scrub: value => value.replaceAll(fixtureSecret, "[redacted]") });
  const { runId } = createRun(store);
  assert.throws(() => store.createRun({
    actor, request: { language: "python", code: `print("${fixtureSecret}")` }, backend: "local",
  }), /registered credential/);
  assert.throws(() => recordEffect(store, runId, { fixtureSecret }), /registered credential/);
  assert.throws(() => store.finishRun({
    actor, runId, outcome: "completed", result: { summary: fixtureSecret },
  }), /registered credential/);

  const hostile = fixture(t);
  const databaseDir = join(hostile.dataDir, "harness-runs");
  mkdirSync(databaseDir, { mode: 0o700 });
  const outside = join(hostile.dataDir, "sentinel");
  writeFileSync(outside, "unchanged", { mode: 0o600 });
  symlinkSync(outside, join(databaseDir, "runs.sqlite3"));
  assert.throws(() => hostile.open(), /ELOOP|symbolic link/);
});

test("a changed on-disk input cannot dispatch an approved operation", t => {
  const vault = fixture(t);
  const { store } = vault.open();
  const { runId } = createRun(store);
  const ref = operationRef(recordEffect(store, runId));
  const storage = new DatabaseSync(join(vault.dataDir, "harness-runs", "runs.sqlite3"));
  try {
    storage.prepare("UPDATE harness_operations SET args_json = ? WHERE operation_id = ?")
      .run(JSON.stringify({ changed: true }), ref.operationId);
  } finally {
    storage.close();
  }
  assert.throws(() => store.claimOperation({ actor, ref, approval: "owner-approved" }), /digest check/);
  assert.deepEqual(store.readAudit({ actor, runId }).map(row => row.outcome), ["pending"]);
});

const escapedSyntheticValue = String.raw`private-test\value"with-escaping`;
const scrubSyntheticValue = value => value.replaceAll(escapedSyntheticValue, "[redacted]");

test("JSON serialization cannot hide registered credentials in request leaves, binding, results or keys", t => {
  const { store } = fixture(t).open({ scrub: scrubSyntheticValue });
  const { runId } = createRun(store);
  const denied = /registered credential/;
  assert.throws(() => store.createRun({
    actor, backend: "local", source: "pass",
    request: { language: "python", code: {
      skill: "example", revision: scriptRevision, script: "example.py", args: [escapedSyntheticValue],
    } },
  }), denied);
  assert.throws(() => recordEffect(store, runId, { nested: [{ leaf: escapedSyntheticValue }] }), denied);
  assert.throws(() => store.recordOperation({
    actor, runId, effect: "read", binding: { nested: [{ [escapedSyntheticValue]: true }] },
    frame: { kind: "operation", name: "files.read", sequence: 1, args: {} },
  }), denied);
  assert.deepEqual(store.readAudit({ actor, runId }), []);
  const ref = operationRef(recordEffect(store, runId));
  const { claimId } = store.claimOperation({ actor, ref, approval: "owner-approved" });
  assert.throws(() => store.settleOperation({
    actor, ref, claimId, outcome: "confirmed", retainResult: true,
    result: { nested: [{ [escapedSyntheticValue]: true }] },
  }), denied);
  assert.deepEqual(store.readAudit({ actor, runId }).map(row => row.outcome), ["pending", "claimed"]);
  store.settleOperation({ actor, ref, claimId, outcome: "confirmed", result: "done" });
  assert.throws(() => store.finishRun({
    actor, runId, outcome: "completed", result: { summary: escapedSyntheticValue },
  }), denied);
  assert.equal(store.readReceipt({ actor, runId }), null);
});

test("JSON artifacts inspect decoded keys and leaves and retain the approved original bytes", t => {
  const { store } = fixture(t).open({ scrub: scrubSyntheticValue });
  const { runId } = createRun(store);
  const artifact = bytes => store.writeArtifact({ actor, runId, mediaType: "application/json", bytes });
  for (const value of [{ nested: [escapedSyntheticValue] }, { nested: { [escapedSyntheticValue]: true } }]) {
    assert.throws(() => artifact(Buffer.from(JSON.stringify(value))), /registered credential/);
  }
  const overwritten = Buffer.from(`{"nested":{"field":${JSON.stringify(escapedSyntheticValue)},"field":"safe"}}`);
  assert.deepEqual(JSON.parse(overwritten.toString("utf8")), { nested: { field: "safe" } });
  assert.throws(() => artifact(overwritten), /registered credential/);
  assert.throws(() => artifact(Buffer.from('{"valid":}')), /not valid UTF-8 JSON/);
  assert.throws(() => artifact(Buffer.from([34, 255, 34])), /not valid UTF-8 JSON/);
  const original = Buffer.from('  { "z": [7], "a": true }\n');
  const ref = artifact(original);
  assert.deepEqual(store.readArtifact({ actor, runId, ref }), original);
});

function changeDatabase(vault, statement, ...parameters) {
  const database = new DatabaseSync(join(vault.dataDir, "harness-runs", "runs.sqlite3"));
  try {
    assert.equal(database.prepare(statement).run(...parameters).changes, 1);
  } finally {
    database.close();
  }
}

test("recovery checks the canonical retained result against the original operation receipt", t => {
  const vault = fixture(t);
  const { store, close } = vault.open();
  const { runId } = createRun(store);
  const ref = operationRef(recordEffect(store, runId));
  const { claimId } = store.claimOperation({ actor, ref, approval: "owner-approved" });
  const result = { a: ["original"], z: true };
  store.settleOperation({ actor, ref, claimId, outcome: "confirmed", result, retainResult: true });
  close();
  const { store: restored } = vault.open();
  const setResult = "UPDATE harness_operation_events SET retained_result_json = ? WHERE operation_id = ? AND stage = 'settle'";
  changeDatabase(vault, setResult, '{ "z" : true, "a": ["original"] }', ref.operationId);
  const expected = restored.claimOperation({ actor, ref, approval: "owner-approved" });
  assert.equal(expected.state, "confirmed");
  assert.deepEqual(expected.result, result);
  changeDatabase(vault, setResult, '{"z":true,"a":["altered"]}', ref.operationId);
  assert.throws(() => restored.claimOperation({ actor, ref, approval: "owner-approved" }), /receipt digest check/);
  assert.deepEqual(restored.readAudit({ actor, runId }).map(row => row.outcome), ["pending", "claimed", "confirmed"]);
});

test("a run receipt cannot cross its original run, actor, backend, source, language or result digest", t => {
  const vault = fixture(t);
  const { store } = vault.open();
  const { runId } = createRun(store);
  const otherRun = store.createRun({ actor: otherActor, request: { language: "python", code: "pass" }, backend: "remote" });
  const receipt = store.finishRun({ actor, runId, outcome: "completed", result: { summary: "original" } });
  assert.throws(() => store.readReceipt({ actor: otherActor, runId }), /unavailable/);
  const setReceipt = "UPDATE harness_run_receipts SET receipt_json = ? WHERE run_id = ?";
  for (const mismatch of [
    { actorHash: otherRun.actorHash },
    { runId: otherRun.runId },
    { backend: "remote" },
    { sourceHash: otherRun.sourceHash },
    { language: "javascript" },
    { startedAt: receipt.startedAt - 1 },
  ]) {
    changeDatabase(vault, setReceipt, JSON.stringify({ ...receipt, ...mismatch }), runId);
    assert.throws(() => store.readReceipt({ actor, runId }), /does not match its run/);
  }
  changeDatabase(vault, setReceipt, JSON.stringify({
    ...receipt, result: { ...receipt.result, summary: "altered" },
  }), runId);
  assert.throws(() => store.readReceipt({ actor, runId }), /result failed its digest check/);
  assert.throws(() => store.finishRun({
    actor, runId, outcome: "completed", result: { summary: "original" },
  }), /result failed its digest check/);
});
