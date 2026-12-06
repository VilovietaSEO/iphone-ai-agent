import assert from "node:assert/strict";
import { test } from "node:test";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { createMessagesWorker as createWorker } from "../imessage/create-messages-worker.mjs";
import { boundHistory, checkpointPlan, historyPair, summarizeCheckpoint } from "./compaction.mjs";
import { memoryStore } from "../adapters/memory-store.mjs";

const now = Date.parse("2026-12-01T14:00:00Z");
const stateOf = () => ({
  zone: "America/Denver", cursor: 17, tasks: [],
  history: Array.from({ length: 7 }, (_, i) => ({
    at: now - 60000 * (7 - i), user: `Keep the signed estimate for project ${i} on the shortlist.`, assistant: "Added to the shortlist context.",
  })),
});
const call = (name, args, id = name) => ({ tool_calls: [{ id, type: "function", function: {
  name, arguments: JSON.stringify(args),
} }] });

test("compacts only the frozen prefix and keeps an incoming turn during compaction", async () => {
  let state = stateOf(), revision = 0;
  const store = {
    load: async () => ({ state: structuredClone(state), revision }),
    save: async (next, expected) => {
      assert.equal(expected, revision);
      state = structuredClone(next);
      return { state, revision: ++revision };
    },
  };
  let start, release;
  const begun = new Promise(resolve => { start = resolve; });
  const wait = new Promise(resolve => { release = resolve; });
  const worker = createWorker({ store, now: () => now, send: async () => {}, assistant: { reply: async () => "Done." },
    summarize: async plan => {
      start();
      await wait;
      return [{ kind: "pending", text: "The signed estimates are pending.", sources: [plan.turns[0].id] }];
    },
  });
  const work = worker.compactHistory();
  await begun;
  await worker.receive(18, "What changed?");
  release();
  await work;
  assert.equal(state.history.length, 5);
  assert.equal(state.history.at(-1).user, "What changed?");
  assert.equal(state.checkpoint.entries[0].kind, "pending");
  assert.equal(state.cursor, 18);
});

test("the Memory adapter preserves an incoming turn when a checkpoint write is unconfirmed", async t => {
  for (const mode of ["revision conflict", "unchanged revision without replacement"]) {
    await t.test(mode, async () => {
      const conflict = mode === "revision conflict";
      const address = { vault: "fixture-vault", path: "fixture/assistant-state" };
      const owner = "+12025550123";
      const initial = { version: 1, owner, ...stateOf() };
      const prior = conflict ? undefined : { updatedAt: now - 600_000, entries: [{
        kind: "reference", text: "A previous estimate remains on file.", sources: ["1".repeat(64)],
      }] };
      if (prior) initial.checkpoint = prior;
      let content = JSON.stringify(initial);
      let revision = 31;
      const writes = [];
      const traffic = [];
      const receipt = () => ({ ok: true, note: { path: address.path, revision } });
      const store = memoryStore({ call: async (name, args) => {
        traffic.push(name);
        assert.equal(args.vault, address.vault);
        assert.equal(args.path, address.path);
        if (name === "memory_get") return { ok: true, note: { path: address.path, revision, content } };
        assert.equal(name, "memory_put");
        writes.push({ baseRevision: args.baseRevision, state: JSON.parse(args.content) });
        if (args.baseRevision !== revision) return { ok: false, conflict: true };
        if (writes.length <= 2) {
          content = args.content;
          revision++;
          return receipt();
        }
        return conflict ? { ok: false, conflict: true } : receipt();
      } }, { ...address, owner, zone: initial.zone });

      const summarizing = Promise.withResolvers();
      const resume = Promise.withResolvers();
      const log = [];
      const stateAtSend = [];
      const incoming = { at: now, user: "What changed?", assistant: "Done." };
      const pending = { ...incoming, assistant: "[Messages receipt pending. Acceptance is unknown until recorded.]" };
      const worker = createWorker({ store, now: () => now, log: line => log.push(line),
        send: async () => { stateAtSend.push({ revision, state: JSON.parse(content) }); },
        assistant: { reply: async () => incoming.assistant },
        summarize: async plan => {
          summarizing.resolve();
          await resume.promise;
          return [{ kind: "pending", text: "The signed estimates are pending.", sources: [plan.turns[0].id] }];
        },
      });
      const compaction = worker.compactHistory();
      let afterReceive;
      let contentAfterReceive;
      try {
        await Promise.race([summarizing.promise, compaction.then(() => assert.fail("Compaction ended before summarizing."))]);
        assert.deepEqual(await worker.receive(18, incoming.user), {
          disposition: "completed", receipt: { outcome: "accepted", totalParts: 1, acceptedParts: 1 },
          receiptPersisted: true,
        });
        assert.deepEqual(writes.map(write => write.baseRevision), [31, 32]);
        assert.deepEqual(stateAtSend, [{ revision: 32, state: writes[0].state }]);
        assert.equal(writes[0].state.cursor, 18);
        assert.deepEqual(writes[0].state.history.at(-1), pending);
        assert.deepEqual(writes[0].state.checkpoint, prior);
        afterReceive = await store.load();
        assert.equal(afterReceive.revision, 33);
        assert.deepEqual(afterReceive.state, writes[1].state);
        assert.equal(afterReceive.state.cursor, 18);
        assert.deepEqual(afterReceive.state.history.at(-1), incoming);
        assert.deepEqual(afterReceive.state.checkpoint, prior);
        contentAfterReceive = content;
        traffic.length = 0;
      } finally {
        resume.resolve();
        await compaction;
      }

      assert.deepEqual(writes.map(write => write.baseRevision), [31, 32, 33]);
      assert.equal(writes[2].state.checkpoint?.entries[0].text, "The signed estimates are pending.");
      assert.deepEqual(writes[2].state.history.at(-1), incoming);
      assert.equal(writes[2].state.history.length, 5);
      assert.deepEqual(traffic, conflict ? ["memory_get", "memory_put"] : ["memory_get", "memory_put", "memory_get"]);

      const durable = await store.load();
      assert.deepEqual(durable, afterReceive);
      assert.equal(content, contentAfterReceive);
      assert.deepEqual(log, ["Conversation compaction deferred."]);
    });
  }
});

