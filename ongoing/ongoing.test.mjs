import assert from "node:assert/strict";
import test from "node:test";
import { writeCheckpoint } from "../history/checkpoint-authoring.mjs";
import { summaryContradicts } from "./check-summary-consistency.mjs";
import { goalProgress, ongoingForSummary, ongoingWork, renderOngoingWork } from "./describe-ongoing-work.mjs";
import { ongoingWorkSchema } from "./ongoing-work.mjs";

const now = Date.parse("2026-12-02T20:00:00Z");
const hour = 3_600_000;
const goal = fields => ({ id: "11111111-1111-4111-8111-111111111111", title: "Discovery guide", asked: "Research it.", objective: "A guide.", status: "active",
  notes: "Going.", steps: 31, failures: 0, createdAt: now - 20 * hour, updatedAt: now - hour, budget: 48, budgetFrom: 0, ...fields });
const state = fields => ({ version: 1, owner: "+15551234567", zone: "America/Denver", cursor: 1, history: [], tasks: [], todos: [], autonomy: { goals: [goal({})], ...fields } });

test("every kind of tracked work becomes one record with a fixed status, a start, an attempt and what is next", () => {
  const full = state({
    goals: [goal({}), goal({ id: "22222222-2222-4222-8222-222222222222", title: "Watch the queue", kind: "loop", everyMinutes: 30, steps: 2, budget: 24, resumeAt: now + hour }),
      goal({ id: "33333333-3333-4333-8333-333333333333", title: "Audit", steps: 5, waitFor: { what: "The audit has finished.", tool: "job_status", arguments: {}, everyMinutes: 10, tries: 3 } }),
      goal({ id: "44444444-4444-4444-8444-444444444444", title: "Sort senders", status: "blocked" }),
      goal({ id: "55555555-5555-4555-8555-555555555555", title: "Old", status: "done" })],
    replies: [{ id: "r1", who: "Sam", about: "the renewal quote", since: now - 5 * hour, nextAt: now + hour, level: "today" },
      { id: "p1", kind: "promise", who: "Sam", about: "send the quote", since: now - 5 * hour, due: now + 20 * hour, level: "today", nextAt: now + hour }],
  });
  full.tasks = [{ id: "s1", title: "Morning rundown", category: "briefing", enabled: true, nextAt: now + 12 * hour }, { id: "s2", title: "Off", category: "reminder", enabled: false, nextAt: now }];
  full.todos = [{ id: "t1", title: "Renew the domain", updatedAt: now }];
  const records = ongoingWork(full, now);
  assert.deepEqual(records.map(item => [item.kind, item.status]), [["goal", "running"], ["loop", "resting"], ["goal", "checking"], ["goal", "waiting_on_owner"],
    ["schedule", "scheduled"], ["reply", "open"], ["promise", "open"], ["todo", "open"]]);
  assert.deepEqual(records[0].step, { n: 31, of: 48 });
  assert.deepEqual(records[1].step, { n: 2, of: 24 });
  assert.equal(records[1].nextAt, now + hour);
  assert.ok(records.every(item => ongoingWorkSchema.safeParse(item).success));
});

test("a failing goal says what failed last, and the lines carry the start, the step and the id", () => {
  const failing = state({ goals: [goal({ failures: 3, trail: [{ at: now - hour, step: 31, reason: "timed_out", detail: "The host did not answer" }] })] });
  const [line] = renderOngoingWork(ongoingWork(failing, now), { zone: "America/Denver", format: (at, zone) => `T${at % 1000}${zone ? "" : "?"}` });
  assert.match(line, /^Discovery guide · goal, running · started T\d+ · step 31 of 48 · failed: the step ran out of time \(The host did not answer\) · Retry the interrupted step\. · id 11111111-/);
  assert.match(ongoingForSummary(failing, now, "America/Denver"), /^Discovery guide · goal, running · started Tue, Dec 1, 5:00 PM · step 31 of 48/);
});

