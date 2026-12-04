import { randomUUID } from "node:crypto";
import { z } from "zod";
import { durableTextIsSafe } from "../../durable-memory/check-durable-text.mjs";
import { autonomyOf } from "../autonomy-state.mjs";
import { goalHandoffSchema, goalKind, goalStatus, runningGoals } from "./goal.mjs";
import { usualBudget } from "./goal-pace.mjs";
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

const continueGoalSchema = goalHandoffSchema.extend({
  title: goalStartSchema.shape.title,
  objective: goalStartSchema.shape.objective,
  notes: goalStartSchema.shape.notes,
});

export function startGoalTool({ state, mutate, text, ownerText = () => text, now, inUse, limits, assignBudget }) {
  const goalsOf = target => autonomyOf(target).goals ??= [];
  const capacityMessage = "Three goals are already running. Finish or cancel one first, and tell Alex.";
  const atCapacity = () => runningGoals(state).length >= limits.activeGoals;

  function newGoal({ title, objective, notes }, asked) {
    const at = now();
    const using = inUse().slice(0, 4);
    return { id: randomUUID(), title, asked, objective, status: goalStatus.active, notes,
      steps: 0, failures: 0, createdAt: at, updatedAt: at, ...(using.length ? { skills: using } : {}) };
  }

  function saveGoal(goal) {
    mutate(target => { autonomyOf(target).goals = [...goalsOf(target).filter(item => item.id !== goal.id), structuredClone(goal)].slice(-8); });
  }

  function continueInBackground(request) {
    const parsed = continueGoalSchema.safeParse(request);
    if (!parsed.success) return { error: "The background continuation details were invalid." };
    const { title, objective, notes, ...handoff } = parsed.data;
    const existing = state.autonomy?.goals?.find(goal => goal.handoff?.sourceRow === handoff.sourceRow);
    if (existing) return { started: true, id: existing.id, final: "I already saved this as a background goal." };
    if (state.autonomy?.paused) return { error: "Autonomy is paused." };
    if (atCapacity()) return { error: capacityMessage };
    const original = ownerText();
    const asked = original.replace(/\s+/g, " ").trim();
    const titles = (handoff.checkpoint?.todos ?? []).map(todo => todo.title);
    if (!asked || asked.length > 600 || ![original, title, objective, notes, ...titles].every(durableTextIsSafe)) {
      return { error: "The original request or saved progress cannot be carried into a background goal." };
    }
    const goal = { ...newGoal({ title, objective, notes }, asked), handoff, budget: usualBudget };
    saveGoal(goal);
    return { started: true, id: goal.id, final: "I saved this as a background goal and will continue there." };
  }

  return { name: "goal_start", schema: goalStartSchema,
    description: "Keep working on something after this reply, on your own, until it is done. Use it whenever the work needs more steps than one reply allows, instead of asking Alex whether to continue. It ends this reply with your text and the work carries on in the background. It is given a number of steps to work with, texts him a short update every so often, and when its steps are used it is judged against the objective and carries on by itself if that is not met. Before you call this, be sure you know what finished looks like for a goal, or when to stop for a loop: if he has not said and it is not plain from what he asked, ask him that one thing first, in a short friendly line, and start when he answers. When you have just started something slow elsewhere and need to come back to it, start a goal for that with startAfterMinutes, or with waitFor so it is checked on a timer without using steps.",
    continueInBackground,
    run: async ({ title, objective, notes, text: reply, kind, everyMinutes, checkInEvery, startAfterMinutes, waitFor }) => {
      if (atCapacity()) return { error: capacityMessage };
      const base = newGoal({ title, objective, notes }, text.replace(/\s+/g, " ").slice(0, 600));
      const goal = { ...base,
        ...(kind === goalKind.loop ? { kind, everyMinutes } : {}), ...(checkInEvery ? { checkInEvery } : {}),
        ...(waitFor ? { waitFor: beginWait(waitFor) } : {}),
        ...(waitFor || startAfterMinutes ? { resumeAt: base.createdAt + (waitFor?.everyMinutes ?? startAfterMinutes) * 60_000 } : {}) };
      goal.budget = await assignBudget(goal);
      saveGoal(goal);
      return { started: true, id: goal.id, final: reply };
    } };
}
