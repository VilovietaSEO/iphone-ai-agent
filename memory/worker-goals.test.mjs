import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { memoryStore } from "../adapters/memory-store.mjs";
import { chooseMemoryBackend } from "./choose-memory-backend.mjs";
import { calendarAccountKey, calendarSourceKey, mergeCalendar } from "../autonomy/on-time.mjs";

const path = "test/worker-state";
const owner = "+15555550142";
const zone = "America/Denver";
const record = index => ({
  id: randomUUID(), title: `Goal ${index}`, asked: `Start goal ${index}`, objective: "Complete the assigned work.",
  status: "active", steps: 0, failures: 0, createdAt: index, updatedAt: index, notes: "Waiting.", resumeAt: 10_000 + index,
});
const snapshot = goals => ({ version: 1, owner, zone, cursor: 5, tasks: [], history: [], autonomy: { goals } });

test("local goal rows preserve legacy goals and waits across restart, beyond the note size limit", async t => {
  const dataDir = mkdtempSync(join(tmpdir(), "worker-goals-"));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const open = () => {
    const { database, memoryPort, localState } = chooseMemoryBackend({ backend: "local", dataDir, mcp: {}, statePath: path });
    t.after(() => { if (database.isOpen) database.close(); });
    return { database, memoryPort, store: memoryStore(memoryPort, { path, owner, zone, localState }) };
  };
  const first = open();
  const legacy = [record(1), { ...record(2), status: "done", deliveryOutcome: "accepted" }];
  await first.memoryPort.call("memory_put", { path, content: JSON.stringify(snapshot(legacy)) });
  const initial = await first.store.load();
  assert.deepEqual(initial.state.autonomy.goals, legacy);
  const goals = [...legacy, ...Array.from({ length: 40 }, (_, i) => ({ ...record(i + 3), notes: "x".repeat(2900) }))];
  const written = await first.store.save({ ...initial.state, autonomy: { goals } }, initial.revision);
  assert.ok(Buffer.byteLength(JSON.stringify(written.state)) > 85_000);
  assert.deepEqual(JSON.parse((await first.memoryPort.call("memory_get", { path })).note.content).autonomy.goals, []);
  assert.equal(first.database.prepare("SELECT count(*) AS count FROM worker_goals WHERE state_path = ?").get(path).count, goals.length);
  first.database.close();

  const second = open();
  const read = await second.store.load();
  assert.equal(read.revision, written.revision);
  assert.deepEqual(read.state.autonomy.goals, goals);
  const remaining = goals.slice(1);
  await assert.rejects(second.store.save(snapshot(remaining), initial.revision), /revision changed/);
  assert.deepEqual((await second.store.load()).state.autonomy.goals, goals);
  await assert.rejects(second.store.save(snapshot([...remaining, remaining[0]]), read.revision), /write unconfirmed/);
  assert.deepEqual(await second.store.load(), read);
  await second.store.save(snapshot(remaining), read.revision);
  assert.deepEqual((await second.store.load()).state.autonomy.goals, remaining);
  assert.equal(second.database.prepare("SELECT count(*) AS count FROM worker_goals WHERE goal_id = ?").get(goals[0].id).count, 0);
});

test("auto mode restores a missing legacy worker once and keeps new goals off the replica", async t => {
  const dataDir = mkdtempSync(join(tmpdir(), "replicated-worker-goals-"));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const legacy = record(1);
  const requests = [];
  const mcp = { async call(name, args) {
    requests.push([name, args.path]);
    if (name === "memory_get" && args.path === path) {
      return { ok: true, note: { path, revision: 4, content: JSON.stringify(snapshot([legacy])) } };
    }
    return { ok: false, error: "note not found" };
  } };
  const { database, memoryPort, localState, replicated } = chooseMemoryBackend({
    backend: "auto", dataDir, mcp, vault: "Test", statePath: path, paths: [path],
  });
  t.after(() => { replicated.stop(); database.close(); });
  database.prepare("INSERT INTO outbox (path, queued_revision, queued_at) VALUES (?, 1, 1)").run(path);
  await replicated.start();
  const store = memoryStore(memoryPort, { path, owner, zone, localState });
  const restored = await store.load();
  assert.deepEqual(restored.state.autonomy.goals, [legacy]);
  const next = record(2);
  await store.save(snapshot([legacy, next]), restored.revision);
  assert.deepEqual((await store.load()).state.autonomy.goals, [legacy, next]);
  assert.deepEqual(requests, [["memory_get", path]]);
});

test("existing scheduler and calendar state survives a local load, refresh, save and restart", async t => {
  const dataDir = mkdtempSync(join(tmpdir(), "worker-state-compat-"));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const open = () => {
    const { database, memoryPort, localState } = chooseMemoryBackend({ backend: "local", dataDir, mcp: {}, statePath: path });
    t.after(() => { if (database.isOpen) database.close(); });
    return { database, memoryPort, store: memoryStore(memoryPort, { path, owner, zone, localState }) };
  };
  const time = 1_800_000_000_000;
  const account = "fixture";
  const primary = calendarSourceKey(account, "primary");
  const secondary = calendarSourceKey(account, "secondary");
  const event = (key, source, offset) => ({
    key, title: key, start: time + offset, end: time + offset + 60_000,
    calendarAccountKey: calendarAccountKey(account), calendarSourceKey: source,
    calendarEventKey: "b".repeat(32), calendarReminderKey: "c".repeat(32), reminded: [30],
  });
  const same = event("same", primary, 30_000);
  const removed = event("removed", primary, 40_000);
  const unchecked = event("unchecked", secondary, 50_000);
  const task = { id: randomUUID(), title: "Review", instruction: "Review the fixture.",
    firstAt: new Date(time).toISOString(), enabled: true, frequency: "daily", category: "watch", nextAt: time,
    lastCheck: { sources: ["Calendar"], notice: "quiet", result: "No updates." } };
  const saved = {
    ...snapshot([record(1)]), tasks: [task], credentialApprovalChat: 3, onboarding: { stage: "completed" },
    autonomy: {
      goals: [record(1)], calendar: { syncedAt: time - 1000, events: [same, removed, unchecked] },
      calendarMoveReceipts: [{ event: "a".repeat(64), start: same.start, end: same.end, attemptedAt: time }],
      gate: { lastCheckInAt: time, log: [{ at: time, kind: "watch", summary: "Checked.", checkIn: true }] },
      discretionaryReviews: [{ slot: time, outcome: "quiet", reason: "next_rundown",
        verifiedEvidence: { url: "https://example.com", excerpts: ["Fixture"] } }],
    },
  };
  const first = open();
  await first.memoryPort.call("memory_put", { path, content: JSON.stringify(saved) });
  const loaded = await first.store.load();
  assert.deepEqual(loaded.state, saved);
  const { calendarAccountKey: accountKey } = same;
  const refreshed = mergeCalendar(saved.autonomy.calendar,
    [{ key: same.key, title: "Renamed", start: same.start, end: same.end, calendarAccountKey: accountKey }],
    time, { completeAccounts: new Set([accountKey]), completeSources: new Set([primary]) });
  assert.deepEqual(refreshed.events, [{ ...same, title: "Renamed" }, unchecked]);
  const next = { ...loaded.state, autonomy: { ...loaded.state.autonomy, calendar: refreshed } };
  await first.store.save(next, loaded.revision);
  first.database.close();
  assert.deepEqual((await open().store.load()).state, next);
});
