import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createLedger, during } from "./create-ledger.mjs";

const at = date => Date.parse(`${date}T00:00:00Z`);
const range = (from, to) => ({ from: at(from), to: at(to) });
const completeCoverage = { complete: true, unreadableFiles: 0, malformedRows: 0, directoryUnavailable: false,
  unrecordedWrites: 0, unrecordedWritesUncertain: false };

async function temporaryDirectory(t) {
  const dir = await mkdtemp(join(tmpdir(), "aa-ledger-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("usage coverage excludes malformed rows and tracks unreadable files in the selected interval", async t => {
  const dir = await temporaryDirectory(t);
  const ledger = createLedger({ dir, now: () => at("2026-04-30") });
  const row = (date, details = {}) => ({ at: at(date), in: 50, cached: 20, out: 10, reasoning: 2, cost: 0.002, ...details });
  const healthy = row("2026-02-15", { kind: "sweep", model: "fixture", ms: 500 });
  const malformed = [
    '{"at":',
    "null",
    JSON.stringify({ ...healthy, at: String(healthy.at) }),
    JSON.stringify({ ...healthy, at: 8.64e15 + 1 }),
    JSON.stringify({ ...healthy, in: "500" }),
    JSON.stringify({ ...healthy, cached: -1 }),
    JSON.stringify({ ...healthy, reasoning: undefined }),
    JSON.stringify({ ...healthy, ms: "500" }),
    JSON.stringify({ ...healthy, cost: 0 }).replace('"cost":0', '"cost":1e400'),
  ];
  await writeFile(join(dir, "2026-01.jsonl"), JSON.stringify(row("2026-01-10")) + "\n");
  await writeFile(join(dir, "2026-02.jsonl"), [
    JSON.stringify(healthy),
    ...malformed,
    JSON.stringify(row("2026-02-16", { in: 100, cached: 25, out: 15, reasoning: 3, cost: 0.003 })),
    JSON.stringify(row("2026-02-02", { out: "2" })),
    "",
  ].join("\n"));
  await mkdir(join(dir, "2026-03.jsonl"));

  const report = await ledger.report({ ...range("2026-02-10", "2026-04-01"), groupBy: "model" });
  assert.deepEqual(report.coverage, { ...completeCoverage, complete: false, unreadableFiles: 1, malformedRows: malformed.length });
  assert.deepEqual([report.calls, report.inputTokens, report.cachedInputTokens, report.outputTokens, report.reasoningTokens, report.totalTokens, report.cost],
    [2, 150, 45, 25, 5, 175, 0.005]);
  assert.deepEqual(report.breakdown.map(({ model, calls, cost }) => [model, calls, cost]),
    [["unknown", 1, 0.003], ["fixture", 1, 0.002]]);
  assert.equal(report.recordedSince, at("2026-01-10"));

  const april = await ledger.report(range("2026-04-01", "2026-04-30"));
  assert.deepEqual(april.coverage, completeCoverage);
  assert.equal(april.calls, 0);
  assert.equal(april.recordedSince, report.recordedSince);
});

test("record serializes measured usage and retains valid duration", async t => {
  const dir = await temporaryDirectory(t);
  let clock = at("2026-05-02");
  const ledger = createLedger({ dir, now: () => clock });
  ledger.record({ usage: { input_tokens: "100", output_tokens: -1, cost: Infinity }, ms: 42 });
  await during("conversation", () => ledger.record({ model: "fixture", usage: {
    prompt_tokens: "100", input_tokens: 10, input_tokens_details: { cached_tokens: 2 },
    completion_tokens: -1, output_tokens: 3, completion_tokens_details: { reasoning_tokens: 1 }, cost: 0.001,
  }, ms: 12.5 }));
  clock = at("2026-05-03");
  ledger.record({ kind: "decisions", usage: { cost: 0 }, ms: "10" });
  await ledger.settled();

  const lines = (await readFile(join(dir, "2026-05.jsonl"), "utf8")).trimEnd().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(lines, [
    { at: at("2026-05-02"), kind: "conversation", model: "fixture", in: 10, cached: 2, out: 3, reasoning: 1, cost: 0.001, ms: 13 },
    { at: at("2026-05-03"), kind: "decisions", in: 0, cached: 0, out: 0, reasoning: 0, cost: 0 },
  ]);
  const report = await ledger.report(range("2026-05-01", "2026-05-31"));
  assert.deepEqual(report.coverage, completeCoverage);
  assert.equal(report.calls, 2);
  assert.deepEqual(report.breakdown.map(part => part.kind), ["conversation", "decisions"]);
});

test("a failed write settles, stays in interval coverage after recovery, and excludes other dates", async t => {
  const dir = await temporaryDirectory(t);
  const data = join(dir, "usage");
  let clock = at("2026-06-02");
  const logs = [];
  const ledger = createLedger({ dir: data, now: () => clock, log: message => logs.push(message) });
  const june = range("2026-06-01", "2026-06-30");
  const fresh = await ledger.report(june);
  assert.deepEqual(fresh.coverage, completeCoverage);
  assert.equal(fresh.recordedSince, null);

  await writeFile(data, "");
  ledger.record({ usage: { input_tokens: 12 } });
  await ledger.settled();
  assert.deepEqual((await ledger.report(june)).coverage,
    { ...completeCoverage, complete: false, directoryUnavailable: true, unrecordedWrites: 1 });
  assert.deepEqual(logs, ["Model usage could not be written to the ledger."]);

  await rm(data);
  clock = at("2026-06-03");
  ledger.record({ usage: { input_tokens: 21 } });
  const recovered = await ledger.report(june);
  assert.equal(recovered.calls, 1);
  assert.equal(recovered.inputTokens, 21);
  assert.deepEqual(recovered.coverage, { ...completeCoverage, complete: false, unrecordedWrites: 1 });
  assert.deepEqual((await ledger.report(range("2026-06-03", "2026-06-30"))).coverage, completeCoverage);

  await rm(data, { recursive: true });
  const missingHistory = await ledger.report(june);
  assert.equal(missingHistory.recordedSince, at("2026-06-03"));
  assert.deepEqual(missingHistory.coverage, { ...completeCoverage, complete: false, directoryUnavailable: true, unrecordedWrites: 1 });
});

test("evicted write failures count only when their entire span is selected", async t => {
  const dir = await temporaryDirectory(t);
  const data = join(dir, "usage");
  await writeFile(data, "");
  let clock = at("2026-06-01");
  const ledger = createLedger({ dir: data, now: () => clock, log: () => { throw new Error("diagnostic failed"); } });
  const usage = { input_tokens: 5 };
  ledger.record({ usage });
  clock = at("2026-06-03");
  ledger.record({ usage });
  clock = at("2026-07-01");
  for (let index = 0; index < 1024; index++) ledger.record({ usage });
  await ledger.settled();
  await rm(data);
  clock = at("2026-07-02");
  ledger.record({ usage });
  await ledger.settled();

  const coverage = async (from, to) => (await ledger.report(range(from, to))).coverage;
  const uncertain = { ...completeCoverage, complete: false, unrecordedWritesUncertain: true };
  const knownFailures = count => ({ ...completeCoverage, complete: false, unrecordedWrites: count });
  assert.deepEqual(await coverage("2026-06-02", "2026-06-02"), uncertain);
  assert.deepEqual(await coverage("2026-06-01", "2026-06-01"), uncertain);
  assert.deepEqual(await coverage("2026-06-03", "2026-07-01"), { ...uncertain, unrecordedWrites: 1024 });
  assert.deepEqual(await coverage("2026-06-01", "2026-06-03"), knownFailures(2));
  assert.deepEqual(await coverage("2026-06-01", "2026-07-02"), knownFailures(1026));
  assert.deepEqual(await coverage("2026-07-01", "2026-07-01"), knownFailures(1024));
  assert.deepEqual(await coverage("2026-07-02", "2026-07-02"), completeCoverage);
});

test("a generated image is recorded with no usage and counted per model beside the model calls, which it leaves unchanged", async t => {
  const dir = await temporaryDirectory(t);
  let clock = at("2026-08-02");
  const ledger = createLedger({ dir, now: () => clock });
  const usage = { prompt_tokens: 100, completion_tokens: 20, cost: 0.004 };
  ledger.record({ model: "fixture", usage, ms: 900 });
  const before = await ledger.report({ ...range("2026-08-01", "2026-08-31"), groupBy: "model" });
  assert.deepEqual(before.images, {});

  ledger.record({ kind: "images", model: "fal-ai/nano-banana-pro" });
  clock = at("2026-08-03");
  ledger.record({ kind: "images", model: "fal-ai/nano-banana-pro" });
  ledger.record({ kind: "images", model: "fal-ai/nano-banana-2" });
  ledger.record({ kind: "images" });
  ledger.record({ kind: "conversation", model: "fixture" });
  ledger.record({ model: "fixture" });
  await ledger.settled();

  const lines = (await readFile(join(dir, "2026-08.jsonl"), "utf8")).trimEnd().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(lines.slice(1), [
    { at: at("2026-08-02"), kind: "images", model: "fal-ai/nano-banana-pro", images: 1 },
    { at: at("2026-08-03"), kind: "images", model: "fal-ai/nano-banana-pro", images: 1 },
    { at: at("2026-08-03"), kind: "images", model: "fal-ai/nano-banana-2", images: 1 },
    { at: at("2026-08-03"), kind: "images", images: 1 },
  ], "an entry with no usage is written only when it is an image");

  const after = await ledger.report({ ...range("2026-08-01", "2026-08-31"), groupBy: "model" });
  assert.deepEqual(after.images, { "fal-ai/nano-banana-pro": 2, "fal-ai/nano-banana-2": 1, unknown: 1 });
  assert.deepEqual(after.coverage, completeCoverage, "an image row is a whole row, not a malformed one");
  const { images, ...calls } = after;
  const { images: none, ...callsBefore } = before;
  assert.deepEqual(calls, callsBefore, "calls, tokens, cost, the daily average and the breakdown are what they were");
  assert.deepEqual([after.calls, after.totalTokens, after.cost, after.breakdown.length], [1, 120, 0.004, 1]);
  assert.deepEqual((await ledger.report({ ...range("2026-08-01", "2026-08-31"), groupBy: "kind" })).breakdown.map(part => part.kind), ["other"]);
  assert.deepEqual((await ledger.report(range("2026-08-03", "2026-08-31"))).images, { "fal-ai/nano-banana-pro": 1, "fal-ai/nano-banana-2": 1, unknown: 1 });

  await writeFile(join(dir, "2026-08.jsonl"), [JSON.stringify({ at: at("2026-08-04"), kind: "images", model: "fixture", images: 0 }), JSON.stringify({ at: at("2026-08-04"), kind: "images", model: "fixture", images: "2" }), ""].join("\n"), { flag: "a" });
  assert.equal((await ledger.report(range("2026-08-01", "2026-08-31"))).coverage.malformedRows, 2);
});
