import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createUnifiedRecallTool } from "../assistant/create-unified-recall-tool.mjs";
import { buildTail } from "../packets/extra-context.mjs";
import { createGoalWorkFile } from "../autonomy/goals/goal-work-file.mjs";
import { createGoalStepRunner } from "../autonomy/goals/run-goal-step.mjs";
import { stateSchema } from "../autonomy/schedules.mjs";
import { addOffers, offerSource } from "../autonomy/offers/proactive-offers.mjs";
import { release, takeRollup } from "../autonomy/unprompted-text-gate.mjs";
import { createReviewedWorkCleanup, identifyRundownLine } from "./reviewed-work-cleanup.mjs";

const at = Date.parse("2026-12-01T18:00:00Z");
const zone = "America/Denver";
const id = n => `cccccccc-2222-4444-8888-${n.toString().padStart(12, "0")}`;
const goalId = id(1);
const watchId = id(2);
const interestId = id(3);
const otherGoal = id(4);
const otherWatch = id(5);
const oldReceipt = id(6);
const heldInterest = id(7);
const heldWatch = id(8);
const unrelatedNotice = id(9);
const limits = { goalFileBytes: 400_000, goalSteps: 24, inferredGoalSteps: 4 };

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "et-forget-work-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const key = randomBytes(32);
  const stamp = value => createHmac("sha256", key).update(JSON.stringify(value)).digest("hex");
  const work = createGoalWorkFile({ dataDir: dir, limits });
  const steps = new Map();
  const goal = (id, title, origin) => ({
    id, title, origin, asked: title, objective: "Review the assigned source.", notes: "Initial notes.",
    status: "active", steps: 0, failures: 0, createdAt: at, updatedAt: at,
  });
  const watch = (id, title) => ({ title, id, enabled: true, category: "watch", frequency: "daily",
    firstAt: new Date(at).toISOString(), nextAt: at, instruction: "Check for changes.", origin: "self" });
  const notice = (id, message, extra = {}) => ({ id, message, key: id.replaceAll("-", "").padStart(64, "0"),
    kind: "watch", urgent: false, createdAt: at, ...extra });
  let state = stateSchema.parse({
    version: 1, owner: "+15551234567", zone, cursor: 1, history: [],
    tasks: [watch(watchId, "Fictional private watch"), watch(otherWatch, "Fictional private watch")],
    todos: [{ id: id(10), title: "Fictional private watch", updatedAt: at }],
    autonomy: {
      goals: [goal(goalId, "Fictional private interest", "inferred"), goal(otherGoal, "Fictional private interest", undefined)],
      interests: [{ id: interestId, title: "Fictional private interest", quote: "Private fixture.", status: "inferred", at, goalId }],
      gate: {
        outbox: [notice(heldInterest, "Reviewed interest alert.", { interestGoalId: goalId }),
          notice(heldWatch, "Reviewed watch alert.", { scheduleRun: { id: watchId, at } }), notice(unrelatedNotice, "Unrelated alert.")],
        log: [{ deliveryKey: oldReceipt, at, kind: "watch", summary: "Previously sent watch details.",
          deliveryOutcome: "accepted", deliveryAt: at, scheduleRun: { id: watchId, at } }],
      },
    },
  });
  const cleanup = createReviewedWorkCleanup({ work, steps });
  const commitWorkerCleanup = async mutate => {
    const next = structuredClone(state);
    mutate(next);
    state = stateSchema.parse(next);
  };
  const claim = async targets => commitWorkerCleanup(next => {
    next.forgetPlan = { code: "123456789a", chatId: 1, requestedByRow: 2, createdAt: at, expiresAt: at + 1000,
      previewAccepted: true, status: "claimed", scope: { targets, limits: [], complete: true },
      receipt: { confirmedByRow: 3, at, verified: [] } };
  });
  return { dir, work, steps, cleanup, stamp, get state() { return state; }, commitWorkerCleanup, claim };
}

