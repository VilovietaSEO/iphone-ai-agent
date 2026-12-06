import assert from "node:assert/strict";
import test from "node:test";
import { createWorker } from "./create-worker.mjs";

const zone = "America/Denver";
const now = () => Date.parse("2026-12-01T18:00:00Z");

function memory(tasks = []) {
  let state = { version: 1, owner: "local-owner", zone, cursor: 0, tasks, history: [] };
  let revision = 1;
  const load = async () => ({ state: structuredClone(state), revision });
  return {
    load,
    async save(next, expected) {
      assert.equal(expected, revision);
      state = structuredClone(next);
      revision++;
      return load();
    },
  };
}

test("a plain transport receives a complete reply at its supplied origin and skips settled replay", async () => {
  const origin = { conversation: "web-inbox", clientMessageId: "client-1" };
  const text = "This answer stays together. ".repeat(100).trim();
  const store = memory();
  const sends = [];
  let turns = 0;
  const options = {
    store, now, zone,
    assistant: {
      reply: async () => { turns++; return text; },
      shape: async () => assert.fail("The transport has no text length budget"),
    },
    transport: { send: async message => sends.push(message) },
  };

  const result = await createWorker(options).arrive(1, "Write a long reply.", origin);
  await createWorker(options).arrive(1, "Write a long reply.", origin);

  assert.deepEqual(sends, [{ text, attachment: undefined, origin }]);
  assert.equal(turns, 1);
  assert.deepEqual(result.receipt, { outcome: "accepted", totalParts: 1, acceptedParts: 1 });
  assert.equal(result.receiptPersisted, true);
});

test("direct command replies carry their origin and scheduled deliveries use the owner destination", async () => {
  const origin = { conversation: "web-inbox", clientMessageId: "client-2" };
  const sends = [];
  const store = memory([{
    id: "00000000-0000-4000-8000-000000000001", title: "Water the plants", instruction: "Water the plants.",
    category: "reminder", firstAt: new Date(now()).toISOString(), frequency: "once", enabled: true, nextAt: now(),
  }]);
  const worker = createWorker({
    store, now, zone,
    countGmail: async () => 1,
    assistant: { run: async () => ({ disposition: "notice", message: "Water the plants." }) },
    transport: { send: async message => sends.push(message) },
  });

  await worker.arrive(1, "Check Gmail connection", origin);
  await worker.tick();

  assert.deepEqual(sends, [
    { text: "I see one saved Gmail connection with mail access.", attachment: undefined, origin },
    { text: "Water the plants.", attachment: undefined, origin: undefined },
  ]);
});
