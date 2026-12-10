import { askedFor, goalKind, goalOutcome, hotelResearchSources } from "./goal.mjs";
import { budgetEnd, usualBudget } from "./goal-pace.mjs";
import { stepVerdict } from "./goal-step-report.mjs";
import { beginWait } from "./goal-wait.mjs";
import { queueGoalResult } from "./queue-goal-result.mjs";
import { recoverStuckGoal } from "./recover-stuck-goal.mjs";
import { recordFailure } from "./step-failure.mjs";

const minute = 60_000;

export function settleGoalStep(goal, report, { at, limits, budgetVerdict, failure, stuck }) {
  goal.steps++;
  goal.updatedAt = at;
  if (!report?.status) {
    goal.failures++;
    recordFailure(goal, failure, at);
    if (goal.wrapUp || goal.failures >= limits.goalFailures) {
      recoverStuckGoal(goal, stuck, { at, limits });
      return;
    }
  } else {
    goal.failures = 0;
    delete goal.trail;
    goal.notes = report.notes;
    const browser = goal.handoff?.browser;
    if (browser && hotelResearchSources.includes(report.browserSource)) {
      browser.tried = [...new Set([...(browser.tried ?? []), report.browserSource])];
    }
    if (report.status === stepVerdict.blocked) {
      goal.notes = `${report.notes}\nWaiting on Alex: ${report.text}`.slice(-3000);
      queueGoalResult(goal, goalOutcome.needsInput, report.text);
      return;
    }
    if (report.status === stepVerdict.done) {
      queueGoalResult(goal, goalOutcome.completed, report.text, report.attachWorkFile);
      return;
    }
    if (report.update) Object.assign(goal, { update: report.update, toldAtStep: goal.steps });
    if (report.waitFor) goal.waitFor = beginWait(report.waitFor);
    else delete goal.waitFor;
    const rest = report.waitFor?.everyMinutes ?? report.resumeAfterMinutes ?? (goal.kind === goalKind.loop ? goal.everyMinutes : undefined);
    if (rest) goal.resumeAt = at + rest * minute;
    else delete goal.resumeAt;
  }
  if (goal.steps < budgetEnd(goal, limits)) return;
  if (!askedFor(goal)) {
    queueGoalResult(goal, goalOutcome.exhausted, `You mentioned “${goal.title}”, so I started looking into it. I didn’t get it finished in the time I allow myself. Where it stands: ${goal.notes.slice(0, 500)}`);
    return;
  }
  if (budgetVerdict?.met) {
    queueGoalResult(goal, goalOutcome.completed, report?.update ?? `“${goal.title}” is finished.`);
    return;
  }
  Object.assign(goal, { budgetFrom: goal.steps, budget: budgetVerdict?.nextBudget ?? usualBudget });
}
