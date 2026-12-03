import { askedFor, goalBudgets } from "./goal.mjs";

const minute = 60_000;

export const usualBudget = goalBudgets[0];
export const stepLimits = Object.freeze({ goalSteps: 24, inferredGoalSteps: 4 });
export const retryDelayMs = goal => (goal.failures < 2 ? 10 : 60) * minute;
export const budgetEnd = (goal, limits) => (askedFor(goal) ? (goal.budgetFrom ?? 0) + (goal.budget ?? limits.goalSteps) : limits.inferredGoalSteps);
export const stepsToday = (state, date) => (state.autonomy?.goalDay?.date === date ? state.autonomy.goalDay.steps : 0);
export const dayIsSpent = (state, date, settings) => stepsToday(state, date) >= settings.goalStepsPerDay;
export const nextStepAt = (goal, retryAt = 0) => Math.max(retryAt, goal.resumeAt ?? 0);

export function planStep({ goal, settings, limits, today }) {
  const step = goal.steps + 1;
  const asked = askedFor(goal);
  const end = budgetEnd(goal, limits);
  const lastOfBudget = step >= end;
  const every = goal.checkInEvery ?? settings.goalCheckInEvery;
  const mustFinish = Boolean(goal.wrapUp);
  const checkIn = asked && !mustFinish && !lastOfBudget && step - (goal.toldAtStep ?? goal.budgetFrom ?? 0) >= every;
  return {
    step, end, every, checkIn, lastOfBudget, mustFinish, wrapUp: goal.wrapUp ?? null,
    updateRequired: asked && !mustFinish && (checkIn || lastOfBudget),
    lastToday: asked && today + 1 >= settings.goalStepsPerDay ? settings.goalStepsPerDay : null,
  };
}
