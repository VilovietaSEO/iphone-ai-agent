import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createGoalWorkFile } from "../goals/goal-work-file.mjs";
import { normalizeResearchPlan } from "./research-plan.mjs";
import { runResearchWave } from "./run-research-wave.mjs";

const id = "54102748-590c-4c37-88e8-dba3a6ff31ad";
const request = {
  brief: "Find the current public usage limit for each service.",
  fields: [{ key: "limit", description: "Public usage limit" }],
};
const hit = label => ({ status: "success", fields: {
  limit: { value: "10 per day", url: `https://example.com/${label}`, excerpt: "You can make 10 requests per day." },
} });

async function fixture(t, items) {
  const dir = await mkdtemp(join(tmpdir(), "wide-research-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const plan = normalizeResearchPlan({ ...request, items });
  const run = async (runItem, signal = new AbortController().signal, revision = 0) => {
    const work = createGoalWorkFile({ dataDir: dir, limits: { goalFileBytes: 200_000 } });
    return runResearchWave({ plan, file: await work.read(id, revision),
      append: text => work.append(id, text, revision, signal), runItem, signal });
  };
  return { run, plan };
}

test("normalizes duplicates, runs three independent items, and resumes only pending or retryable inputs", async t => {
  const { run, plan } = await fixture(t, ["Alpha", "Bravo", "  alpha  ", "Charlie", "Delta"]);
  assert.deepEqual(plan.items.map(({ label }) => label), ["Alpha", "Bravo", "Charlie", "Delta"]);
  assert.throws(() => normalizeResearchPlan({ ...request, items: ["Alpha", " ALPHA "] }));
  const started = [];
  const admitted = Promise.withResolvers();
  const release = Promise.withResolvers();
  const first = run(async ({ item }) => {
    started.push(item.label);
    if (started.length === 3) admitted.resolve();
    await release.promise;
    if (item.label === "Bravo") return { status: "failure", reason: "transient" };
    if (item.label === "Charlie") return { status: "success", fields: {} };
    return hit(item.label);
  });
  await admitted.promise;
  assert.deepEqual(started, ["Alpha", "Bravo", "Charlie"]);
  release.resolve();
  assert.deepEqual(await first, { done: false, coverage: "Verified 1 of 4 items." });
  const restarted = [];
  const settled = await run(async ({ item }) => {
    restarted.push(item.label);
    return hit(item.label);
  });
  assert.deepEqual(restarted, ["Bravo", "Delta"]);
  assert.equal(settled.done, true);
  assert.equal(settled.coverage, "Verified 3 of 4 items.");
  assert.match(settled.markdown, /Charlie\n\nCould not verify: a required field could not be verified/u);
  assert.match(settled.markdown, /https:\/\/example\.com\/Alpha/u);
  assert.deepEqual(await run(() => assert.fail("Settled work was restarted.")), settled);
});

test("provider throttling aborts sibling workers and never launches remaining inputs", async t => {
  const { run } = await fixture(t, ["Alpha", "Bravo", "Charlie", "Delta"]);
  const calls = [];
  const started = Promise.withResolvers();
  const result = await run(async ({ item, signal }) => {
    calls.push(item.label);
    if (calls.length === 3) started.resolve();
    if (item.label === "Alpha") {
      await started.promise;
      return { status: "failure", reason: "rate_limited" };
    }
    return new Promise(resolve => signal.addEventListener("abort", () => resolve(hit(item.label)), { once: true }));
  });
  assert.deepEqual(calls, ["Alpha", "Bravo", "Charlie"]);
  assert.equal(result.coverage, "Verified 0 of 4 items.");
  assert.match(result.markdown, /Delta\n\nCould not verify: the provider paused access before this item could finish/u);
  assert.deepEqual(await run(() => assert.fail("The rate-limited provider was called again.")), result);
});

test("stop discards late worker results while a restarted attempt never exceeds its claim budget", async t => {
  const { run } = await fixture(t, ["Alpha", "Bravo"]);
  const controller = new AbortController();
  const launched = Promise.withResolvers();
  const late = Promise.withResolvers();
  let calls = 0;
  const stopped = run(async ({ item }) => {
    if (++calls === 2) launched.resolve();
    await late.promise;
    return hit(item.label);
  }, controller.signal);
  await launched.promise;
  controller.abort();
  await assert.rejects(stopped, { name: "AbortError" });
  late.resolve();
  const retried = await run(() => {
    calls++;
    return { status: "failure", reason: "transient" };
  });
  assert.equal(calls, 4);
  assert.equal(retried.done, true);
  assert.equal(retried.coverage, "Verified 0 of 2 items.");
  assert.deepEqual(await run(() => assert.fail("Exceeded the retry budget.")), retried);
});

test("a new work revision has no prior result or claim to adopt", async t => {
  const { run } = await fixture(t, ["Alpha", "Bravo"]);
  await run(({ item }) => hit(item.label));
  let called = 0;
  const next = await run(({ item }) => { called++; return hit(item.label); }, undefined, 1);
  assert.equal(called, 2);
  assert.equal(next.coverage, "Verified 2 of 2 items.");
});

test("the goal runner adopts one final attachment and leaves ordinary model tools outside the worker", async t => {
  const { createGoalStepRunner } = await import("../goals/run-goal-step.mjs");
  const { goalSchema } = await import("../goals/goal.mjs");
  const dir = await mkdtemp(join(tmpdir(), "wide-research-goal-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const work = createGoalWorkFile({ dataDir: dir, limits: { goalFileBytes: 200_000, goalDocumentCharacters: 200_000 } });
  const goal = {
    id, title: "Compare four services", asked: "Do wide research on Alpha, Bravo, Charlie and Delta.",
    objective: request.brief, status: "active", notes: "Waiting for the first research results.",
    steps: 0, failures: 0, createdAt: 1, updatedAt: 1, research: normalizeResearchPlan({
      ...request, items: ["Alpha", "Bravo", "Charlie", "Delta"],
    }),
  };
  const state = { autonomy: { goals: [goalSchema.parse(goal)] } };
  const steps = new Map();
  const ran = [];
  const buildRunner = () => createGoalStepRunner({
    store: { load: () => ({ state: structuredClone(state) }) }, work, steps,
    assistant: { run: () => assert.fail("Ran a general assistant tool session.") },
    settle: async (journal, finish) => { assert.deepEqual(journal, []); finish(state); },
    now: () => 180000, zone: "UTC", log: () => {},
    runResearchItem: ({ item, goalId, revision }) => {
      assert.equal(goalId, id);
      assert.equal(revision, 0);
      ran.push(item.label);
      return hit(item.label);
    },
  });
  await buildRunner().runStep(id);
  assert.equal(state.autonomy.goals[0].notes, "Verified 3 of 4 items.");
  assert.equal(state.autonomy.goals[0].status, "active");
  await buildRunner().runStep(id);
  const done = goalSchema.parse(state.autonomy.goals[0]);
  assert.equal(done.status, "ready");
  assert.equal(done.executionOutcome, "completed");
  assert.equal(done.deliveryOutcome, "pending");
  const attachment = await work.attachment(id, done.attach);
  assert.match(attachment.markdown, /^# Research results\n\nVerified 4 of 4 items\./u);
  assert.doesNotMatch(attachment.markdown, /RESEARCH /u);
  await buildRunner().runStep(id);
  assert.deepEqual(ran, ["Alpha", "Bravo", "Charlie", "Delta"]);
});

test("the goal runner waits before retrying an unavailable checkpoint and starts no workers", async () => {
  const { createGoalStepRunner } = await import("../goals/run-goal-step.mjs");
  const goal = {
    id, title: "Compare services", status: "active", steps: 0, revision: 1, failures: 0, updatedAt: 100,
    research: normalizeResearchPlan({ ...request, items: ["Alpha", "Bravo"] }),
  };
  const state = { autonomy: { goals: [goal] } };
  const work = { read: async () => "", append: async () => ({ error: "Disk unavailable." }) };
  const runner = createGoalStepRunner({
    store: { load: () => ({ state }) }, work, steps: new Map(), now: () => 100, zone: "UTC",
    runResearchItem: () => assert.fail("A worker ran before the attempt was saved."),
    settle: () => assert.fail("A failed checkpoint cannot settle the goal."),
  });
  await assert.rejects(runner.runStep(id), /checkpoint could not be saved/u);
  assert.equal(runner.nextAt(goal), 600_100);
  assert.equal(goal.status, "active");
});

test("an entirely blocked batch queues a plain Messages result with the actual blockers", async t => {
  const { createGoalStepRunner } = await import("../goals/run-goal-step.mjs");
  const dataDir = await mkdtemp(join(tmpdir(), "wide-research-blocked-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const work = createGoalWorkFile({ dataDir, limits: { goalFileBytes: 200_000 } });
  const goal = {
    id, title: "Compare services", asked: "Do wide research on Alpha and Bravo.", status: "active",
    steps: 0, revision: 0, failures: 0, updatedAt: 100,
    research: normalizeResearchPlan({ ...request, items: ["Alpha", "Bravo"] }),
  };
  const state = { autonomy: { goals: [goal] } };
  const runner = createGoalStepRunner({
    store: { load: () => ({ state: structuredClone(state) }) }, work, steps: new Map(),
    now: () => 100, zone: "UTC", settle: async (_journal, finish) => finish(state),
    runResearchItem: ({ item }) => ({ status: "failure", reason: item.label === "Alpha" ? "unverified" : "access_denied" }),
  });
  await runner.runStep(id);
  assert.equal(goal.deliveryOutcome, "pending");
  assert.equal(goal.executionOutcome, "failed");
  assert.equal(goal.attach, undefined);
  assert.match(goal.text, /verified 0 of 2 items/u);
  assert.match(goal.text, /A required field could not be verified/u);
  assert.match(goal.text, /Source access was denied/u);
  assert.match(await work.read(id), /## Alpha[\s\S]+## Bravo/u);
});
