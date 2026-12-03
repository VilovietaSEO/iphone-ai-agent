import { randomUUID } from "node:crypto";
import { z } from "zod";
import { autonomyOf } from "../../autonomy-state.mjs";
import { goalStatus, runningGoals } from "./goal.mjs";

export const goalStartSchema = z.strictObject({
  title: z.string().trim().min(1).max(80).describe("A short name for the work."),
  objective: z.string().trim().min(10).max(600).describe("What done looks like, concretely enough to check."),
  notes: z.string().trim().min(1).max(3000).describe("Exactly where the work stands now: what is finished, what is left, and anything needed to pick it up."),
  text: z.string().trim().min(1).max(300).describe("What to tell Alex right now, in one short text. Do not ask whether to continue."),
});

export function startGoalTool({ state, mutate, text, now, inUse, limits }) {
  const goalsOf = target => autonomyOf(target).goals ??= [];
  return { name: "goal_start", schema: goalStartSchema,
    description: "Keep working on something after this reply, on your own, until it is done. Use it whenever the work needs more steps than one reply allows, instead of asking Alex whether to continue. It ends this reply with your text and the work carries on in the background.",
    run: ({ title, objective, notes: where, text: reply }) => {
      if (runningGoals(state).length >= limits.activeGoals) {
        return { error: "Three goals are already running. Finish or cancel one first, and tell Alex." };
      }
      const at = now();
      const using = inUse().slice(0, 4);
      const goal = { id: randomUUID(), title, asked: text.replace(/\s+/g, " ").slice(0, 600), objective, status: goalStatus.active, notes: where,
        steps: 0, failures: 0, createdAt: at, updatedAt: at, ...(using.length ? { skills: using } : {}) };
      mutate(target => { autonomyOf(target).goals = [...goalsOf(target).filter(item => item.id !== goal.id), structuredClone(goal)].slice(-8); });
      return { started: true, id: goal.id, final: reply };
    } };
}
