import { askedFor, goalDelivery, goalKind, goalOutcome, goalStatus } from "./goal.mjs";
import { budgetEnd, usualBudget } from "./goal-pace.mjs";
import { stepVerdict } from "./goal-step-report.mjs";

const minute = 60_000;

export function queueGoalResult(goal, executionOutcome, text, attach) {
  Object.assign(goal, { status: goalStatus.ready, executionOutcome, deliveryOutcome: goalDelivery.pending, text });
  if (attach) goal.attach = attach;
  else delete goal.attach;
  delete goal.update;
  delete goal.resumeAt;
}

export function settleGoalStep(goal, report, { at, limits, budgetVerdict }) {
  goal.steps++;
  goal.updatedAt = at;
  if (!report?.status) {
    goal.failures++;
    if (goal.failures >= limits.goalFailures) {
      queueGoalResult(goal, goalOutcome.failed, `I couldn’t keep going on “${goal.title}”. I kept trying for about ten hours and every step failed. Here’s where it stands: ${goal.notes.slice(0, 500)}`);
      return;
    }
  } else {
    goal.failures = 0;
    goal.notes = report.notes;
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
    const rest = report.resumeAfterMinutes ?? (goal.kind === goalKind.loop ? goal.everyMinutes : undefined);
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
