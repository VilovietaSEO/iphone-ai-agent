import assert from "node:assert/strict";
import { test } from "node:test";
import { createAutonomy } from "./create-autonomy.mjs";
import { eventKey, rollUp, submit } from "./unprompted-text-gate.mjs";
import { createWorker } from "../imessage/worker.mjs";
import { stateSchema } from "./schedules.mjs";

const owner = "+15555550043";
const zone = "America/Denver";
const instant = Date.parse("2026-12-01T18:00:00Z");
const now = () => instant;
const payload = "Synthetic private delivery payload";
const errorMarker = "synthetic-private-error";
const fresh = () => ({ version: 1, owner, zone, cursor: 1, tasks: [], history: [] });

function memory(initial, reject = () => false) {
  let state = stateSchema.parse(initial);
  let revision = 1;
  const load = async () => ({ state: structuredClone(state), revision });
  return {
    load,
    async save(next, expected) {
      assert.equal(expected, revision);
      if (reject(next)) throw new Error(errorMarker);
      state = stateSchema.parse(next);
      revision++;
      return load();
    },
  };
}

test("a ready commissioned result reaches Messages before waiting for calendar inventory", async () => {
  const state = fresh();
  state.autonomy = {
    settings: { sweeps: false, learning: false, meetingPrep: false, meetingDebrief: false },
    goals: [{ id: "00000000-0000-4000-8000-000000000007", title: "Fixture research", asked: "Research two subjects.",
      objective: "Return verified details.", status: "ready", notes: "Research finished.", steps: 1, failures: 0,
      createdAt: instant, updatedAt: instant, text: payload, executionOutcome: "completed", deliveryOutcome: "pending" }],
  };
  const calendarStarted = Promise.withResolvers();
  const releaseCalendar = Promise.withResolvers();
  const mcp = { async connections() {
    calendarStarted.resolve();
    await releaseCalendar.promise;
    return [];
  }, call: async () => assert.fail("Unexpected provider call.") };
  const store = memory(state);
  const sent = [];
  const worker = createWorker({
    store, assistant: {}, now, zone, autonomy: createAutonomy({ mcp, zone, now }),
    async send(text) {
      assert.equal((await store.load()).state.autonomy.goals[0].deliveryOutcome, "attempted");
      sent.push(text);
    },
  });
  await worker.tick();
  const ongoing = worker.autonomyTick();
  await calendarStarted.promise;
  try {
    assert.deepEqual(sent, [payload]);
    assert.equal((await store.load()).state.autonomy.goals[0].deliveryOutcome, "accepted");
  } finally {
    releaseCalendar.resolve();
    await ongoing;
  }
  await worker.autonomyTick();
  assert.deepEqual(sent, [payload]);
});

test("unknown background sends log their route once and stay settled after restart", async t => {
  for (const route of ["Gated text", "Fallback rundown"]) {
    await t.test(route, async () => {
      const state = fresh();
      state.autonomy = { settings: { sweeps: false, learning: false, meetingPrep: false, meetingDebrief: false } };
      if (route === "Gated text") {
        submit(state, { kind: "look", message: payload, key: eventKey("synthetic-event"), urgent: true }, { now: instant, zone });
      } else rollUp(state, [payload], { now: instant, zone });

      const store = memory(state);
      const logs = [];
      const log = line => logs.push(line);
      let sends = 0;
      const mcp = { connections: async () => [], call: async () => { assert.fail("Unexpected provider call"); } };
      const make = () => createWorker({
        store, assistant: {}, now, zone, log, autonomy: createAutonomy({ mcp, zone, now, log }),
        send: async () => { sends++; throw new Error(errorMarker); },
      });
      for (let run = 0; run < 2; run++) {
        const worker = make();
        await worker.tick();
        await worker.autonomyTick();
      }
      const { state: saved } = await store.load();
      const receipt = route === "Gated text" ? saved.autonomy.gate.log[0] : saved.autonomy.gate.rundownReceipt;
      assert.equal(receipt.deliveryOutcome, "unknown");
      assert.equal(sends, 1);
      assert.deepEqual(logs, [`${route} transport acceptance unknown. The text will not be resent automatically.`]);
    });
  }
});

test("a conversational send still emits one generic unknown diagnostic", async () => {
  const logs = [];
  const result = await createWorker({
    store: memory(fresh()), assistant: { reply: async () => payload }, now, zone, log: line => logs.push(line),
    send: async () => { throw new Error(errorMarker); },
  }).receive(2, "Synthetic owner request");
  assert.deepEqual(result, {
    disposition: "completed", receipt: { outcome: "unknown", totalParts: 1, acceptedParts: 0 }, receiptPersisted: true,
  });
  assert.deepEqual(logs, ["Messages did not confirm acceptance. The text will not be resent automatically."]);
});

test("scheduled diagnostics distinguish a saved receipt from an unavailable one", async t => {
  for (const rejectReceipt of [false, true]) {
    await t.test(rejectReceipt ? "write rejected" : "write confirmed", async () => {
      const id = "00000000-0000-4000-8000-000000000001";
      const state = fresh();
      state.tasks = [{ id, title: "Synthetic schedule", instruction: "Synthetic content", category: "briefing",
        firstAt: new Date(instant).toISOString(), frequency: "once", enabled: true, nextAt: instant }];
      const store = memory(state, next => rejectReceipt && next.tasks[0].lastResult === "accepted");
      const logs = [];
      let sends = 0;
      const make = () => createWorker({
        store, now, zone, log: line => logs.push(line),
        assistant: { run: async () => ({ disposition: "notice", message: payload }) },
        send: async () => {
          assert.equal((await store.load()).state.tasks[0].lastResult, "attempted");
          sends++;
        },
      });
      assert.equal(await make().tick(), null);
      assert.equal(await make().tick(), null);
      assert.equal(sends, 1);
      assert.equal((await store.load()).state.tasks[0].lastResult, rejectReceipt ? "attempted" : "accepted");
      if (rejectReceipt) {
        assert.deepEqual(logs, ["Scheduled text receipt save unconfirmed."]);
      } else {
        assert.deepEqual(logs, [`Scheduled task ${id} at ${new Date(instant).toISOString()}: accepted.`]);
      }
    });
  }
});
