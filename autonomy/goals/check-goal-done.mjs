import { describeGoalForJudge } from "./describe-goal-for-judge.mjs";

export const doneKind = "done_yet";
export const doneVerdict = Object.freeze({ met: "met", notMet: "not_met" });

export async function checkGoalDone({ judge, goal, standing }) {
  const verdict = judge ? await Promise.resolve(judge(doneKind, describeGoalForJudge(goal, standing))).catch(() => null) : null;
  return verdict === doneVerdict.met;
}
