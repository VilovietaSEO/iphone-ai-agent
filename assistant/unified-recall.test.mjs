import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { describeGoalStep } from "../autonomy/goals/describe-goal-step.mjs";
import { createDurableStore } from "../durable-memory/create-durable-store.mjs";
import { createTranscript } from "../history/create-transcript.mjs";
import { openMemoryDatabase } from "../memory/open-memory-database.mjs";
import { createUnifiedRecallTool } from "./create-unified-recall-tool.mjs";

const at = Date.parse("2026-12-04T18:00:00.000Z");
const quote = "I chose Acme monthly.";
const openId = "8b8fd42e-2143-4d86-a53a-e92f0b430428";
const completedId = "27c6aa7f-91a6-47aa-b22e-ff05359cb948";
const commitmentId = "16fee053-da22-42ca-bdb6-d0d62830c950";
const call = (tool, args) => tool.run(tool.schema.parse(args));
const fact = (edits = {}) => ({
  fact: quote, quote, kind: "decision", source: "chat", observedAt: at, firstTurn: 1, lastTurn: 1, ...edits,
});

async function local(t) {
  const dir = await mkdtemp(join(tmpdir(), "unified-recall-test-"));
  const database = openMemoryDatabase({ file: join(dir, "memory.db") });
  t.after(async () => {
    database.close();
    await rm(dir, { recursive: true, force: true });
  });
  const transcript = createTranscript({ dir, now: () => at });
  await transcript.append({ user: quote, assistant: "We will use the monthly plan." });
  const store = createDurableStore({ database, now: () => at });
  return { dir, database, transcript, store };
}

test("unified recall defaults to local sources and returns native evidence without writing or initializing shared state", async t => {
  const { dir, database, transcript, store } = await local(t);
  const { id } = store.add(fact());
  const state = { todos: [
    { id: openId, title: "Send pricing", note: "Acme requested the monthly rate.", updatedAt: at },
    { id: completedId, title: "Close Acme intake", updatedAt: at, doneAt: at },
  ], autonomy: { replies: [{ id: commitmentId, who: "Acme", about: "send a deposit", kind: "owed", doneAt: at }] } };
  const originalState = structuredClone(state);
  const originalLog = await readFile(join(dir, "transcript.jsonl"), "utf8");
  const beforeRevision = store.revision();
  let gateChecks = 0;
  const tool = createUnifiedRecallTool({ store, transcript, state, now: () => at,
    allowConnected: () => { gateChecks++; return true; } });
  assert.equal(tool.name, "recall_search");
  assert.equal(tool.readOnly, true);
  assert.equal(tool.outsideContent, true);
  const { sources } = await call(tool, { query: " Acme " });
  assert.deepEqual(sources.map(group => [group.source, group.status]), [["memory", "ok"], ["history", "ok"], ["tasks", "ok"]]);
  assert.deepEqual(sources[0].results[0].ref, { provider: "local", type: "durable_fact", id: String(id), firstTurn: "t1", lastTurn: "t1" });
  assert.equal((await transcript.open({ id: sources[1].results[0].ref.id, size: "exchange" })).exchanges[0].owner, quote);
  assert.deepEqual(sources[2].results.map(row => row.ref.id), [openId, completedId, commitmentId]);
  assert.match(sources[2].results[2].summary, /^done$/);
  assert.deepEqual(state, originalState);
  assert.equal(await readFile(join(dir, "transcript.jsonl"), "utf8"), originalLog);
  assert.equal(store.revision(), beforeRevision);
  assert.equal(gateChecks, 0);
  assert.equal(database.prepare("select recalled from durable_facts where id = ?").get(id).recalled, 0);
});

test("history remains independently searchable when kind filters current and superseded facts", async t => {
  const { store, transcript } = await local(t);
  const old = store.add(fact({ fact: "Acme annual was chosen." }));
  const next = store.supersede(old.id, fact({ observedAt: at + 1 }));
  store.add(fact({ kind: "fact", fact: "Acme bills in USD." }));
  const tool = createUnifiedRecallTool({ store, transcript });
  const sources = ["memory", "history"];
  const current = await call(tool, { query: "Acme", kind: "decision", sources });
  assert.deepEqual(current.sources[0].results.map(row => row.ref.id), [String(next.id)]);
  assert.equal(current.sources[1].results[0].ref.id, "t1");
  const previous = await call(tool, { query: "Acme", kind: "decision", includeSuperseded: true, sources });
  assert.deepEqual(new Set(previous.sources[0].results.map(row => row.ref.id)), new Set([String(old.id), String(next.id)]));
  assert.match(previous.sources[0].results.find(row => row.ref.id === String(old.id)).summary, /superseded/);
  assert.equal(previous.sources[1].results[0].ref.id, "t1");
  for (const args of [{ query: "Acme", sources: [] }, { query: "Acme", sources: ["memory", "memory"] },
    { query: "Acme", sources: ["drive"] }, { query: "Acme", kind: "unknown" }, { query: "Acme", connectionId: "forbidden" }]) {
    assert.equal(tool.schema.safeParse(args).success, false);
  }
});