test("forgetting a goal strips its reference from saved daytime review receipts", async t => {
  const f = await fixture(t);
  await f.commitWorkerCleanup(state => {
    state.autonomy.discretionaryReviews = [
      { slot: at - 1000, outcome: "quiet", reason: "already_handled", completedGoal: { id: goalId, updatedAt: at } },
      { slot: at, outcome: "quiet", reason: "already_handled", completedGoal: { id: otherGoal, updatedAt: at } },
    ];
  });
  const targets = await f.cleanup.review({ state: f.state, selection: { goal: [goalId] }, stamp: f.stamp });
  await f.claim(targets);
  await f.cleanup.apply({ state: f.state, targets, stamp: f.stamp, commitWorkerCleanup: f.commitWorkerCleanup });
  const [forgotten, unrelated] = f.state.autonomy.discretionaryReviews;
  assert.equal(forgotten.completedGoal, undefined);
  assert.deepEqual(unrelated.completedGoal, { id: otherGoal, updatedAt: at });
  assert.equal((await f.cleanup.verify({ state: f.state, targets, stamp: f.stamp })).complete, true);
  await f.commitWorkerCleanup(state => {
    state.autonomy.discretionaryReviews[0].completedGoal = { id: goalId, updatedAt: at };
  });
  assert.equal((await f.cleanup.verify({ state: f.state, targets, stamp: f.stamp })).complete, false);
});

test("reviewed work stops linked producers and clears held copies, preserving unrelated same-name work and the delivery receipt", async t => {
  const f = await fixture(t);
  await f.work.append(goalId, "Reviewed original goal work.");
  await f.work.append(goalId, "Reviewed revised goal work.", 2);
  await f.work.append(otherGoal, "Unrelated same-name goal work.");
  const targets = await f.cleanup.review({
    state: f.state, selection: { interest: [interestId], schedule: [watchId], files: [goalId] }, stamp: f.stamp,
  });
  assert.deepEqual(targets.reduce((counts, item) => ({ ...counts, [item.category]: (counts[item.category] ?? 0) + 1 }), {}), {
    work: 3, derived: 3, created: 2,
  });
  assert.doesNotMatch(JSON.stringify(targets), /Fictional|Reviewed|watch details/);
  await f.claim(targets);
  const admitted = release(structuredClone(f.state), { now: at, zone });
  assert.deepEqual(admitted.map(item => item.id), [unrelatedNotice], "an interrupted claim suppresses only linked held notices");
  await f.cleanup.apply({ state: f.state, targets, stamp: f.stamp, commitWorkerCleanup: f.commitWorkerCleanup });
  const { state } = f;
  assert.deepEqual(state.autonomy.goals.map(goal => goal.id), [otherGoal]);
  assert.deepEqual(state.tasks.map(task => task.id), [otherWatch]);
  assert.deepEqual(state.todos.map(todo => todo.id), [id(10)]);
  assert.deepEqual(state.autonomy.interests, []);
  assert.deepEqual(state.autonomy.gate.outbox.map(row => row.id), [unrelatedNotice]);
  assert.deepEqual(state.autonomy.gate.log[0], { deliveryKey: oldReceipt, at, kind: "watch",
    summary: "Relevant details removed after Forget approval.", deliveryOutcome: "accepted", deliveryAt: at });
  assert.match(await f.work.read(otherGoal), /Unrelated/);
  assert.deepEqual(await f.work.reviewFiles(goalId, f.stamp), []);
  assert.deepEqual(await f.cleanup.verify({ state, targets, stamp: f.stamp }), { complete: true, targets });
});

test("a changed queued notice invalidates the reviewed work before any records or files are removed", async t => {
  const f = await fixture(t);
  await f.work.append(goalId, "Reviewed original goal work.");
  const targets = await f.cleanup.review({ state: f.state, selection: { goal: [goalId], files: [goalId] }, stamp: f.stamp });
  await f.claim(targets);
  await f.commitWorkerCleanup(state => { state.autonomy.gate.outbox[0].message = "New follow-up outside the reviewed scope."; });
  await assert.rejects(f.cleanup.apply({ state: f.state, targets, stamp: f.stamp, commitWorkerCleanup: f.commitWorkerCleanup }), /scope changed/);
  assert.equal(f.state.autonomy.goals[0].id, goalId);
  assert.match(await readFile(join(f.dir, "goals", goalId + ".md"), "utf8"), /Reviewed original/);
});

