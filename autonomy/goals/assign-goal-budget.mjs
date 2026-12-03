import { describeGoalForJudge } from "./describe-goal-for-judge.mjs";
import { goalBudgets } from "./goal.mjs";
import { usualBudget } from "./goal-pace.mjs";

export const budgetKind = "work_budget";
export const budgetChoice = steps => `steps_${steps}`;
const stepsByChoice = Object.fromEntries(goalBudgets.map(steps => [budgetChoice(steps), steps]));

export async function assignGoalBudget({ judge, goal, standing, background }) {
  const choice = judge ? await Promise.resolve(judge(budgetKind, describeGoalForJudge(goal, standing), { background })).catch(() => null) : null;
  return stepsByChoice[choice] ?? usualBudget;
}
