import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { stateSchema } from "../autonomy/schedules.mjs";
import { createMessagesWorker as createWorker } from "../imessage/create-messages-worker.mjs";
import { createFailureJournal, readFailureDay } from "./failure-journal.mjs";
import { createNightlyDiagnostics } from "./nightly-report.mjs";

const zone = "America/Denver";
const fixture = async (t, initial = "2026-12-04T19:00:00Z") => {
  const dir = await mkdtemp(join(tmpdir(), "iphone-agent-diagnostics-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let at = Date.parse(initial);
  const now = () => at;
  const advance = value => { at = Date.parse(value); };
  return { dir, now, advance, journal: createFailureJournal({ dir, zone, now }) };
};

test("the failure logger records fixed codes and a validated status in the owner's local day", async t => {
  const { dir, advance, journal } = await fixture(t);
  const sourceText = "Owner's text, with password: fake-secret";
  journal.record(sourceText);
  journal.record("reply_timeout", sourceText);
  advance("2026-12-05T06:59:00Z");
  journal.record("reply_provider", 429);
  journal.record("reply_provider", "401");
  advance("2026-12-05T07:01:00Z");
  journal.record("tapback_unconfirmed");
  await journal.drain();
  const firstDay = join(dir, "events", "2026-12-04.jsonl");
  const lines = (await readFile(firstDay, "utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines.map(({ code, status }) => [code, status]), [["reply_timeout", undefined], ["reply_provider", 429], ["reply_provider", undefined]]);
  assert.doesNotMatch(JSON.stringify(lines), /fake-secret|Owner's text/);
  assert.equal((await stat(firstDay)).mode & 0o777, 0o600);
  assert.equal((await stat(join(dir, "events"))).mode & 0o777, 0o700);
  assert.equal((await readFailureDay(join(dir, "events"), "2026-12-05", zone)).groups[0].code, "tapback_unconfirmed");
  await assert.rejects(readFailureDay(dir, "../private", zone), RangeError);
});

test("the real worker records reply and delivery failures without message or provider text", async t => {
  const { dir, journal } = await fixture(t);
  let state = stateSchema.parse({ version: 1, owner: "+15551234567", zone, cursor: 5, tasks: [], history: [] });
  let revision = 0;
  const worker = createWorker({ recordFailure: journal.record,
    store: {
      load: async () => ({ state: structuredClone(state), revision }),
      save: async (next, previous) => {
        assert.equal(previous, revision);
        state = stateSchema.parse(next);
        return { state: structuredClone(state), revision: ++revision };
      },
    },
    assistant: { async reply(_state, text) {
      if (text === "Owner's private request") throw Object.assign(new Error("Provider response with private details"), { status: 429 });
      return "Fixture answer.";
    } },
    send: async text => {
      if (text.includes("Fixture answer")) throw new Error("Private transport response");
    },
  });
  await worker.receive(6, "Owner's private request");
  await worker.receive(7, "Another private request");
  await journal.drain();
  const events = await readFile(join(dir, "events", "2026-12-04.jsonl"), "utf8");
  assert.deepEqual(events.trim().split("\n").map(line => JSON.parse(line).code), ["reply_provider", "messages_send_unknown"]);
  assert.doesNotMatch(events, /private|request|transport response|15551234567/);
});

test("the 3 a.m. report groups verified failures and records analysis once across worker restarts", async t => {
  const home = await fixture(t);
  home.journal.record("reply_provider", 429);
  home.journal.record("reply_provider", 429);
  home.journal.record("typing_clear_failed");
  await home.journal.drain();
  const report = join(home.dir, "reports", "2026-12-04.md");
  const modelCalls = [];
  const check = () => createNightlyDiagnostics({ ...home, zone, async complete(messages, tools, options) {
    modelCalls.push(JSON.parse(messages[1].content));
    assert.equal(tools.length, 1);
    assert.equal(options.toolChoice.function.name, "report_failure_analysis");
    const groups = [{ id: "reply_provider_429", cause: "Rate limiting is likely.", evidence: "Two responses were HTTP 429.",
      solution: "Check the provider's limit and queue bursts.", rationale: "Fewer concurrent calls can reduce quota pressure.", confidence: "medium" },
    { id: "unobserved", cause: "fabricated", evidence: "fake", solution: "fake", rationale: "fake", confidence: "high" }];
    return { tool_calls: [{ function: { name: "report_failure_analysis", arguments: JSON.stringify({ groups }) } }] };
  } });
  home.advance("2026-12-05T09:59:00Z");
  const first = check();
  assert.equal(await first(), Date.parse("2026-12-05T10:00:00Z"));
  await assert.rejects(readFile(report), { code: "ENOENT" });
  home.advance("2026-12-05T10:00:00Z");
  await first();
  const text = await readFile(report, "utf8");
  assert.match(text, /2 failure groups from 3 journal entries/);
  assert.match(text, /HTTP 429\. 2 recorded/);
  assert.match(text, /Two responses were HTTP 429/);
  assert.match(text, /Fewer concurrent calls can reduce quota pressure/);
  assert.match(text, /typing_clear_failed[\s\S]*compose box may have changed/);
  assert.doesNotMatch(text, /fabricated|unobserved/);
  assert.deepEqual(modelCalls[0].map(({ id, count }) => [id, count]), [["reply_provider_429", 2], ["typing_clear_failed", 1]]);
  assert.equal((await stat(report)).mode & 0o777, 0o600);
  await check()();
  assert.equal(modelCalls.length, 1);
  assert.equal(await readFile(report, "utf8"), text);
});

test("fallback reports keep hypotheses, disclose damaged input and age out only dated diagnostics", async t => {
  const home = await fixture(t);
  home.journal.record("messages_send_unknown");
  await home.journal.drain();
  await writeFile(join(home.dir, "events", "2026-12-04.jsonl"), "not JSON\n", { flag: "a" });
  await writeFile(join(home.dir, "events", "2026-10-01.jsonl"), "older event");
  await mkdir(join(home.dir, "reports"));
  await writeFile(join(home.dir, "reports", "notes.md"), "keep");
  home.advance("2026-12-05T16:00:00Z");
  const check = createNightlyDiagnostics({ ...home, zone, async complete() { throw new Error("Synthetic provider error"); } });
  await check();
  const text = await readFile(join(home.dir, "reports", "2026-12-04.md"), "utf8");
  assert.match(text, /journal is incomplete/);
  assert.match(text, /Check the conversation and Messages availability before trying again/);
  assert.match(text, /This is a hypothesis/);
  assert.doesNotMatch(text, /Synthetic provider error|not JSON/);
  assert.deepEqual(await readdir(join(home.dir, "events")), ["2026-12-04.jsonl"]);
  assert.equal(await readFile(join(home.dir, "reports", "notes.md"), "utf8"), "keep");
});

test("quiet days produce a report without a model call across the daylight-saving transition", async t => {
  const home = await fixture(t, "2026-03-07T22:00:00Z");
  await home.journal.initialize();
  const check = createNightlyDiagnostics({ ...home, zone, complete: () => assert.fail("Quiet days use no model.") });
  assert.equal(await check(), Date.parse("2026-03-08T09:00:00Z"));
  home.advance("2026-03-08T09:00:00Z");
  await check();
  assert.match(await readFile(join(home.dir, "reports", "2026-03-07.md"), "utf8"), /No failures were recorded/);
});