test("explicit owner authorization can scope communications and preserves native event, CRM, and message references", async () => {
  const calls = [];
  const meetings = { provider: "google-calendar", type: "event", id: "event-1", connectionId: "c-1", calendarId: "primary" };
  const crm = { provider: "crm", type: "person", id: "crm-1" };
  const communications = { provider: "slack", type: "message", id: "1764871200.045600", connectionId: "workspace",
    channelId: "channel", threadId: "1764871200.045600" };
  const replies = { meetings, crm, communications };
  const connected = Object.fromEntries(Object.entries(replies).map(([source, ref]) => [source, (...args) => {
    calls.push([source, ...args]);
    return { status: "ok", coverage: [source], results: [{
      title: "x".repeat(170), summary: "s".repeat(410), at: "2026-12-04T13:00:00-05:00", ref,
      rawResponse: { neverReturn: "raw connector record" },
    }] };
  }]));
  const tool = createUnifiedRecallTool({ connected, allowConnected(source, query) {
    assert.equal(query, "Acme");
    return source === "communications" ? { providers: ["slack"] } : true;
  } });
  const { sources } = await call(tool, { query: "Acme", sources: ["crm", "meetings", "communications"] });
  assert.deepEqual(calls, [["crm", "Acme"], ["meetings", "Acme"], ["communications", "Acme", { providers: ["slack"] }]]);
  for (const { source, status, results: [row] } of sources) {
    assert.equal(status, "ok");
    assert.deepEqual(row.ref, replies[source]);
    assert.equal(row.title.length, 160);
    assert.equal(row.summary.length, 400);
    assert.equal(row.at, "2026-12-04T18:00:00.000Z");
    assert.equal(row.rawResponse, undefined);
  }
});

test("untrusted, protected, and foreign topics make zero connected calls", async t => {
  const { store } = await local(t);
  store.add(fact());
  let calls = 0;
  const blocked = () => { calls++; };
  const connected = { crm: blocked, meetings: blocked, communications: blocked };
  const absent = createUnifiedRecallTool({ connected, store });
  const mixed = await call(absent, { query: "Acme", sources: ["memory", "crm"] });
  assert.deepEqual(mixed.sources.map(group => [group.source, group.status]), [["memory", "ok"], ["crm", "unavailable"]]);
  const scoped = createUnifiedRecallTool({ connected, store, allowConnected: (_source, query) => query === "Acme",
    scrub: value => value === "Fixture Saved Value" ? "[protected]" : value });
  for (const query of ["provider:Acme", "Acme\nOther", "Other private topic", "password is ExampleSecret", "Fixture Saved Value"]) {
    const response = await call(scoped, { query, sources: ["crm", "meetings", "communications"] });
    assert.ok(response.sources.every(group => group.status === "unavailable"));
    assert.ok(!JSON.stringify(response).includes(query));
  }
  assert.equal(calls, 0);
});

test("unavailable, partial, and verified empty remain distinct and failures stay in their source", async () => {
  const tool = createUnifiedRecallTool({ state: {}, allowConnected: () => true, connected: {
    crm() { throw new Error("raw provider diagnostic"); },
    communications: () => ({ status: "ok", coverage: ["Gmail read"], results: [] }),
    meetings: () => ({ status: "partial", coverage: ["Google Calendar partial"], results: [] }),
  } });
  const { sources } = await call(tool, { query: "Acme", sources: ["crm", "communications", "meetings", "tasks", "history"] });
  assert.deepEqual(sources.map(group => [group.source, group.status]), [
    ["crm", "unavailable"], ["communications", "ok"], ["meetings", "partial"], ["tasks", "ok"], ["history", "unavailable"],
  ]);
  assert.ok(!JSON.stringify(sources).includes("raw provider diagnostic"));
  assert.ok(sources.every(group => group.results.length === 0));
  assert.deepEqual(sources[2].coverage, ["Google Calendar partial"]);
});