test("a held goal step loses its file writer and cannot settle its old journals after reviewed cleanup", async t => {
  const f = await fixture(t);
  const entered = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const runner = createGoalStepRunner({
    store: { load: async () => ({ state: structuredClone(f.state) }) }, steps: f.steps, work: f.work,
    mcp: {}, now: () => at, zone, limits, log: () => {},
    settle: async (journal, finish) => f.commitWorkerCleanup(state => {
      for (const write of journal(state)) write(state);
      finish(state);
    }),
    assistant: { async run(_state, task) {
      task.journal.push(state => { state.autonomy.gate.rollup = ["Stale old output"]; });
      task.effectJournal.push(state => { state.autonomy.gate.rollup = ["Stale old receipt text"]; });
      entered.resolve(task.signal);
      await resume.promise;
      assert.match((await f.work.append(goalId, "Attempted late copy.", 0, task.signal)).error, /no longer writing/);
      return { status: "done", notes: "Old notes.", text: "Stale result.", evidenceId: "old" };
    } },
  });
  const step = runner.runStep(goalId);
  const signal = await entered.promise;
  await f.work.append(goalId, "Reviewed goal work.");
  const targets = await f.cleanup.review({ state: f.state, selection: { goal: [goalId], files: [goalId] }, stamp: f.stamp });
  await f.claim(targets);
  await f.cleanup.apply({ state: f.state, targets, stamp: f.stamp, commitWorkerCleanup: f.commitWorkerCleanup });
  assert.equal(signal.aborted, true);
  resume.resolve();
  await step;
  assert.deepEqual(await f.work.reviewFiles(goalId, f.stamp), []);
  assert.equal(f.state.autonomy.goals.some(goal => goal.id === goalId), false);
  assert.equal(f.state.autonomy.gate.rollup, undefined);
  assert.equal(f.state.autonomy.gate.outbox.some(row => row.interestGoalId === goalId), false);
});

test("the state write rechecks linked copies that arrived after the file fence", async t => {
  const f = await fixture(t);
  await f.work.append(goalId, "Reviewed goal work.");
  const targets = await f.cleanup.review({ state: f.state, selection: { schedule: [watchId] }, stamp: f.stamp });
  await f.claim(targets);
  const commitWorkerCleanup = async mutate => {
    await f.commitWorkerCleanup(state => {
      state.autonomy.gate.outbox.push({ ...state.autonomy.gate.outbox[1], id: id(21), message: "A new queued version." });
    });
    return f.commitWorkerCleanup(mutate);
  };
  await assert.rejects(f.cleanup.apply({ state: f.state, targets, stamp: f.stamp, commitWorkerCleanup }), /scope changed/);
  assert.ok(f.state.tasks.some(task => task.id === watchId));
  assert.equal(await f.work.read(goalId), "Reviewed goal work.\n\n");
});

