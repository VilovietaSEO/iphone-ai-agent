import { goalOrigin, goalStatus } from "./goal.mjs";

export function describeGoalStep(runRequest, { h1, h2 }) {
  const goal = runRequest.goal;
  return [
    `${h1}Goal in progress: ${goal.title}`,
    goal.origin === goalOrigin.inferred
      ? `This is a private background goal step. Alex did not ask for this. You noticed he was interested and you are looking into it once, on your own. This is step ${goal.steps + 1} of at most ${runRequest.maxSteps}, so keep it short.`
      : `This is a private background goal step. You are carrying on, by yourself, with work he asked for. This is step ${goal.steps + 1} of at most ${runRequest.maxSteps}.`,
    `${h2}${goal.origin === goalOrigin.inferred ? "What he said" : "What he asked"}\n${goal.asked}`,
    `${h2}What done looks like\n${goal.objective}`,
    `${h2}Where you are\n${goal.notes}`,
    `${h2}Work file\n${runRequest.workFile.characters ? `${runRequest.workFile.characters} characters so far. It ends:\n\n${runRequest.workFile.tail}` : "Empty so far."}`,
    [
      "Do the next chunk of the work now, as much as this step allows. Do not redo what your notes say is finished.",
      "Save finished material with goal_notes_append as you go, so nothing is lost between steps.",
      "Finish this step with goal_progress. Choose continue while work remains and say exactly where you are. Choose done when the objective is met, with the text Alex gets; set attachWorkFile when the work file is the thing he asked for. Choose blocked only when he alone can unblock it, and give the one question.",
    ].map((line, index) => `${index + 1}. ${line}`).join("\n"),
  ].join("\n\n");
}

export const describeOpenGoal = goal => [
  goal.title,
  goal.status === goalStatus.active ? `in progress, step ${goal.steps}` : goal.status === goalStatus.blocked ? "waiting on Alex" : "finished, result about to be sent",
  goal.notes.replace(/\s+/g, " ").slice(0, 200),
  `id ${goal.id}`,
].join(" · ");
