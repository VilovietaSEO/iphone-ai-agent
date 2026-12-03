import { goalOrigin } from "./goal.mjs";

const minute = 60_000;

export const stepLimit = (goal, limits) => (goal.origin === goalOrigin.inferred ? limits.inferredGoalSteps : limits.goalSteps);
export const retryDelayMs = goal => (goal.failures < 2 ? 10 : 60) * minute;