test("an offer cleanup verifies both approved receipts and newly linked copies", async t => {
  const f = await fixture(t);
  const source = offerSource("gmail_get_thread", { threadId: "private-fixture" }, {
    messages: [{ text: "The fixture still needs a reply." }],
  });
  let offerId;
  await f.commitWorkerCleanup(state => {
    const [offer] = addOffers(state, [{
      title: "Review the fixture reply", workKey: "fixture:reply", action: "draft_reply",
      whyNow: "The fixture still needs a reply.", deliverable: "draft the reply", sources: [source],
    }], at);
    offerId = offer.id;
    state.autonomy.gate.log.push({
      deliveryKey: id(29), at, kind: "look", summary: "Reviewed offer receipt.",
      deliveryOutcome: "accepted", deliveryAt: at, offerIds: [offerId],
    });
  });
  const targets = await f.cleanup.review({ state: f.state, selection: { offer: [offerId] }, stamp: f.stamp });
  await f.claim(targets);
  await f.cleanup.apply({ state: f.state, targets, stamp: f.stamp, commitWorkerCleanup: f.commitWorkerCleanup });
  assert.deepEqual(await f.cleanup.verify({ state: f.state, targets, stamp: f.stamp }), {
    complete: true, targets,
  });
  const incompleteReceipt = structuredClone(f.state);
  incompleteReceipt.autonomy.gate.log.find(item => item.deliveryKey === id(29)).offerIds = [id(30)];
  assert.deepEqual(await f.cleanup.verify({ state: incompleteReceipt, targets, stamp: f.stamp }), {
    complete: false, targets: targets.filter(item => item.category === "work"),
  });
  const restoredNotice = structuredClone(f.state);
  restoredNotice.autonomy.gate.outbox.push({
    ...restoredNotice.autonomy.gate.outbox[0], id: id(31), offerIds: [offerId],
  });
  assert.deepEqual(await f.cleanup.verify({ state: restoredNotice, targets, stamp: f.stamp }), {
    complete: false, targets: targets.filter(item => item.category === "work"),
  });
});

test("reviewed rundown cleanup holds dispatch and removes only the selected line", async t => {
  const f = await fixture(t);
  const selected = "Reviewed personal reminder.";
  const unrelated = "Unrelated reminder.";
  await f.commitWorkerCleanup(state => { state.autonomy.gate.rollup = [selected, unrelated]; });
  const targets = await f.cleanup.review({
    state: f.state, selection: { rundown: [identifyRundownLine(selected, f.stamp)] }, stamp: f.stamp,
  });
  assert.deepEqual(targets.map(item => [item.category, item.action]), [["derived", "remove"]]);
  assert.doesNotMatch(JSON.stringify(targets), /Reviewed personal reminder/u);
  await f.claim(targets);
  assert.deepEqual(takeRollup(structuredClone(f.state), { now: at, zone }), []);
  await f.cleanup.apply({ state: f.state, targets, stamp: f.stamp, commitWorkerCleanup: f.commitWorkerCleanup });
  assert.deepEqual(f.state.autonomy.gate.rollup, [unrelated]);
  assert.deepEqual(await f.cleanup.verify({ state: f.state, targets, stamp: f.stamp }), {
    complete: true, targets,
  });
  const restored = structuredClone(f.state);
  restored.autonomy.gate.rollup.push(selected);
  assert.deepEqual(await f.cleanup.verify({ state: restored, targets, stamp: f.stamp }), {
    complete: false, targets: [],
  });
  const finished = structuredClone(f.state);
  finished.forgetPlan.status = "completed";
  assert.deepEqual(takeRollup(finished, { now: at, zone }), [unrelated]);
});

test("active cleanup keeps approved work out of prompt and recall without hiding unselected same-name work", async t => {
  const f = await fixture(t);
  const targets = await f.cleanup.review({ state: f.state, selection: { goal: [goalId], schedule: [watchId] }, stamp: f.stamp });
  await f.claim(targets);
  await f.commitWorkerCleanup(state => { state.forgetPlan.status = "incomplete"; });
  const prompt = buildTail({ state: f.state, now: at, zone });
  for (const removed of [goalId, watchId, "Private fixture", "Reviewed watch alert", "Previously sent watch details"]) {
    assert.ok(!prompt.includes(removed), "the claimed record and derivative must stay out of prompt context");
  }
  assert.ok(prompt.includes(otherGoal) && prompt.includes("Unrelated alert"));
  const recall = createUnifiedRecallTool({ state: f.state, now: () => at });
  const result = await recall.run({ query: "Fictional private interest", sources: ["tasks"] });
  const goals = result.sources[0].results.filter(row => row.ref.type === "goal");
  assert.deepEqual(goals.map(row => row.ref.id), [otherGoal]);
  assert.ok(f.state.autonomy.goals.some(goal => goal.id === goalId), "the read does not delete the original");
});
