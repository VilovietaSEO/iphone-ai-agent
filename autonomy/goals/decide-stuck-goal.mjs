import { describeGoalForJudge } from "./describe-goal-for-judge.mjs";
import { describeFailure } from "./step-failure.mjs";

export const stuckKind = "stuck_work";
export const stuckChoice = Object.freeze({ wait: "wait", anotherRoute: "another_route", sendWhatExists: "send_what_exists", askHim: "ask_him", stop: "stop" });

export const describeStuckEvidence = (goal, failures) => [
  describeGoalForJudge(goal),
  `What failed, oldest first:\n${failures.map(failure => `- at step ${failure.step}: ${describeFailure(failure)}`).join("\n")}`,
  `Tries that failed in a row: ${failures.length}. Times it has already recovered and carried on: ${goal.recoveries ?? 0}.`,
].join("\n\n");

export async function decideStuckGoal({ judge, goal, failure, at }) {
  const failures = [...(goal.trail ?? []), { at, step: goal.steps, ...failure }];
  const choice = judge ? await Promise.resolve(judge(stuckKind, describeStuckEvidence(goal, failures))).catch(() => null) : null;
  return Object.values(stuckChoice).includes(choice) ? choice : stuckChoice.stop;
}