test("rejects checkpoint citations outside the folded turns and redacts obvious credentials", async () => {
  const plan = checkpointPlan(stateOf(), now);
  const forbidden = [{ kind: "preference", text: "New preference", sources: ["1".repeat(64)] }];
  await assert.rejects(summarizeCheckpoint(async () => call("save_compact_context", { entries: forbidden }), plan),
    /unqualified context/);
  const supported = [{ kind: "pending", text: "Shortlist the project estimate.", sources: [plan.turns[0].id] }];
  assert.deepEqual(await summarizeCheckpoint(async () => call("save_compact_context", { entries: supported }), plan), supported);
  assert.match(historyPair(now, "API key: mock-secret", "OK").user, /omitted/);
  const state = stateOf();
  state.history.push(...stateOf().history);
  boundHistory(state, now);
  assert.equal(state.history.length, 12);
  assert.equal(state.checkpoint.entries.length, 2);
});

test("refreshes context after a read and completes an explicitly combined reminder", async () => {
  let step = 0;
  const assistant = createAssistant({
    mcp: { reads: [{ name: "google_calendar_list_events", description: "Calendar", inputSchema: { type: "object" } }],
      call: async () => ({ ok: true, items: [{ title: "Project review", time: "2026-12-01T09:00:00-07:00" }] }) },
    statePath: "fixture", now: () => now, judge: async kind => (kind === "go_ahead" ? "go" : null),
    complete: async (messages, tools) => {
      assert.equal(messages.filter(item => item.content?.includes('"label":"AA runtime context data"')).length, 1);
      if (step++ === 0) return call("google_calendar_list_events", {}, "actual");
      assert.equal(messages.at(-2).role, "tool");
      assert.equal(JSON.parse(messages.at(-1).content.split("\n\n").at(-1)).timeZone, "America/Denver");
      assert.match(messages[1].content, /Read relevant sources/);
      assert.ok(tools.some(tool => tool.function.name === "scheduled_task_create"));
      return call("scheduled_task_create", { title: "Project review", instruction: "Join the project review",
        category: "reminder", frequency: "once", firstAt: "2026-12-01T08:45:00-07:00" });
    },
  });
  const state = stateOf();
  const result = await assistant.reply(state, "Check my calendar and remind me fifteen minutes before the project review.");
  assert.match(result, /Saved/);
  assert.equal(state.tasks.length, 1);
});

test("saves explicit notification preferences without involving the model", async () => {
  let state = stateOf();
  let revision = 1;
  const store = {
    load: async () => ({ state: structuredClone(state), revision }),
    save: async (next, baseRevision) => {
      assert.equal(baseRevision, revision);
      state = structuredClone(next);
      return { state, revision: ++revision };
    },
  };
  const sent = [];
  const worker = createWorker({ store, now: () => now, send: async text => sent.push(text),
    assistant: { reply: async () => assert.fail("Preference changes bypass the model") } });
  await worker.receive(18, "Going forward, never text me about newsletters.");
  assert.equal(state.proactivePreference, "never text me about newsletters.");
  await worker.receive(19, "Show proactive preferences");
  assert.match(sent[1], /never text me about newsletters/);
  await worker.receive(20, "Proactive preferences: clear");
  assert.equal(state.proactivePreference, undefined);
});

test("the owner can inspect, enable and restore approval prompts directly in Messages", async () => {
  let state = stateOf();
  let revision = 1;
  const store = {
    load: async () => ({ state: structuredClone(state), revision }),
    save: async (next, baseRevision) => {
      assert.equal(baseRevision, revision);
      state = structuredClone(next);
      return { state, revision: ++revision };
    },
  };
  const sent = [];
  const worker = createWorker({ store, now: () => now, send: async text => sent.push(text),
    assistant: { reply: async () => assert.fail("Approval commands bypass the model") } });
  await worker.receive(18, "Show approval settings");
  assert.match(sent.at(-1), /Approval mode is Ask/);
  await worker.receive(19, "Approvals: proceed");
  assert.equal(state.approvalMode, "proceed");
  assert.match(sent.at(-1), /Approval mode is Proceed/);
  await worker.receive(20, "Show approval settings");
  assert.match(sent.at(-1), /Approval mode is Proceed/);
  await worker.receive(21, "Approvals: ask");
  assert.equal(state.approvalMode, undefined);
  assert.match(sent.at(-1), /Approval mode is Ask/);
});
