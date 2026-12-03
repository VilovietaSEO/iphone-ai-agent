import { goalDelivery, goalStatus } from "./goal.mjs";

export function queueGoalResult(goal, executionOutcome, text, attach) {
  Object.assign(goal, { status: goalStatus.ready, executionOutcome, deliveryOutcome: goalDelivery.pending, text });
  if (attach) goal.attach = attach;
  else delete goal.attach;
  delete goal.update;
  delete goal.resumeAt;
  delete goal.waitFor;
  delete goal.wrapUp;
}
