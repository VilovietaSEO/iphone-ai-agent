import { goalDelivery, goalOrigin, goalOutcome, goalStatus } from "./goal.mjs";
import { stepLimit } from "./goal-pace.mjs";
import { stepVerdict } from "./goal-step-report.mjs";

export function queueGoalResult(goal, executionOutcome, text, attach) {
  Object.assign(goal, { status: goalStatus.ready, executionOutcome, deliveryOutcome: goalDelivery.pending, text });
  if (attach) goal.attach = attach;
  else delete goal.attach;
}

export function settleGoalStep(goal, report, { at, limits }) {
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
  }
  if (goal.steps >= stepLimit(goal, limits)) {
    queueGoalResult(goal, goalOutcome.exhausted, goal.origin === goalOrigin.inferred
      ? `You mentioned “${goal.title}”, so I started looking into it. I didn’t get it finished in the time I allow myself. Where it stands: ${goal.notes.slice(0, 500)}`
      : `I’ve used all ${limits.goalSteps} steps on “${goal.title}” and it isn’t finished. Where it stands: ${goal.notes.slice(0, 500)}`);
  }
}
