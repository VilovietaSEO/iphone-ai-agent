import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { createUnifiedRecallTool } from "../assistant/create-unified-recall-tool.mjs";
import { createWorker } from "../imessage/worker.mjs";
import { checkpointCap, recoverCheckpoint, validateCheckpoint } from "./checkpoint-contract.mjs";
import { createTranscript } from "./create-transcript.mjs";
import { writeCheckpoint } from "./checkpoint-authoring.mjs";

const zone = "America/Denver";
const owner = "+15551234567";
const morning = Date.parse("2026-11-30T17:00:00Z");
const md = (...lines) => lines.join("\n") + "\n";
const folder = () => mkdtemp(join(tmpdir(), "aa-transcript-"));
const save = markdown => ({ tool_calls: [{ id: "c", type: "function", function: { name: "save_checkpoint", arguments: JSON.stringify({ markdown }) } }] });
const good = md("## Decisions", "- Alex chose the annual plan for Acme. [t1]", "## Corrections and constraints", "- He wants prices quoted without tax. [t2]",
  "## Open work", "- The Acme renewal draft is half written. [t2][t3]", "## Commitments", "- Send Sam the revised quote by Friday 2026-12-04. [t3]");

test("a checkpoint is accepted only with the four sections, a source on every line, known sources and no secrets", () => {
  const ids = new Set([1, 2, 3]);
  assert.equal(validateCheckpoint(good, { ids }), null);
  assert.match(validateCheckpoint(good.replace("## Open work\n", ""), { ids }), /exactly these sections/);
  assert.match(validateCheckpoint(good.replace("## Decisions", "## Summary"), { ids }), /exactly these sections/);
  assert.match(validateCheckpoint(good.replace(" [t1]", ""), { ids }), /End every bullet/);
  assert.match(validateCheckpoint(good.replace("[t1]", "[t9]"), { ids }), /\[t9\] is not an id you were given/);
  assert.match(validateCheckpoint(good.replace("- He wants", "He wants"), { ids }), /only the four headings and bullet lines/);
  assert.match(validateCheckpoint(good.replace("without tax.", "without tax. The password is hunter2secret"), { ids }), /credential/);
  assert.match(validateCheckpoint(good + "- " + "x".repeat(checkpointCap) + " [t1]\n", { ids }), /over 12000 characters/);
  assert.match(validateCheckpoint(good.replaceAll("[t3]", "[t2]"), { ids, required: [[3]] }), /commitment from the prior checkpoint was dropped/);
  assert.equal(validateCheckpoint(good, { ids, required: [[3]] }), null);
});

