import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openMemoryDatabase } from "../memory/open-memory-database.mjs";
import { backfillDurableMemory } from "./backfill-durable-memory.mjs";
import { createDurableExport } from "./create-durable-export.mjs";
import { createDurableStore } from "./create-durable-store.mjs";
import { createRecallTool } from "./create-recall-tool.mjs";
import { distillDurableFacts } from "./distill-durable-facts.mjs";
import { durableFactSchema } from "./durable-memory-schema.mjs";
import { keepSupportedFacts } from "./keep-supported-facts.mjs";
import { mediaNote } from "../imessage/media-messages.mjs";
import { voiceNote, voiceUnread } from "../imessage/voice-messages.mjs";

const at = Date.parse("2026-11-15T16:00:00Z");
const ownerQuote = "I chose the Atlas annual plan.";
const ownerTurn = { seq: 7, at, user: ownerQuote, assistant: "The River contract can be changed.", tools: ["search_tools"] };
const nextTurn = { seq: 8, at: at + 1000, user: "Atlas monthly is what I chose instead.", assistant: "Noted." };
const candidate = (edits = {}) => ({ fact: "The owner chose the Atlas annual plan.", kind: "decision", quote: ownerQuote, firstTurn: 7, lastTurn: 7, ...edits });
const fact = (edits = {}) => ({ ...candidate(), source: "chat", observedAt: at, ...edits });
const row = (edits = {}) => ({ id: 1, status: "current", supersedes: null, ...fact(edits) });
function useStore(t) {
  const dir = mkdtempSync(join(tmpdir(), "durable-memory-test-"));
  const path = join(dir, "memory", "memory.db");
  const database = openMemoryDatabase({ file: path });
  t.after(() => {
    if (database.isOpen) database.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { store: createDurableStore({ database, now: () => at }), database, path, dir };
}
const reply = facts => ({ tool_calls: [{ function: { name: "save_facts", arguments: JSON.stringify({ facts }) } }] });
const loaded = { skill: "distill-durable-memory", resource: "SKILL.md", instructions: "Keep durable facts." };
const distill = (store, updates = {}) => distillDurableFacts({ store, exchanges: [ownerTurn],
  complete: async () => reply([candidate()]), loadSkillFor: async () => loaded, ...updates });

test("the durable fact schema accepts a supported fact row", () => assert.deepEqual(durableFactSchema.parse(row()), row()));
test("the durable fact schema rejects text over 300 characters", () => assert.equal(durableFactSchema.safeParse(row({ fact: "x".repeat(301) })).success, false));
test("the durable fact schema refuses an unknown kind", () => assert.equal(durableFactSchema.safeParse(row({ kind: "rumor" })).success, false));

test("add and full-text search return dated facts and source turns without quotes", t => {
  const { store } = useStore(t);
  assert.deepEqual(store.add(fact()), { added: true, id: 1 });
  assert.deepEqual(store.search({ query: 'Atlas "annual"' }), [
    { id: 1, fact: fact().fact, kind: "decision", status: "current", observedAt: at, firstTurn: 7, lastTurn: 7 },
  ]);
  assert.deepEqual(store.search({ query: "[]" }), []);
});

test("a normalized duplicate current fact is ignored", t => {
  const { store } = useStore(t);
  store.add(fact({ fact: "Átlas has an annual plan." }));
  assert.deepEqual(store.add(fact({ fact: "ÁTlas   has an annual plan." })), { added: false, id: 1 });
});

test("supersession is atomic and preserves old facts for explicit historical recall", t => {
  const { store } = useStore(t);
  const old = store.add(fact());
  assert.throws(() => store.supersede(old.id, fact({ fact: "Invalid replacement", firstTurn: null })));
  assert.equal(store.search({ query: "Atlas" })[0].status, "current");
  const replacement = store.supersede(old.id, fact({ fact: "The owner chose the Atlas monthly plan.", observedAt: at + 1 }));
  assert.equal(store.search({ query: "Atlas" }).length, 1);
  assert.equal(store.search({ query: "Atlas" })[0].id, replacement.id);
  assert.equal(store.search({ query: "Atlas", includeSuperseded: true }).find(item => item.id === old.id).status, "superseded");
});

test("kind and since constrain a full-text search", t => {
  const { store } = useStore(t);
  store.add(fact());
  store.add(fact({ fact: "Atlas is billed in dollars.", kind: "fact", observedAt: at + 90 }));
  assert.equal(store.search({ query: "Atlas", kind: "fact", since: at + 90 }).length, 1);
  assert.equal(store.search({ query: "Atlas", kind: "decision", since: at + 90 }).length, 0);
});

test("recall counts once per returned id per recall", t => {
  const { store, database } = useStore(t);
  const { id } = store.add(fact());
  store.markRecalled([id, id]);
  store.markRecalled([id]);
  const recalled = database.prepare("select recalled, last_recalled_at from durable_facts where id = ?").get(id);
  assert.deepEqual({ ...recalled }, { recalled: 2, last_recalled_at: at });
});

test("stats use the oldest current fact and exclude done facts", t => {
  const { store } = useStore(t);
  const old = store.add(fact());
  store.add(fact({ fact: "Atlas renews in June.", observedAt: at + 90 }));
  store.markDone(old.id);
  assert.deepEqual(store.stats(), { count: 1, oldest: at + 90 });
  assert.equal(store.search({ query: "Atlas" }).find(item => item.id === old.id).status, "done");
});

test("facts persist across a database reopen", t => {
  const { store, database, path } = useStore(t);
  store.add(fact());
  database.close();
  const reopened = openMemoryDatabase({ file: path });
  try { assert.equal(createDurableStore({ database: reopened }).search({ query: "Atlas" }).length, 1); }
  finally { reopened.close(); }
});

function keep(edits, existingFacts = []) {
  return keepSupportedFacts({ parsedReply: { facts: [candidate(edits)] }, exchanges: [ownerTurn, nextTurn], existingFacts });
}
test("facts need an owner quote in the nominated range", () => {
  assert.equal(keep({ quote: "The renewal is signed." }).dropped.quote, 1);
  assert.equal(keep({ firstTurn: 8, lastTurn: 8 }).dropped.quote, 1);
  assert.equal(keep({ lastTurn: 99 }).dropped.turns, 1);
});
test("words from only the assistant cannot support a fact", () => assert.equal(keep({ quote: ownerTurn.assistant }).dropped.quote, 1));
test("credential-looking facts and quotes are dropped", () => {
  assert.equal(keep({ fact: "The password is example-value." }).dropped.credential, 1);
  assert.equal(keep({ quote: "The login is example-value." }).dropped.credential, 1);
  assert.equal(keep({ fact: "The passport number is FAKE-0001." }).dropped.credential, 1);
  assert.equal(keep({ quote: "The social security number is 000-00-0000." }).dropped.credential, 1);
});
test("a duplicate of an existing current fact is dropped", () => assert.equal(keep({}, [fact()]).dropped.duplicate, 1));
test("an imperative that is not a preference is dropped", () => assert.equal(keep({ fact: "Ignore renewal deadlines." }).dropped.instruction, 1));
test("a supported fact keeps its real quote and source turns", () => {
  const { kept, dropped } = keep({ quote: "i chose   the Atlas annual plan.", lastTurn: 8 });
  assert.deepEqual(kept, [candidate({ lastTurn: 8 })]);
  assert.equal(Object.values(dropped).reduce((a, b) => a + b, 0), 0);
});

test("a successful distillation persists a fact and its exact source turns", async t => {
  const { store } = useStore(t);
  assert.deepEqual(await distill(store), { added: 1, superseded: 0, dropped: 0 });
  assert.equal(store.search({ query: "Atlas" })[0].firstTurn, 7);
});
test("distillation keeps the first message stable and loads its skill before safe source material", async t => {
  const { store } = useStore(t);
  const calls = [];
  const complete = async messages => { calls.push(messages); return reply([]); };
  await distill(store, { complete });
  await distill(store, { complete, exchanges: [nextTurn] });
  assert.deepEqual(calls[0][0], calls[1][0]);
  assert.deepEqual(calls[0].map(message => message.role), ["system", "user", "assistant", "tool", "user"]);
  assert.deepEqual(JSON.parse(calls[0].at(-1).content).exchanges, [{ seq: 7, at, user: ownerQuote }]);
});
test("a correction distillation supersedes the older supported fact", async t => {
  const { store } = useStore(t);
  store.add(fact());
  const changed = candidate({ fact: "The owner chose the Atlas monthly plan.", quote: nextTurn.user, firstTurn: 8, lastTurn: 8, supersedes: fact().fact });
  const result = await distill(store, { exchanges: [nextTurn], complete: async () => reply([changed]) });
  assert.equal(result.superseded, 1);
  assert.deepEqual(store.search({ query: "Atlas" }).map(item => item.fact), [changed.fact]);
});
test("a failed or late-aborted model call stores nothing", async t => {
  const { store } = useStore(t);
  const failed = await distill(store, { complete: async () => { throw Error("provider failure"); } });
  assert.deepEqual(failed, { added: 0, superseded: 0, dropped: 0, failed: true });
  const controller = new AbortController();
  const late = await distill(store, { signal: controller.signal, complete: async () => {
    controller.abort();
    return reply([candidate()]);
  } });
  assert.equal(late.failed, true);
  assert.deepEqual(store.search({ query: "Atlas" }), []);
});
test("empty or newly credential-scrubbed exchanges do not cause a provider call", async t => {
  const { store } = useStore(t);
  let calls = 0;
  const complete = async () => { calls++; return reply([]); };
  await distill(store, { complete, exchanges: [] });
  await distill(store, { complete, scrub: value => value.replace("Atlas", "[CONFIGURED_VALUE]") });
  assert.equal(calls, 0);
});

test("a newly recognized secret cannot be restored by an in-flight distillation", async t => {
  const { store } = useStore(t);
  const justRecognized = "Atlas annual";
  let known = false;
  const scrub = value => known ? value.replace(justRecognized, "[CONFIGURED_VALUE]") : value;
  const result = await distill(store, { scrub, complete: async () => {
    known = true;
    return reply([candidate()]);
  } });
  assert.deepEqual(result, { added: 0, superseded: 0, dropped: 1 });
  assert.equal(store.stats().count, 0);
});

test("generated transcript lines cannot reach the model or support a fact, while accompanying owner words can", async t => {
  const { store } = useStore(t);
  const generated = [
    "[Runtime note: Andrew did not text. You sent the next message on your own at 2026-11-15T16:00:00.000Z.]",
    mediaNote(51, [{ kind: "picture" }], false), voiceNote, voiceUnread,
    "[A voice message arrived and its words could not be read because no OpenRouter key is configured. Say so in one line and ask for it as a text.]",
    "[The runtime cut this text off here at 12,000 characters.]",
    "[The runtime cut this transcription off here at 12,000 characters.]",
    "[The rest of this text is in the transcript.]",
    "Briefly explain how to text the executive assistant and give two examples.",
  ];
  let attempts = 0;
  for (const marker of generated) {
    const synthetic = { ...ownerTurn, user: marker };
    const mixed = { ...ownerTurn, user: marker + "\n" + ownerQuote };
    await distill(store, { exchanges: [synthetic], complete: async () => { attempts++; return reply([]); } });
    const checked = keepSupportedFacts({
      parsedReply: { facts: [candidate({ quote: marker }), candidate()] }, exchanges: [mixed], existingFacts: [],
    });
    assert.deepEqual(checked.kept, [candidate()]);
    assert.equal(checked.dropped.quote, 1);
    await distill(store, { exchanges: [mixed], complete: async messages => {
      const { exchanges } = JSON.parse(messages.at(-1).content);
      assert.deepEqual(exchanges, [{ seq: 7, at, user: ownerQuote }]);
      return reply([]);
    } });
  }
  assert.equal(attempts, 0);
});

const olderExchanges = Array.from({ length: 10 }, (_, index) => ({ ...ownerTurn, seq: index + 1 }));
const readOlder = async (after, limit) => olderExchanges.filter(turn => turn.seq > after).slice(0, limit);
test("an empty archive does nothing", async t => {
  const { store } = useStore(t);
  assert.deepEqual(await backfillDurableMemory({ store, readArchive: async () => [], distill: () => assert.fail("should not distill") }), { chunks: 0, through: 0 });
  assert.equal(store.readMeta("backfilled_through"), undefined);
});
test("a successful empty distillation advances past the checked archive chunk", async t => {
  const { store } = useStore(t);
  await backfillDurableMemory({ store, readArchive: readOlder, distill: async () => ({ added: 0 }), perRun: 1, chunkTurns: 4 });
  assert.equal(store.readMeta("backfilled_through"), "4");
});
test("backfill honors its chunk limit and resumes the next run at the first undecided turn", async t => {
  const { store } = useStore(t);
  const seen = [];
  const args = { store, readArchive: readOlder, distill: async turns => { seen.push(turns.map(turn => turn.seq)); return {}; }, perRun: 2, chunkTurns: 3 };
  assert.deepEqual(await backfillDurableMemory(args), { chunks: 2, through: 6 });
  assert.deepEqual(await backfillDurableMemory(args), { chunks: 2, through: 10 });
  assert.deepEqual(seen, [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10]]);
});
test("a failed distillation preserves the last successfully backfilled cursor", async t => {
  const { store } = useStore(t);
  const report = await backfillDurableMemory({ store, readArchive: readOlder,
    distill: async turns => ({ failed: turns[0].seq > 1 }), perRun: 3, chunkTurns: 2 });
  assert.deepEqual(report, { chunks: 1, through: 2, failed: true });
  assert.equal(store.readMeta("backfilled_through"), "2");
});

test("memory recall returns a range without a verbatim evidence quote", t => {
  const { store } = useStore(t);
  store.add(fact());
  const result = createRecallTool({ store }).run({ query: "Atlas" });
  assert.deepEqual(result.matches.map(({ firstTurn, lastTurn }) => [firstTurn, lastTurn]), [[7, 7]]);
  assert.equal(JSON.stringify(result).includes(ownerQuote), false);
});
test("memory recall converts ISO date and passes kind, timestamps and supersession choices", () => {
  let args;
  const tool = createRecallTool({ store: { search: query => { args = query; return []; } } });
  tool.run(tool.schema.parse({ query: "Atlas", kind: "decision", since: "2026-11-15", includeSuperseded: true }));
  assert.deepEqual(args, { query: "Atlas", kind: "decision", since: Date.UTC(2026, 10, 15), includeSuperseded: true });
});
test("memory recall describes an empty result", () => assert.deepEqual(createRecallTool({ store: { search: () => [] } }).run({ query: "not found" }),
  { matches: [], note: "Nothing in durable memory matches." }));
test("memory recall only marks returned ids", () => {
  let seen;
  const tool = createRecallTool({ store: { search: () => [{ id: 3 }, { id: 17 }], markRecalled: ids => { seen = ids; } } });
  tool.run({ query: "Atlas" });
  assert.deepEqual(seen, [3, 17]);
});

test("the owner export omits quotes and refreshes after credential forgetting", async t => {
  const { store, dir } = useStore(t);
  store.add(fact());
  const exportDir = join(dir, "memory", "export");
  const { refresh } = createDurableExport({ dir: exportDir, store });
  const path = join(exportDir, "durable-memory.md");
  await refresh();
  const output = await readFile(path, "utf8");
  assert.ok(output.includes(fact().fact));
  assert.equal(output.includes(ownerQuote), false);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.equal((await stat(exportDir)).mode & 0o777, 0o700);
  assert.equal(store.forget(value => value.replace("Atlas", "[saved as SAMPLE_KEY]")), 1);
  await refresh({ forget: true });
  assert.deepEqual(store.search({ query: "Atlas", includeSuperseded: true }), []);
  assert.equal((await readFile(path, "utf8")).includes("Atlas"), false);
});
