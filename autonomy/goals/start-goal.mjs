import { randomUUID } from "node:crypto";
import { z } from "zod";
import { autonomyOf } from "../../autonomy-state.mjs";
import { goalKind, goalStatus, runningGoals } from "./goal.mjs";
import { beginWait, goalWaitRequestSchema } from "./goal-wait.mjs";

export const goalStartSchema = z.strictObject({
  title: z.string().trim().min(1).max(80).describe("A short name for the work."),
  objective: z.string().trim().min(10).max(600).describe("What done looks like, concretely enough to check. For a loop, when it should end. Use his own words when he said it. The work is judged against this, so it has to be something that can be answered yes or no."),
  kind: z.enum(Object.values(goalKind)).optional().describe("loop when he asked you to keep doing the same thing over and over until some end. goal, or left out, for work toward a finished result."),
  everyMinutes: z.number().int().min(5).max(10_080).optional().describe("For a loop: how many minutes between one pass and the next."),
  checkInEvery: z.number().int().min(4).max(96).optional().describe("Only when he said how often he wants to hear about this work: how many steps pass between your short updates. Leave it out otherwise."),
  notes: z.string().trim().min(1).max(3000).describe("Exactly where the work stands now: what is finished, what is left, and anything needed to pick it up."),
  startAfterMinutes: z.number().int().min(1).max(10_080).optional().describe("Wait this long before the first step. Use it to check back on something slow you just started, such as a job that takes twenty minutes."),
  waitFor: goalWaitRequestSchema.optional(),
  text: z.string().trim().min(1).max(300).describe("What to tell Alex right now, in one short text. Do not ask whether to continue."),
}).refine(value => value.kind !== goalKind.loop || value.everyMinutes, "A loop needs everyMinutes.");

export function startGoalTool({ state, mutate, text, now, inUse, limits, assignBudget }) {
  const goalsOf = target => autonomyOf(target).goals ??= [];
  return { name: "goal_start", schema: goalStartSchema,
    description: "Keep working on something after this reply, on your own, until it is done. Use it whenever the work needs more steps than one reply allows, instead of asking Alex whether to continue. It ends this reply with your text and the work carries on in the background. It is given a number of steps to work with, texts him a short update every so often, and when its steps are used it is judged against the objective and carries on by itself if that is not met. Before you call this, be sure you know what finished looks like for a goal, or when to stop for a loop: if he has not said and it is not plain from what he asked, ask him that one thing first, in a short friendly line, and start when he answers. When you have just started something slow elsewhere and need to come back to it, start a goal for that with startAfterMinutes, or with waitFor so it is checked on a timer without using steps.",
    run: async ({ title, objective, notes: where, text: reply, kind, everyMinutes, checkInEvery, startAfterMinutes, waitFor }) => {
      if (runningGoals(state).length >= limits.activeGoals) {
        return { error: "Three goals are already running. Finish or cancel one first, and tell Alex." };
      }
      const at = now();
      const using = inUse().slice(0, 4);
      const goal = { id: randomUUID(), title, asked: text.replace(/\s+/g, " ").slice(0, 600), objective, status: goalStatus.active, notes: where,
        steps: 0, failures: 0, createdAt: at, updatedAt: at, ...(using.length ? { skills: using } : {}),
        ...(kind === goalKind.loop ? { kind, everyMinutes } : {}), ...(checkInEvery ? { checkInEvery } : {}),
        ...(waitFor ? { waitFor: beginWait(waitFor) } : {}),
        ...(waitFor || startAfterMinutes ? { resumeAt: at + (waitFor?.everyMinutes ?? startAfterMinutes) * 60_000 } : {}) };
      goal.budget = await assignBudget(goal);
      mutate(target => { autonomyOf(target).goals = [...goalsOf(target).filter(item => item.id !== goal.id), structuredClone(goal)].slice(-8); });
      return { started: true, id: goal.id, final: reply };
    } };
}