test("the consistency check asks the decision model with the list and the summary, and only a clear contradiction counts", async () => {
  const asked = [];
  const judge = answer => async (kind, context) => { asked.push([kind, context]); return answer; };
  assert.equal(await summaryContradicts({ judge: judge("contradicts"), ongoing: "Guide · goal, running", markdown: "- The guide is finished. [t4]" }), true);
  assert.match(asked[0][1], /^The work the system tracks, which is right:\nGuide · goal, running\n\nThe new summary of older conversation:\n- The guide is finished\. \[t4\]$/);
  assert.equal(await summaryContradicts({ judge: judge("consistent"), ongoing: "x", markdown: "y" }), false);
  assert.equal(await summaryContradicts({ judge: judge(null), ongoing: "x", markdown: "y" }), false, "no answer is no contradiction");
  assert.equal(await summaryContradicts({ judge: judge("contradicts"), ongoing: "", markdown: "y" }), false, "nothing tracked, nothing to contradict");
  assert.equal(await summaryContradicts({ judge: undefined, ongoing: "x", markdown: "y" }), false);
});

const plan = { turns: [{ seq: 1, at: now, user: "Start the guide.", assistant: "On it." }, { seq: 2, at: now, user: "Thanks.", assistant: "Sure." }], prior: "" };
const summary = line => `## Decisions\n${line}\n## Corrections and constraints\n- None. [t2]\n## Open work\n- None. [t2]\n## Commitments\n- None. [t2]\n`;
const save = markdown => ({ tool_calls: [{ id: "c", type: "function", function: { name: "save_checkpoint", arguments: JSON.stringify({ markdown }) } }] });

test("a summary that contradicts the tracked work is sent back once with the reason, and kept when the second is consistent", async () => {
  const replies = [save(summary("- The guide is finished. [t1]")), save(summary("- He asked for a guide. [t1]"))];
  const prompts = [];
  const verdicts = ["contradicts", "consistent"];
  const written = await writeCheckpoint({ plan, ongoing: "Guide · goal, running", judge: async () => verdicts.shift(),
    complete: async messages => { prompts.push(messages); return replies.shift(); } });
  assert.match(written, /He asked for a guide/);
  assert.equal(prompts.length, 2);
  assert.match(prompts[1].at(-1).content, /Your last attempt was rejected: It disagrees with the list of work the system tracks, which is right\. Leave out what it says about that work\./);
  assert.match(prompts[0][0].content, /The system tracks goals and loops, schedules and reminders, replies he owes, promises and his to-do list/);
});

test("two contradicting summaries in a row are rejected, so the reduced-detail fallback is used", async () => {
  await assert.rejects(writeCheckpoint({ plan, ongoing: "Guide · goal, running", judge: async () => "contradicts",
    complete: async () => save(summary("- The guide is finished. [t1]")) }), /Checkpoint rejected: It disagrees with the list of work/);
  const calls = [];
  const quiet = await writeCheckpoint({ plan, complete: async () => save(summary("- The guide is finished. [t1]")), judge: async () => { calls.push(1); return "contradicts"; } });
  assert.match(quiet, /finished/);
  assert.equal(calls.length, 0, "with nothing tracked there is no check");
});


test("goal status separates recorded work, the next condition and unconfirmed delivery", () => {
  const research = goal({ research: {}, notes: "Verified 2 of 4 items.", waitFor: {}, resumeAt: now + hour });
  assert.deepEqual(goalProgress(research, now), {
    last: "Verified 2 of 4 items.", coverage: "Verified 2 of 4 items.", next: "Recheck the saved waiting condition.", nextAt: now + hour,
  });
  assert.equal(goalProgress(research, now, { paused: true }).nextAt, undefined);
  const ready = goal({ status: "ready", executionOutcome: "completed" });
  assert.equal(goalProgress(ready, now).delivery, "pending");
  assert.equal(goalProgress({ ...ready, deliveryOutcome: "unknown" }, now).next,
    "Messages acceptance is unconfirmed. An uncertain send does not replay automatically.");
  assert.equal(goalProgress({ ...ready, status: "done", deliveryOutcome: "accepted" }, now).next, undefined);
});