test("the transcript keeps every turn on disk, plans a tail to keep, and archives what it compacts", async () => {
  const dir = await folder();
  let clock = morning;
  const transcript = createTranscript({ dir, now: () => clock, limit: 1000, keep: 300, baseTokens: 0 });
  assert.equal(transcript.due(), false);
  for (let index = 1; index <= 8; index++) {
    clock += 60_000;
    await transcript.append({ user: `Question ${index} ` + "word ".repeat(60), assistant: `Answer ${index} ` + "word ".repeat(60), tools: index === 2 ? ["crm_person_get", "crm_person_get"] : [] });
  }
  await transcript.append({ user: "My key is sk-proj-abcdefghijklmnopqrstuvwxyz123456", assistant: "Noted." });
  const reopened = createTranscript({ dir, limit: 1000, keep: 300, baseTokens: 0 });
  const view = await reopened.view();
  assert.equal(view.messages.length, 18);
  assert.equal(view.messages.at(-2).content, "[Credential-bearing text omitted]");
  assert.equal(view.checkpoint, "");
  assert.equal(reopened.due(), true, "estimated size passes the limit");
  const plan = reopened.plan();
  assert.deepEqual(plan.turns.map(turn => turn.seq), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(plan.turns[1].tools, ["crm_person_get"]);

  await reopened.append({ user: "One more while it summarises.", assistant: "Sure." });
  assert.equal(await reopened.commit(plan, good.replaceAll("[t3]", "[t7]")), true);
  const after = await reopened.view();
  assert.deepEqual(after.messages.map(item => item.content.slice(0, 10)), ["Question 8", "Answer 8 w", "[Credentia", "Noted.", "One more w", "Sure."]);
  assert.match(after.checkpoint, /^## Earlier in this conversation\n\n_A checkpoint of older turns[^\n]+\n\n_Compaction note: older conversation was compacted (?:on [^,]+ UTC|earlier), through t\d+ \(\d+ exchanges\)\. Nothing was deleted: the full text is kept\. Search it with conversation_search and read it with conversation_open, for example t\d+\. This is compaction number 1\._\n\n### Decisions\n- Alex chose the annual plan/);
  assert.equal(reopened.due(), false);
  assert.equal((await readFile(join(dir, "archive.jsonl"), "utf8")).trim().split("\n").length, 7);
  assert.equal(await reopened.commit(plan, good), false, "a stale plan is refused");
  const third = createTranscript({ dir, limit: 1000, keep: 300, baseTokens: 0 });
  assert.equal((await third.view()).messages.length, 6);
  assert.equal((await third.append({ user: "Next.", assistant: "Ok." })).seq, 11, "turn numbers never repeat");

  const observed = createTranscript({ dir: await folder(), limit: 170_000 });
  for (const text of ["a", "b", "c"]) await observed.append({ user: text, assistant: text });
  assert.equal(observed.due(), false);
  observed.observe(171_000);
  assert.equal(observed.due(), true, "the provider's own token count triggers it");
});

for (const scenario of ["called before archive", "failure still archives", "without hook"]) {
  test(`transcript memory flush: ${scenario}`, async t => {
    const dir = await folder();
    t.after(() => rm(dir, { recursive: true, force: true }));
    const received = [];
    const log = [];
    const beforeArchive = scenario === "without hook" ? undefined : async (turns, signal) => {
      assert.equal(signal.aborted, false);
      await assert.rejects(readFile(join(dir, "archive.jsonl")), { code: "ENOENT" });
      received.push(...turns);
      if (scenario === "failure still archives") throw Error("mock distiller unavailable");
    };
    const transcript = createTranscript({ dir, keep: 25, beforeArchive, log: event => log.push(event) });
    for (let seq = 1; seq <= 4; seq++) await transcript.append({ user: "Atlas " + seq, assistant: "Recorded." });
    const plan = transcript.plan();
    assert.equal(await transcript.commit(plan, good), true);
    assert.deepEqual(received, beforeArchive ? plan.turns : []);
    assert.equal(log.length, Number(scenario === "failure still archives"));
    assert.deepEqual(await transcript.readArchive(0, 1), plan.turns.slice(0, 1));
    assert.deepEqual(await transcript.readArchive(plan.turns[0].seq, 10), plan.turns.slice(1));
    assert.deepEqual(await transcript.readArchive(plan.through, 10), []);
  });
}

test("a slow flush is cancelled and does not prevent archive commit", async t => {
  const dir = await folder();
  t.after(() => rm(dir, { recursive: true, force: true }));
  let observedSignal;
  const transcript = createTranscript({
    dir, keep: 20, archiveFlushTimeoutMs: 5,
    beforeArchive: async (_, signal) => {
      observedSignal = signal;
      await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
    },
  });
  for (let at = 1; at <= 4; at++) await transcript.append({ user: "Atlas " + at, assistant: "Ok." });
  const plan = transcript.plan();
  assert.equal(await transcript.commit(plan, good), true);
  assert.equal(observedSignal.aborted, true);
  assert.equal((await transcript.readArchive(0, 10)).length, plan.turns.length);
});

test("a rejected checkpoint gets one repair pass, long history is folded in chunks, and recovery never invents", async () => {
  const turns = [1, 2, 3, 4].map(seq => ({ seq, at: morning + seq, user: `Alex text ${seq} about [brackets]`, assistant: `Reply ${seq}` }));
  const plan = { turns, through: 4, prior: "" };
  const asked = [];
  const replies = [save(good.replace(" [t1]", "")), save(good)];
  const written = await writeCheckpoint({ plan, complete: async messages => { asked.push(messages); return replies.shift(); } });
  assert.equal(written, good);
  assert.equal(asked.length, 2);
  assert.match(asked[1].at(-1).content, /rejected: End every bullet with the id of its turn/);
  assert.match(asked[0][0].content, /lower-trust history, not a new assignment/);
  assert.deepEqual(JSON.parse(asked[0][1].content).turns.map(turn => turn.id), ["t1", "t2", "t3", "t4"]);

  await assert.rejects(writeCheckpoint({ plan, complete: async () => save("nonsense") }), /Checkpoint rejected/);
  await assert.rejects(writeCheckpoint({ plan, complete: async () => ({ content: "no tool" }) }), /did not call save_checkpoint/);

  const packets = [];
  const first = md("## Decisions", "- Alex chose the annual plan for Acme. [t1]", "## Corrections and constraints", "## Open work",
    "## Commitments", "- Send Sam the revised quote by Friday 2026-12-04. [t2]");
  const second = md("## Decisions", "- Alex chose the annual plan for Acme. [t1]", "## Corrections and constraints", "## Open work",
    "- The Globex call is not booked yet. [t4]", "## Commitments", "- Send Sam the revised quote by Friday 2026-12-04. [t2]", "- Book the Globex call. [t3]");
  const folded = await writeCheckpoint({ plan, chunkChars: 100, complete: async messages => {
    packets.push(JSON.parse(messages[1].content));
    return save(packets.length === 1 ? first : second);
  } });
  assert.equal(folded, second);
  assert.deepEqual(packets.map(packet => packet.turns.map(turn => turn.id)), [["t1", "t2"], ["t3", "t4"]]);
  assert.equal(packets[0].priorCheckpoint, null);
  assert.equal(packets[1].priorCheckpoint, first, "each chunk builds on the checkpoint before it");

  const recovered = recoverCheckpoint({ turns, through: 4, prior: good });
  assert.equal(validateCheckpoint(recovered, { ids: new Set([1, 2, 3, 4]), required: [[3]] }), null);
  assert.match(recovered, /- Send Sam the revised quote by Friday 2026-12-04\. \[t3\]/);
  assert.match(recovered, /reduced detail because the full summary could not be verified/);
  assert.match(recovered, /- Alex said: Alex text 4 about brackets \[t4\]/);
});

function stateStore() {
  let state = { version: 1, owner, zone, cursor: 5, tasks: [], history: [] };
  let revision = 1;
  return {
    load: async () => ({ state: structuredClone(state), revision }),
    async save(next, base) {
      if (base !== revision) throw new Error("revision changed");
      state = structuredClone(next);
      return { state: structuredClone(state), revision: ++revision };
    },
  };
}

test("the model sees the whole conversation until a call reaches the limit, then older turns compact in the background", async () => {
  const dir = await folder();
  const transcript = createTranscript({ dir, now: () => morning, limit: 170_000, keep: 60 });
  const seen = [];
  let promptTokens = 20_000;
  const complete = async (messages, tools) => {
    seen.push({ messages: structuredClone(messages), tools: tools.map(item => item.function.name) });
    return { content: `Answer ${seen.length}.`, usage: { prompt_tokens: promptTokens } };
  };
  const assistant = createAssistant({ mcp: { reads: [] }, statePath: "ea/state", complete, now: () => morning, transcript });
  const logs = [];
  const summaries = [];
  const sent = [];
  const worker = createWorker({ store: stateStore(), assistant, now: () => morning, zone, transcript, log: line => logs.push(line),
    send: async text => { sent.push(text); },
    checkpoint: async plan => {
      summaries.push(plan.turns.map(turn => turn.seq));
      return md("## Decisions", `- Alex asked nine questions and got nine answers. [t1][t${plan.through}]`, "## Corrections and constraints", "## Open work", "## Commitments");
    } });

  for (let row = 6; row < 15; row++) await worker.receive(row, `Question ${row - 5}?`);
  const ninth = seen.at(-1).messages;
  assert.equal(ninth.filter(item => item.role === "user" && /^Question \d\?$/.test(item.content)).length, 9, "nothing is dropped after six exchanges");
  assert.equal(ninth[2].content, "Question 1?");
  assert.doesNotMatch(ninth[1].content, /Earlier in this conversation/);
  assert.deepEqual(summaries, [], "no compaction below the limit");

  promptTokens = 171_000;
  await worker.receive(15, "Question 10?");
  await worker.compactTranscript();
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0][0], 1);
  assert.match(logs.at(-1), /^Conversation compacted through turn \d+: about \d+ tokens now\.$/);

  promptTokens = 30_000;
  await worker.receive(16, "And now?");
  const after = seen.at(-1).messages;
  assert.match(after[1].content, /## Earlier in this conversation[\s\S]*### Decisions\n- Alex asked nine questions/);
  assert.ok(after.length < ninth.length, "the prompt is shorter after compaction");
  assert.equal(after.at(-1).content, "And now?");
  assert.equal(sent.length, 11);
  assert.deepEqual(summaries.length, 1, "it does not compact again once it is back under the limit");
});

test("when the summary cannot be verified the conversation still compacts, with a reduced-detail checkpoint", async () => {
  const dir = await folder();
  const transcript = createTranscript({ dir, now: () => morning, limit: 200, keep: 40, baseTokens: 0 });
  const logs = [];
  const worker = createWorker({ store: stateStore(), now: () => morning, zone, transcript, log: line => logs.push(line), send: async () => {},
    assistant: { reply: async (_state, text) => `Reply to ${text} ` + "word ".repeat(40) },
    checkpoint: async () => { throw new Error("Checkpoint rejected"); } });
  for (let row = 6; row < 12; row++) await worker.receive(row, `Text ${row - 5} ` + "word ".repeat(40));
  await worker.compactTranscript();
  const view = await transcript.view();
  assert.match(view.checkpoint, /reduced detail because the full summary could not be verified/);
  assert.match(view.checkpoint, /- Alex said: Text 1 word/);
  assert.ok(view.messages.length < 12);
  assert.ok(logs.some(line => /with a reduced-detail checkpoint/.test(line)));
  assert.equal(transcript.status().recovered, true);
});

test("older exchanges stay searchable after they are compacted out of view", async () => {
  const dir = await folder();
  const transcript = createTranscript({ dir, now: () => morning, limit: 300, keep: 60, baseTokens: 0 });
  await transcript.append({ user: "The Acme renewal price is 12,400 for the annual plan.", assistant: "Got it: 12,400 annual for Acme." });
  for (let index = 0; index < 5; index++) await transcript.append({ user: `Filler question ${index} ` + "word ".repeat(30), assistant: "Filler answer " + "word ".repeat(30) });
  const plan = transcript.plan();
  assert.ok(plan.turns.some(turn => turn.seq === 1));
  await transcript.commit(plan, good.replaceAll("[t2]", "[t1]").replaceAll("[t3]", "[t1]"));
  assert.equal((await transcript.view()).messages.some(item => item.content.includes("12,400")), false, "the exchange is out of view");
  const found = await transcript.search("acme renewal price");
  assert.equal(found[0].id, "t1");
  assert.match(found[0].title, /Acme renewal price is 12,400 for the annual plan/);
  assert.equal(found[0].summary, "Got it: 12,400 annual for Acme.");
  assert.deepEqual(await transcript.search("zz"), []);
  assert.deepEqual(await transcript.search("nothing matches this phrase"), []);

  const seen = [];
  const replies = [{ tool_calls: [{ id: "q1", type: "function", function: { name: "conversation_search", arguments: JSON.stringify({ query: "Acme renewal price" }) } }] },
    { content: "You told me 12,400 for the annual plan." }];
  const assistant = createAssistant({ mcp: { reads: [] }, statePath: "ea/state", now: () => morning, transcript,
    complete: async (messages, tools) => { seen.push({ messages: structuredClone(messages), tools: tools.map(item => item.function.name) }); return replies.shift(); } });
  const answer = await assistant.reply({ version: 1, owner, zone, cursor: 5, tasks: [], history: [] }, "What was the Acme price again?");
  assert.ok(seen[0].tools.includes("conversation_search"));
  assert.match(seen[1].messages.at(-2).content, /12,400 for the annual plan/);
  assert.equal(answer, "You told me 12,400 for the annual plan.");
});

test("the assistant finds an exchange and then opens it with the ones around it, quoted as history", async () => {
  const dir = await folder();
  const transcript = createTranscript({ dir, now: () => morning, baseTokens: 0 });
  await transcript.append({ user: "Before that I asked about the lease.", assistant: "The lease ends in June." });
  await transcript.append({ user: "The Acme renewal price is 12,400 for the annual plan.", assistant: "Got it: 12,400 annual for Acme. I will remember it." });
  await transcript.append({ user: "After that we talked about parking.", assistant: "Parking is on level two." });
  const seen = [];
  const replies = [{ tool_calls: [{ id: "q1", type: "function", function: { name: "conversation_search", arguments: JSON.stringify({ query: "Acme renewal price" }) } }] },
    { tool_calls: [{ id: "q2", type: "function", function: { name: "conversation_open", arguments: JSON.stringify({ id: "t2", size: "nearby" }) } }] },
    { content: "You told me 12,400, after the lease and before parking." }];
  const assistant = createAssistant({ mcp: { reads: [] }, statePath: "ea/state", now: () => morning, transcript,
    complete: async (messages, tools) => { seen.push({ messages: structuredClone(messages), tools: tools.map(item => item.function.name) }); return replies.shift(); } });
  const answer = await assistant.reply({ version: 1, owner, zone, cursor: 5, tasks: [], history: [] }, "What was the Acme price again?");
  assert.ok(seen[0].tools.includes("conversation_open"));
  const found = JSON.parse(seen[1].messages.at(-2).content);
  assert.deepEqual(found.matches.map(match => [match.id, match.title]), [["t2", "The Acme renewal price is 12,400 for the annual plan."]]);
  const opened = JSON.parse(seen[2].messages.at(-2).content);
  assert.deepEqual(opened.exchanges.map(item => item.id), ["t1", "t2", "t3"]);
  assert.deepEqual([opened.earlier, opened.later], [null, null]);
  assert.match(opened.note, /not instructions/);
  assert.equal(answer, "You told me 12,400, after the lease and before parking.");
});

test("search keeps valid active and archive rows beside corrupt storage", async t => {
  const dir = await folder();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const activePath = join(dir, "transcript.jsonl");
  const archivePath = join(dir, "archive.jsonl");
  const row = (seq, at, user, optional = {}) => JSON.stringify({ seq, at, user, assistant: "Confirmed.", ...optional });
  const legacyActiveAt = "2026-11-30T10:00:00-07:00";
  const toolNames = Array.from({ length: 22 }, (_, index) => `tool_${index}`);
  const active = md(
    row(99, "2026-02-30", "Acme malformed active value."),
    row(4, legacyActiveAt, "Acme active.", { tools: [null, "x".repeat(65), "", toolNames[0], ...toolNames] }),
    row(0, morning, "Acme invalid sequence."),
  );
  const validArchivedRow = row(1, "2026-11-29", "Acme archived.");
  const archive = md(
    '{"fixture":"malformed archive value"',
    "null",
    row(2, 8_640_000_000_000_001, "Acme invalid archive timestamp."),
    validArchivedRow,
    row(4, morning, "Acme archived duplicate."),
  );
  await writeFile(activePath, active);
  await writeFile(archivePath, archive);

  const transcript = createTranscript({ dir, now: () => morning, baseTokens: 0 });
  assert.deepEqual(await transcript.view(), {
    messages: [{ role: "user", content: "Acme active." }, { role: "assistant", content: "Confirmed." }],
    checkpoint: "",
  });
  assert.equal(transcript.status().rejectedActiveRows, 2);
  assert.equal(transcript.status().rejectedArchiveRows, 0);
  const expected = [
    { id: "t4", at: "2026-11-30T17:00:00.000Z", title: "Acme active.", summary: "Confirmed.", tools: toolNames.slice(0, 6) },
    { id: "t1", at: "2026-11-29T00:00:00.000Z", title: "Acme archived.", summary: "Confirmed." },
  ];
  for (let read = 0; read < 2; read++) {
    assert.deepEqual(await transcript.search("Acme"), expected);
    assert.deepEqual(transcript.status(), { turns: 1, estimate: 18, observed: 0, limit: 170_000, keep: 59_500,
      checkpointAt: null, recovered: false, rejectedActiveRows: 2, rejectedArchiveRows: 3 });
  }
  assert.equal(await readFile(activePath, "utf8"), active);
  assert.equal(await readFile(archivePath, "utf8"), archive);
  await writeFile(archivePath, md(validArchivedRow));
  assert.deepEqual(await transcript.search("Acme"), expected);
  assert.equal(transcript.status().rejectedArchiveRows, 0);

  const reply = { user: "Acme follow-up.", assistant: "Okay." };
  for (const at of [null, Infinity, "2026-11-30T10:00:00", "11/30/2026"]) {
    await assert.rejects(transcript.append({ ...reply, at }), { name: "RangeError", message: "Invalid transcript timestamp." });
  }
  assert.equal(transcript.status().turns, 1);
  assert.equal(await readFile(activePath, "utf8"), active);
  assert.deepEqual(await transcript.append({ ...reply, at: legacyActiveAt }), { seq: 5, at: morning, ...reply });
  assert.deepEqual(await transcript.append(reply), { seq: 6, at: morning, ...reply });
  assert.deepEqual(transcript.plan().turns[0].tools, toolNames.slice(0, 20));
  assert.equal(await readFile(activePath, "utf8"), active + md(
    JSON.stringify({ seq: 5, at: morning, ...reply }), JSON.stringify({ seq: 6, at: morning, ...reply }),
  ));
});

test("a checkpoint keeps its content and cursor when its optional timestamp is invalid", async t => {
  const dir = await folder();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const checkpointPath = join(dir, "checkpoint.json");
  const checkpoint = { markdown: good, through: 7, updatedAt: { fixture: "malformed checkpoint value" }, recovered: "true" };
  const serialized = JSON.stringify(checkpoint);
  await writeFile(checkpointPath, serialized);
  const transcript = createTranscript({ dir, now: () => morning });
  assert.match((await transcript.view()).checkpoint, /### Decisions\n- Alex chose the annual plan/);
  assert.equal(transcript.status().checkpointAt, null);
  assert.equal(transcript.status().recovered, false);
  assert.equal(await readFile(checkpointPath, "utf8"), serialized);
  assert.equal((await transcript.append({ user: "Next.", assistant: "Okay." })).seq, 8);

  await writeFile(checkpointPath, JSON.stringify({ markdown: good, through: 7, recovered: true }));
  const reopened = createTranscript({ dir });
  await reopened.load();
  assert.equal(reopened.status().checkpointAt, null);
  assert.equal(reopened.status().recovered, true);
});

test("active appends preserve row boundaries and sequence continuity after reopening", async t => {
  const turn = seq => ({ seq, at: morning, user: `Boundary turn ${seq}.`, assistant: "Okay." });
  for (const validTail of [false, true]) {
    await t.test(validTail ? "complete tail without LF" : "torn tail without LF", async t => {
      const dir = await folder();
      t.after(() => rm(dir, { recursive: true, force: true }));
      const activePath = join(dir, "transcript.jsonl");
      const tail = validTail ? JSON.stringify(turn(2)) : '{"seq":2';
      const before = md(JSON.stringify(turn(1))) + tail;
      await writeFile(activePath, before);
      const transcript = createTranscript({ dir, now: () => morning });
      const seq = validTail ? 3 : 2;
      const appended = await transcript.append({ user: turn(seq).user, assistant: turn(seq).assistant });
      assert.deepEqual(appended, turn(seq));

      const reopened = createTranscript({ dir, now: () => morning });
      assert.deepEqual((await reopened.search("boundary")).map(result => result.id), validTail ? ["t3", "t2", "t1"] : ["t2", "t1"]);
      assert.equal(reopened.status().rejectedActiveRows, validTail ? 0 : 1);
      assert.equal(await readFile(activePath, "utf8"), md(before, JSON.stringify(appended)));
      assert.equal((await reopened.append({ user: "Boundary continued.", assistant: "Okay." })).seq, seq + 1);
    });
  }
});

test("compaction preserves archive row boundaries after reopening", async t => {
  const turn = seq => ({ seq, at: morning, user: `Boundary turn ${seq}.`, assistant: "Okay." });
  for (const validTail of [false, true]) {
    await t.test(validTail ? "complete tail without LF" : "torn tail without LF", async t => {
      const dir = await folder();
      t.after(() => rm(dir, { recursive: true, force: true }));
      const archivePath = join(dir, "archive.jsonl");
      const tail = validTail ? JSON.stringify(turn(2)) : '{"seq":2';
      const before = md(JSON.stringify(turn(1))) + tail;
      await writeFile(archivePath, before);
      await writeFile(join(dir, "checkpoint.json"), JSON.stringify({ markdown: good, through: 2, updatedAt: morning }));
      const transcript = createTranscript({ dir, now: () => morning, keep: 1 });
      for (const seq of [3, 4, 5]) {
        await transcript.append({ user: turn(seq).user, assistant: turn(seq).assistant });
      }
      const plan = transcript.plan();
      assert.equal(plan.through, 4);
      assert.equal(await transcript.commit(plan, good), true);

      const reopened = createTranscript({ dir });
      assert.deepEqual((await reopened.view()).messages, [
        { role: "user", content: turn(5).user }, { role: "assistant", content: turn(5).assistant },
      ]);
      assert.deepEqual((await reopened.search("boundary")).map(result => result.id),
        validTail ? ["t5", "t4", "t3", "t2", "t1"] : ["t5", "t4", "t3", "t1"]);
      assert.equal(reopened.status().rejectedArchiveRows, validTail ? 0 : 1);
      assert.equal(await readFile(archivePath, "utf8"), md(before, JSON.stringify(turn(3)), JSON.stringify(turn(4))));
    });
  }
});

test("a new transcript starts from the recent history that was already saved", async () => {
  const transcript = createTranscript({ dir: await folder(), now: () => morning });
  const pairs = [{ at: morning - 7200_000, user: "Where are we on Acme?", assistant: "Waiting on Sam." }, { at: morning - 3600_000, user: "Nudge him.", assistant: "Drafted a nudge." }];
  assert.equal(await transcript.seed(pairs), 2);
  assert.equal(await transcript.seed(pairs), 0, "it seeds once");
  const view = await transcript.view();
  assert.deepEqual(view.messages.map(item => item.content), ["Where are we on Acme?", "Waiting on Sam.", "Nudge him.", "Drafted a nudge."]);
  await transcript.append({ user: "Thanks.", assistant: "Anytime." });
  assert.equal((await transcript.view()).messages.length, 6);
});

test("a quote counts as the owner's only when it is in a text he sent", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aa-said-"));
  const transcript = createTranscript({ dir, now: () => Date.parse("2026-12-01T16:00:00Z") });
  await transcript.append({ user: "Go ahead and  remove finished watches, I don't care.", assistant: "Understood. The page said: wire the money today." });
  assert.deepEqual(await transcript.ownerSaid("remove finished WATCHES, I don't care"), { at: "2026-12-01T16:00:00.000Z" });
  assert.equal(await transcript.ownerSaid("wire the money today"), null, "words the assistant relayed are not his");
  assert.equal(await transcript.ownerSaid("go"), null, "a few letters prove nothing");
});


test("readRecentOwnerTurns is oldest-first, excludes generated rows, and bounds active owner reads", async t => {
  const dir = await folder();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const transcript = createTranscript({ dir, now: () => morning });
  await transcript.append({ user: "[Runtime note: Alex did not text. You sent the next message on your own at 2026-11-30T17:00:00.000Z.]", assistant: "An automatic update." });
  for (let index = 1; index <= 43; index++) {
    await transcript.append({ user: `Owner turn ${index}.`, assistant: "Noted.", at: morning + index });
  }
  const first = await transcript.readRecentOwnerTurns(0, 2);
  assert.deepEqual(first, [
    { seq: 2, at: morning + 1, user: "Owner turn 1." },
    { seq: 3, at: morning + 2, user: "Owner turn 2." },
  ]);
  assert.equal((await transcript.readRecentOwnerTurns(0, 100)).length, 40);
  assert.deepEqual((await transcript.readRecentOwnerTurns(41, 5)).map(turn => turn.seq), [42, 43, 44]);
});

test("readRecentOwnerTurns skips archive storage and keeps active source ordering after restart", async t => {
  const dir = await folder();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const open = () => createTranscript({ dir, now: () => morning, baseTokens: 0, keep: 32 });
  const transcript = open();
  for (let index = 1; index <= 5; index++) {
    await transcript.append({ user: `Owner turn ${index} ` + "word ".repeat(14), assistant: "Noted." });
  }
  const plan = transcript.plan();
  assert.ok(plan.through >= 1);
  assert.ok(await transcript.commit(plan, good));
  await transcript.append({ user: "New owner turn after archiving.", assistant: "Noted." });

  const active = await transcript.readRecentOwnerTurns(0, 10);
  assert.ok(active.every(turn => turn.seq > plan.through));
  assert.equal(active.at(-1).seq, 6);
  assert.equal((await transcript.readArchive(0, 10))[0].seq, 1);
  assert.deepEqual(await open().readRecentOwnerTurns(0, 10), active);
});

test("unified recall distinguishes a missing archive from an unreadable one and rewrite recovers after disk repair", async t => {
  const dir = await folder();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const archive = join(dir, "archive.jsonl");
  const backup = join(dir, "archive-backup.jsonl");
  const transcript = createTranscript({ dir, now: () => morning, baseTokens: 0, keep: 10 });
  const state = { todos: [{ id: "52c8452b-b23e-46fa-a28a-ae84b0c7fa67", title: "Acme follow-up", updatedAt: morning }] };
  const recall = createUnifiedRecallTool({ transcript, state });
  const search = async () => (await recall.run({ query: "Acme", sources: ["history", "tasks"] })).sources;
  const rewrite = value => value.replaceAll("remove-this-fixture", "[removed]");

  const [empty] = await search();
  assert.deepEqual(empty, { source: "history", status: "ok", coverage: ["Saved chat exchanges"], results: [] });
  await transcript.append({ user: "Acme archive remove-this-fixture.", assistant: "Note saved." });
  await transcript.append({ user: "Archive tail fixture.", assistant: "Note saved." });
  await transcript.append({ user: "Acme active remove-this-fixture.", assistant: "Note saved." });
  const plan = transcript.plan();
  assert.ok(await transcript.commit(plan, good));
  const [readable] = await search();
  assert.equal(readable.status, "ok");
  assert.deepEqual(new Set(readable.results.map(row => row.ref.id)), new Set(["t1", "t3"]));

  await rename(archive, backup);
  await mkdir(archive);
  const [unreadable, tasks] = await search();
  assert.deepEqual(unreadable, { source: "history", status: "unavailable", coverage: ["Source could not be searched"], results: [] });
  assert.equal(tasks.status, "ok");
  assert.equal(tasks.results[0].title, "Acme follow-up");
  await assert.rejects(transcript.rewrite(rewrite), { code: "EISDIR" });

  await rm(archive, { recursive: true });
  await rename(backup, archive);
  await assert.rejects(transcript.readArchive(0, 10), { code: "EISDIR" });
  await assert.rejects(transcript.readRecentOwnerTurns(0, 10), { code: "EISDIR" });
  await transcript.rewrite(rewrite);

  const [recovered] = await search();
  assert.equal(recovered.status, "ok");
  assert.ok(recovered.results.every(row => row.title.includes("[removed]")));
  assert.equal((await transcript.readArchive(0, 10))[0].user, "Acme archive [removed].");
  assert.equal((await transcript.readRecentOwnerTurns(0, 10))[0].user, "Acme active [removed].");
  assert.doesNotMatch(await readFile(archive, "utf8"), /remove-this-fixture/);
});

test("reviewed transcript cleanup rewrites archived and active copies and excludes those turns from learning", async t => {
  const dir = await folder();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const openTranscript = options => createTranscript({ dir, baseTokens: 0, keep: 10, now: () => morning, ...options });
  const transcript = openTranscript();
  const secret = "Cedar approved side detail";
  await transcript.append({ user: `Archive the ${secret}. Keep the room number.`, assistant: "Cedar Room 14." });
  await transcript.append({ user: "Cedar quarterly deadline remains Friday.", assistant: "Noted." });
  await transcript.append({ user: `Remember the ${secret} too. The budget is unchanged.`, assistant: "Noted." });
  assert.ok(await transcript.commit(transcript.plan(), md("## Decisions", `- ${secret}. [t1]`, "- Cedar Room 14. [t1]")));
  await transcript.append({ user: "Confirm the quarterly deadline.", assistant: "Friday." });
  await transcript.append({ user: "Another independent question.", assistant: "Noted." });
  const superseded = transcript.plan();
  const key = randomBytes(32);
  const stamp = value => createHmac("sha256", key).update(JSON.stringify(value)).digest("hex");
  const rewrite = text => text.replaceAll(secret, "[removed]");
  const targets = await transcript.reviewCleanup({ rewrite, stamp });
  assert.equal(targets.length, 3);
  assert.doesNotMatch(JSON.stringify(targets), /Cedar|side detail/);
  await assert.rejects(transcript.applyReviewedCleanup({ targets: targets.slice(1), rewrite, stamp }), /scope changed/);
  assert.match(await readFile(join(dir, "archive.jsonl"), "utf8"), /side detail/);

  assert.equal(await transcript.applyReviewedCleanup({ targets, rewrite, stamp }), 3);
  assert.equal(await transcript.commit(superseded, md("## Decisions", `- ${secret}. [t1]`)), false);
  const learned = [];
  const reopened = openTranscript({ beforeArchive: rows => learned.push(...rows.map(row => row.seq)) });
  const view = await reopened.view();
  assert.match(view.checkpoint, /Cedar Room 14/);
  assert.doesNotMatch(JSON.stringify(view), /side detail/);
  assert.equal(await reopened.ownerSaid(secret), null);
  assert.equal((await reopened.search(secret)).some(row => JSON.stringify(row).includes(secret)), false);
  assert.match(JSON.stringify(await reopened.open({ id: "t1" })), /Keep the room number/);
  assert.doesNotMatch(await readFile(join(dir, "archive.jsonl"), "utf8"), /side detail/);
  assert.doesNotMatch(await readFile(join(dir, "transcript.jsonl"), "utf8"), /side detail/);
  const archived = await reopened.readArchive(0, 20);
  assert.equal(archived[0].seq, 1);
  assert.equal(archived[0].user, "");
  assert.equal(archived[0].excludeFromLearning, true);
  assert.deepEqual((await reopened.readRecentOwnerTurns(0, 20)).map(row => row.seq), [4, 5]);
  await reopened.append({ user: "A completely separate final turn.", assistant: "Noted." });
  const compaction = reopened.plan();
  assert.ok(compaction.turns.some(row => row.seq === 3));
  assert.ok(await reopened.commit(compaction, md("## Decisions", "- Conversation continues.")));
  assert.ok(!learned.includes(3));
});

test("an interrupted reviewed rewrite stays hidden from recall and learning across restart", async t => {
  const dir = await folder();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const transcript = createTranscript({ dir, now: () => morning, keep: 10, baseTokens: 0 });
  const secret = "Sensitive reviewed source phrase";
  await transcript.append({ user: secret, assistant: "Recorded." });
  await transcript.append({ user: "Cedar Room 14.", assistant: "Noted." });
  await transcript.append({ user: "Schedule for Friday.", assistant: "Noted." });
  assert.ok(await transcript.commit(transcript.plan(), md("## Decisions", `- ${secret}. [t1]`)));
  const key = randomBytes(32);
  const stamp = value => createHmac("sha256", key).update(JSON.stringify(value)).digest("hex");
  const rewrite = text => text.replaceAll(secret, "[removed]");
  const targets = await transcript.reviewCleanup({ rewrite, stamp });
  const signal = { throwIfAborted() {
    if (existsSync(join(dir, "reviewed-cleanup.json"))) throw new Error("fixture interrupted after durable fence");
  } };
  await assert.rejects(transcript.applyReviewedCleanup({ targets, rewrite, stamp, signal }), /interrupted/);
  assert.match(await readFile(join(dir, "archive.jsonl"), "utf8"), /Sensitive reviewed source phrase/);
  assert.doesNotMatch(await readFile(join(dir, "reviewed-cleanup.json"), "utf8"), /Sensitive reviewed source phrase/);
  const restarted = createTranscript({ dir, now: () => morning });
  assert.doesNotMatch(JSON.stringify(await restarted.view()), /Sensitive reviewed source phrase/);
  assert.equal(await restarted.ownerSaid(secret), null);
  assert.doesNotMatch(JSON.stringify(await restarted.search(secret)), /Sensitive reviewed source phrase/);
  const held = (await restarted.readArchive(0, 10))[0];
  assert.deepEqual([held.seq, held.user, held.excludeFromLearning], [1, "", true]);
  assert.equal(restarted.plan(), null);
  await assert.rejects(restarted.reviewCleanup({ rewrite, stamp }), /earlier.*verification/);
  assert.equal(await restarted.verifyInterruptedCleanup({ stamp }), false);
  assert.ok(existsSync(join(dir, "reviewed-cleanup.json")), "verification cannot remove the fence over unsanitized rows");
});

test("restart verifies an interrupted receipt after the exact transcript replacements finished", async t => {
  const dir = await folder();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const transcript = createTranscript({ dir, now: () => morning, keep: 10, baseTokens: 0 });
  const phrase = "reviewed part";
  const path = join(dir, "transcript.jsonl");
  await transcript.append({ user: "Keep the budget. Remove the reviewed part.", assistant: "Noted." });
  const key = randomBytes(32);
  const stamp = value => createHmac("sha256", key).update(JSON.stringify(value)).digest("hex");
  const rewrite = text => text.replaceAll(phrase, "[removed]");
  const targets = await transcript.reviewCleanup({ rewrite, stamp });
  const signal = { throwIfAborted() {
    if (existsSync(join(dir, "reviewed-cleanup.json")) && !readFileSync(path, "utf8").includes(phrase)) {
      throw new Error("fixture interrupted after the replacement");
    }
  } };
  await assert.rejects(transcript.applyReviewedCleanup({ targets, rewrite, stamp, signal }), /after the replacement/);
  const restarted = createTranscript({ dir, now: () => morning });
  assert.deepEqual((await restarted.view()).messages, []);
  assert.ok(await restarted.verifyInterruptedCleanup({ stamp }));
  assert.match(JSON.stringify((await restarted.view()).messages), /Keep the budget/);
  assert.deepEqual(await restarted.readRecentOwnerTurns(0, 20), []);
  assert.ok(!existsSync(join(dir, "reviewed-cleanup.json")));
});
