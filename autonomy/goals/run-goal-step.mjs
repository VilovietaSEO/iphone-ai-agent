import { autonomyOf, settingsOf } from "../../autonomy-state.mjs";
import { localDay } from "../../gate.mjs";
import { assignGoalBudget } from "./assign-goal-budget.mjs";
import { checkGoalDone } from "./check-goal-done.mjs";
import { askedFor, goalStatus } from "./goal.mjs";
import { dayIsSpent, nextStepAt, planStep, retryDelayMs, stepsToday } from "./goal-pace.mjs";
import { stepVerdict } from "./goal-step-report.mjs";
import { settleGoalStep } from "./settle-goal-step.mjs";

export function createGoalStepRunner({ store, work, steps, assistant, settle, judge, log, now, zone, limits }) {
  const retryAt = new Map();
  const nextAt = goal => nextStepAt(goal, retryAt.get(goal.id));

  async function judgeBudget(goal, plan, report) {
    if (!plan.lastOfBudget || !askedFor(goal) || report?.status !== stepVerdict.continue) return undefined;
    if (await checkGoalDone({ judge, goal, standing: report.notes })) return { met: true };
    return { met: false, nextBudget: await assignGoalBudget({ judge, goal, standing: report.notes }) };
  }

  async function runStep(id) {
    const { state } = await store.load();
    const goal = state.autonomy?.goals?.find(item => item.id === id && item.status === goalStatus.active);
    if (!goal) return;
    const file = await work.read(id);
    const controller = new AbortController();
    steps.set(id, controller);
    const plan = planStep({ goal, settings: settingsOf(state), limits, today: stepsToday(state, localDay(now(), zone)) });
    const stepRequest = { category: "goal", title: goal.title, instruction: goal.objective, goal, plan, workFile: { characters: file.length, tail: file.slice(-5000) },
      maxSteps: plan.end, nextAt: now(), lastRunAt: goal.updatedAt, rounds: 60, timeoutMs: 1_200_000, journal: [], signal: controller.signal,
      skills: goal.skills ?? [] };
    const report = await assistant.run(structuredClone(state), stepRequest).catch(() => null).finally(() => steps.delete(id));
    if (controller.signal.aborted) {
      log(`Goal ${id} step stopped.`);
      return;
    }
    const budgetVerdict = await judgeBudget(goal, plan, report);
    const at = now();
    if (report?.status) retryAt.delete(id);
    else retryAt.set(id, at + retryDelayMs(goal));
    let settled;
    await settle(stepRequest.journal, latest => {
      const date = localDay(at, zone);
      autonomyOf(latest).goalDay = { date, steps: stepsToday(latest, date) + 1 };
      const saved = latest.autonomy?.goals?.find(entry => entry.id === id);
      if (saved?.status === goalStatus.active) settleGoalStep(saved, report, { at, limits, budgetVerdict });
      settled = saved;
      const interest = latest.autonomy?.interests?.find(entry => entry.goalId === id && entry.status === "inferred");
      if (interest && saved?.status === goalStatus.ready) Object.assign(interest, { status: "investigated", movedAt: at });
    });
    log([
      `Goal ${id} step ${plan.step}: ${report?.status ?? "failed"}`,
      report?.update ? "update queued" : null,
      budgetVerdict ? (budgetVerdict.met ? "judged met" : `judged not met, ${budgetVerdict.nextBudget} more steps`) : null,
      settled?.status === goalStatus.active && (settled.resumeAt ?? 0) > at ? `next step ${new Date(settled.resumeAt).toISOString()}` : null,
    ].filter(Boolean).join(", ") + ".");
  }

  return {
    runStep, nextAt,
    waiting: (goal, at) => nextAt(goal) > at,
    dayIsSpent: (state, at) => dayIsSpent(state, localDay(at, zone), settingsOf(state)),
  };
}
