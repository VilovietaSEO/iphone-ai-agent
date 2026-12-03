import { goalKind } from "./goal.mjs";

export const describeGoalForJudge = (goal, standing = goal.notes) => [
  `What Alex asked:\n${goal.asked}`,
  `${goal.kind === goalKind.loop ? "When it should end" : "What done looks like"}:\n${goal.objective}`,
  `Where the work stands, in the assistant's words:\n${standing}`,
].join("\n\n");
