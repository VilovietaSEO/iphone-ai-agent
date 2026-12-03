import { stuckChoice } from "./decide-stuck-goal.mjs";
import { goalOutcome } from "./goal.mjs";
import { queueGoalResult } from "./queue-goal-result.mjs";
import { describeFailure } from "./step-failure.mjs";

const hour = 3_600_000;

export function describeGiveUp(goal, at) {
  const trail = goal.trail ?? [];
  const hours = trail.length ? Math.max(1, Math.round((at - trail[0].at) / hour)) : 0;
  return [
    `I couldn’t keep going on “${goal.title}”.`,
    trail.length ? `I tried ${trail.length} ${trail.length === 1 ? "time" : "times"}${hours > 1 ? ` over about ${hours} hours` : ""} and every try failed. The last time, ${describeFailure(trail.at(-1))}.` : "Every try failed.",
    goal.recoveries ? "I had already waited and tried another way." : null,
  ].filter(Boolean).join(" ");
}

export function recoverStuckGoal(goal, choice, { at, limits }) {
  const spent = (goal.recoveries ?? 0) >= limits.goalRecoveries;
  if (choice === stuckChoice.stop || !choice || spent || goal.wrapUp) {
    queueGoalResult(goal, goalOutcome.failed, describeGiveUp(goal, at));
    return;
  }
  goal.recoveries = (goal.recoveries ?? 0) + 1;
  goal.failures = 0;
  delete goal.waitFor;
  if (choice === stuckChoice.wait) {
    goal.resumeAt = at + limits.stuckWaitMs * goal.recoveries;
    return;
  }
  if (choice === stuckChoice.anotherRoute) {
    goal.notes = `${goal.notes}\nThe way above kept failing: ${describeFailure(goal.trail.at(-1))}. It is closed. Reach the same result a different way and do not repeat it.`.slice(-3000);
    delete goal.trail;
    delete goal.resumeAt;
    return;
  }
  goal.wrapUp = choice;
  delete goal.resumeAt;
}