test("task recall finds active and retained goals by title, objective, or exact ID without duplicating an active goal", async () => {
  const active = { id: "54dfe7b1-ad3b-45d6-a7a5-8a16441d25f3", title: "Acme supplier comparisons",
    asked: "Please evaluate the vendor shortlist", objective: "Compare Monarch lead times", status: "active",
    createdAt: at, updatedAt: at, notes: "Raw source findings: deliberately unavailable in recall", steps: 1, failures: 0 };
  const completed = { ...active, id: "c6cbcde1-1650-473b-9f52-45b3b2175312", title: "Acme supplier report",
    objective: "Summarize Weldon unit costs", status: "done", executionOutcome: "completed", deliveryOutcome: "unknown" };
  const state = { autonomy: { goals: [active, completed] } };
  const original = structuredClone(state);
  const tool = createUnifiedRecallTool({ state, now: () => at });
  const searchTasks = async query => (await call(tool, { query, sources: ["tasks"] })).sources[0].results;

  assert.deepEqual((await searchTasks("Acme")).map(row => row.ref.id), [active.id, completed.id]);
  assert.deepEqual((await searchTasks("Monarch")).map(row => row.ref.id), [active.id]);
  assert.deepEqual((await searchTasks("shortlist")).map(row => row.ref.id), [active.id, completed.id]);
  const [result] = await searchTasks(completed.id.toUpperCase());
  assert.deepEqual(result.ref, { provider: "local", type: "goal", id: completed.id });
  assert.match(result.summary, /execution: completed/);
  assert.match(result.summary, /delivery: unknown/);
  assert.ok(!JSON.stringify(result).includes("Raw source findings"));
  assert.deepEqual(await searchTasks("deliberately unavailable"), []);
  assert.deepEqual(state, original);
});

test("task recall omits protected goal text and retains its bounded source behavior", async () => {
  const goal = { title: "Acme reports", asked: "Compare fixture protected phrase", objective: "Compare Acme suppliers",
    createdAt: at, updatedAt: at, status: "done", steps: 1, failures: 0, notes: "" };
  const goals = Array.from({ length: 5 }, (_, index) => ({ ...goal, id: `goal-${index}` }));
  const tool = createUnifiedRecallTool({
    state: { autonomy: { goals } },
    scrub: value => value.replaceAll("fixture protected phrase", "[protected]"),
  });
  const [protectedResult] = (await call(tool, { query: "phrase", sources: ["tasks"] })).sources;
  assert.deepEqual(protectedResult.results, []);
  const [bounded] = (await call(tool, { query: "Acme", sources: ["tasks"] })).sources;
  assert.equal(bounded.status, "partial");
  assert.equal(bounded.results.length, 4);
  assert.ok(!JSON.stringify(bounded).includes("fixture protected phrase"));
});

test("goal resume context distinguishes persisted checkpoints from reads that can be repeated", () => {
  const goal = { title: "Review my to-dos", asked: "Review my to-dos in the background", objective: "Summarize open work",
    notes: "Start from the confirmed reads.", steps: 0 };
  const render = (handoff, tail = "") => describeGoalStep({
    goal: { ...goal, handoff }, maxSteps: 24, workFile: { characters: tail.length, tail },
  }, { h1: "# ", h2: "## " });
  const handoff = { sourceRow: 72, completedReads: ["todo_list", "search_serp"],
    checkpoint: { todos: [{ id: openId, title: "Acme intake" }], partial: true } };
  const resumed = render(handoff);
  assert.match(resumed, /Owner message row 72/);
  assert.doesNotMatch(resumed, /somewhere to publish it/);
  assert.match(resumed, /Completed reads: todo_list, search_serp\. Re-read/);
  assert.match(resumed, /Saved to-do snapshot from the original read \(partial\)/);
  assert.match(resumed, /Acme intake/);
  assert.match(render({ sourceRow: 72, checkpoint: { todos: [], partial: false } }), /The to-do list was empty/);
  assert.match(render({ sourceRow: 72, completedReads: ["search_serp"] }), /No read results were saved/);
  const progressed = render(handoff, "Verified two suppliers.");
  assert.match(progressed, /Verified two suppliers/);
  assert.doesNotMatch(progressed, /Acme intake/);
  const legacy = render(undefined);
  assert.doesNotMatch(legacy, /## Foreground handoff/);
  assert.match(legacy, /somewhere to publish it/);
});
