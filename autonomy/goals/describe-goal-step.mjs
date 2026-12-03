import { askedFor, goalKind, goalStatus } from "./goal.mjs";

const stepSituation = (goal, plan) => (askedFor(goal) ? [
  `This is a private background goal step. You are carrying on, by yourself, with work he asked for. This is step ${plan.step} of the ${plan.end} you have for now. When those are used, the work is judged against ${goal.kind === goalKind.loop ? "when it should end" : "what done looks like"}, and it carries on by itself if that is not met.`,
  goal.kind === goalKind.loop ? `This is a loop: each step is one pass of the same work, ${goal.everyMinutes} minutes apart, until the end he named.` : null,
  plan.step === 1 ? "Before the long work, check that you can hand over the result the way he asked for it: somewhere to publish it, an account, a program, a connection. If something is missing, tell him now in update, with exactly what you need from him, carry on with everything that does not depend on it, and plan to hand over what you make in a form that does work." : null,
  plan.checkIn ? `This step is a check-in, which comes every ${plan.every} steps. Do the work as usual and finish with continue and an update: a short text that tells him what you found or built since the last one, where he can see it, and what you are doing next. Then you carry straight on. He does not need to do anything, so do not ask whether to continue.` : null,
  plan.lastOfBudget ? "This is the last step of this stretch. If it is met, finish with done. If it is not, finish with continue and an update for him: what is finished, where he can see it, and what remains." : null,
  plan.lastToday ? `This is the last step you may run today: ${plan.lastToday} steps of background work a day is the limit, and he can change it. The work picks up again tomorrow.` : null,
].filter(Boolean).join(" ")
  : `This is a private background goal step. Alex did not ask for this. You noticed he was interested and you are looking into it once, on your own. This is step ${plan.step} of at most ${plan.end}, so keep it short.`);

export function describeGoalStep(runRequest, { h1, h2 }) {
  const goal = runRequest.goal;
  const plan = runRequest.plan ?? { step: goal.steps + 1, end: runRequest.maxSteps };
  return [
    `${h1}Goal in progress: ${goal.title}`,
    stepSituation(goal, plan),
    `${h2}${askedFor(goal) ? "What he asked" : "What he said"}\n${goal.asked}`,
    `${h2}${goal.kind === goalKind.loop ? "When it ends" : "What done looks like"}\n${goal.objective}`,
    `${h2}Where you are\n${goal.notes}`,
    `${h2}Work file\n${runRequest.workFile.characters ? `${runRequest.workFile.characters} characters so far. It ends:\n\n${runRequest.workFile.tail}` : "Empty so far."}`,
    [
      "Do the next chunk of the work now, as much as this step allows. Do not redo what your notes say is finished.",
      "Save finished material with goal_notes_append as you go, so nothing is lost between steps.",
      "Finish this step with goal_progress. Choose continue while work remains and say exactly where you are. Choose done when the objective is met, with the text Alex gets; set attachWorkFile when the work file is the thing he asked for. Choose blocked only when nothing more can be done without him, and give the one question; when only part of the work waits on him, choose continue and tell him in update.",
      "Anything he reads is written for him: what you found, where to see it, what you need. Leave out step counts, file sizes, version numbers and the names of your tools.",
    ].map((line, index) => `${index + 1}. ${line}`).join("\n"),
  ].join("\n\n");
}

export const describeOpenGoal = goal => [
  goal.title,
  goal.status === goalStatus.active ? `in progress, step ${goal.steps}` : goal.status === goalStatus.blocked ? "waiting on Alex" : "finished, result about to be sent",
  goal.notes.replace(/\s+/g, " ").slice(0, 200),
  `id ${goal.id}`,
].join(" · ");
