import { z } from "zod";
import { autonomyOf } from "../../autonomy-state.mjs";
import { goalStatus } from "./goal.mjs";

export function updateGoalTool({ state, mutate, now, steps }) {
  const goalsOf = target => autonomyOf(target).goals ??= [];
  return { name: "goal_update", schema: z.strictObject({ id: z.uuid(), action: z.enum(["cancel", "resume", "amend"]),
    answer: z.string().trim().min(1).max(1000).optional().describe("For resume: what Alex said that unblocks it. For amend: what he added or changed about the work.") }),
    description: "Cancel a goal Alex no longer wants, resume a blocked one with his answer, or amend a running one when he adds to or changes what he wants from it. The goal reads the amendment at its next step.",
    run: ({ id, action, answer }) => {
      const goal = goalsOf(state).find(item => item.id === id && (item.status === goalStatus.active || item.status === goalStatus.blocked));
      if (!goal) return { error: "That goal is not running." };
      const at = now();
      if (action === "cancel") steps.get(id)?.abort();
      mutate(target => {
        const goal = goalsOf(target).find(entry => entry.id === id);
        if (!goal) return;
        goal.updatedAt = at;
        if (action === "cancel") goal.status = goalStatus.cancelled;
        else if (action === "amend") goal.notes = `${goal.notes}\nAlex added, and this overrides anything above it: ${answer ?? ""}`.slice(-3000);
        else {
          Object.assign(goal, { status: goalStatus.active, failures: 0, notes: `${goal.notes}\nAlex answered: ${answer ?? "go ahead"}`.slice(-3000) });
          delete goal.waiting;
          delete goal.executionOutcome;
          delete goal.deliveryOutcome;
          delete goal.text;
          delete goal.attach;
        }
      });
      return { id, status: action === "cancel" ? goalStatus.cancelled : action === "amend" ? goal.status : goalStatus.active };
    } };
}
