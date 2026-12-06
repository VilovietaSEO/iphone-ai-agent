import { autonomyOf, settingsOf } from "../autonomy-state.mjs";
import { localDay } from "../unprompted-text-gate.mjs";
import { assignGoalBudget } from "./assign-goal-budget.mjs";
import { checkGoalDone } from "./check-goal-done.mjs";
import { checkGoalWait } from "./check-goal-wait.mjs";
import { decideStuckGoal } from "./decide-stuck-goal.mjs";
import { askedFor, goalStatus } from "./goal.mjs";
import { dayIsSpent, nextStepAt, planStep, retryDelayMs, stepsToday } from "./goal-pace.mjs";
import { stepVerdict } from "./goal-step-report.mjs";
import { waitVerdict } from "./goal-wait.mjs";
import { recoverStuckGoal } from "./recover-stuck-goal.mjs";
import { settleGoalStep } from "./settle-goal-step.mjs";
import { classifyStepFailure, failureReason, recordFailure } from "./step-failure.mjs";

const minute = 60_000;

export function createGoalStepRunner({ store, work, steps, assistant, settle, judge, mcp, log, recordDiagnostic = () => {}, now, zone, limits }) {
  const retryAt = new Map();
  const nextAt = goal => nextStepAt(goal, retryAt.get(goal.id));
  const activeGoal = (state, id) => state.autonomy?.goals?.find(item => item.id === id && item.status === goalStatus.active);

  async function judgeBudget(goal, plan, report) {
    if (!plan.lastOfBudget || !askedFor(goal) || report?.status !== stepVerdict.continue) return undefined;
    if (await checkGoalDone({ judge, goal, standing: report.notes })) return { met: true };
    return { met: false, nextBudget: await assignGoalBudget({ judge, goal, standing: report.notes }) };
  }

  async function checkWait(id, goal) {
    const wait = goal.waitFor;
    const verdict = await checkGoalWait({ judge, mcp, wait });
    if (verdict !== waitVerdict.notYet) return { what: wait.what, tool: wait.tool, verdict };
    const tries = wait.tries + 1;
    const expired = tries >= limits.waitTries;
    const at = now();
    const failure = { reason: failureReason.waitExpired, detail: wait.what.slice(0, 200) };
    const stuck = expired ? await decideStuckGoal({ judge, goal, failure, at }) : undefined;
    await settle([], latest => {
      const saved = activeGoal(latest, id);
      if (!saved?.waitFor) return;
      if (!expired) {
        saved.waitFor.tries = tries;
        saved.resumeAt = at + wait.everyMinutes * minute;
        return;
      }
      recordFailure(saved, failure, at);
      recoverStuckGoal(saved, stuck, { at, limits });
    });
    if (expired) recordDiagnostic("goal_wait_expired");
    log(expired ? `Goal ${id} waited ${tries} times and gave up waiting: chose ${stuck}.`
      : `Goal ${id} waiting: not yet, check ${tries} of ${limits.waitTries}, next check ${new Date(at + wait.everyMinutes * minute).toISOString()}.`);
    return null;
  }

  async function runStep(id) {
    const { state } = await store.load();
    const goal = activeGoal(state, id);
    if (!goal) return;
    const waited = goal.waitFor ? await checkWait(id, goal) : undefined;
    if (waited === null) return;
    const file = await work.read(id);
    const controller = new AbortController();
    steps.set(id, controller);
    const plan = planStep({ goal, settings: settingsOf(state), limits, today: stepsToday(state, localDay(now(), zone)) });
    const stepRequest = { category: "goal", title: goal.title, instruction: goal.objective, goal, plan, waited, workFile: { characters: file.length, tail: file.slice(-5000) },
      maxSteps: plan.end, nextAt: now(), lastRunAt: goal.updatedAt, rounds: 60, timeoutMs: 1_200_000, journal: [], signal: controller.signal,
      skills: goal.skills ?? [] };
    let failure;
    const report = await assistant.run(structuredClone(state), stepRequest).catch(error => {
      failure = classifyStepFailure(error);
      return null;
    }).finally(() => steps.delete(id));
    if (controller.signal.aborted) {
      log(`Goal ${id} step stopped.`);
      return;
    }
    if (!report?.status) failure ??= classifyStepFailure();
    const budgetVerdict = await judgeBudget(goal, plan, report);
    const outOfTries = failure && !goal.wrapUp && goal.failures + 1 >= limits.goalFailures;
    const stuck = outOfTries ? await decideStuckGoal({ judge, goal, failure, at: now() }) : undefined;
    const at = now();
    if (report?.status) retryAt.delete(id);
    else retryAt.set(id, at + retryDelayMs(goal));
    let settled;
    await settle(stepRequest.journal, latest => {
      const date = localDay(at, zone);
      autonomyOf(latest).goalDay = { date, steps: stepsToday(latest, date) + 1 };
      const saved = latest.autonomy?.goals?.find(entry => entry.id === id);
      if (saved?.status === goalStatus.active) settleGoalStep(saved, report, { at, limits, budgetVerdict, failure, stuck });
      settled = saved;
      const interest = latest.autonomy?.interests?.find(entry => entry.goalId === id && entry.status === "inferred");
      if (interest && saved?.status === goalStatus.ready) Object.assign(interest, { status: "investigated", movedAt: at });
    });
    if (failure) recordDiagnostic("goal_step_failed");
    if (settled?.status === goalStatus.active && (settled.resumeAt ?? 0) > at) retryAt.delete(id);
    log([
      `Goal ${id} step ${plan.step}: ${report?.status ?? `failed, ${failure.reason}`}`,
      report?.update ? "update queued" : null,
      budgetVerdict ? (budgetVerdict.met ? "judged met" : `judged not met, ${budgetVerdict.nextBudget} more steps`) : null,
      stuck ? `out of tries, chose ${stuck}` : null,
      settled?.waitFor ? "waiting on a check" : null,
      settled?.status === goalStatus.active && (settled.resumeAt ?? 0) > at ? `next step ${new Date(settled.resumeAt).toISOString()}` : null,
    ].filter(Boolean).join(", ") + ".");
  }

  return {
    runStep, nextAt,
    waiting: (goal, at) => nextAt(goal) > at,
    dayIsSpent: (state, at) => dayIsSpent(state, localDay(at, zone), settingsOf(state)),
  };
}
