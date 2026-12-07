import { z } from "zod";
import { durableTextIsSafe } from "../../durable-memory/check-durable-text.mjs";
import { autonomyOf } from "../autonomy-state.mjs";
import { normalizeResearchPlan, researchRequestSchema } from "../research/research-plan.mjs";
import { mentionsResearchSubject } from "./start-goal.mjs";
import { askedFor, goalReady, goalRevision, goalStatus, runningGoals } from "./goal.mjs";

const explicitStart = /^(?:please\s+)?(?:start|begin|run|get started on)\b/iu;
const futureOrTentative = /\b(?:for later|do not start|don['’]t start|tomorrow|next (?:week|month|year)|later|not yet|i(?:'|’)m thinking|what if)\b/iu;

export function updateGoalTool({ state, mutate, now, steps, ownerText, judgeStart, assignBudget, canStart, limits }) {
  const goalsOf = target => autonomyOf(target).goals ??= [];
  async function activate(goal) {
    if (state.autonomy?.paused) return { error: "Autonomy is paused. The goal is still saved." };
    const owner = ownerText();
    if (!durableTextIsSafe(owner)) return { error: "The start instruction cannot be saved safely." };
    const revision = goalRevision(goal);
    const verdict = await judgeStart?.(owner, goal);
    const title = goal.title.toLowerCase();
    const direct = explicitStart.test(owner.trim()) && owner.toLowerCase().includes(title) && !owner.trim().endsWith("?");
    if (verdict !== "start" && (verdict || !direct || futureOrTentative.test(owner))) {
      return { error: "Alex has not clearly asked to start this exact saved goal now." };
    }
    if (canStart?.() === false || ownerText() !== owner) return { error: "Read Alex’s latest message before starting." };
    if (runningGoals(state).length >= limits.activeGoals) return { error: "There is no free running-goal slot. This goal is still saved." };
    const activation = owner.replace(/\s+/gu, " ").trim().slice(0, 1000);
    const ownerAmendment = [goal.ownerAmendment, `Alex asked to start the saved goal: ${activation}`].filter(Boolean).join("\n").slice(-4000);
    const budget = await assignBudget({ ...goal, ownerAmendment }, owner);
    const current = goalsOf(state).find(item => item.id === goal.id);
    if (canStart?.() === false || ownerText() !== owner || current?.status !== goalStatus.saved || goalRevision(current) !== revision) {
      return { error: "The goal or its instructions changed while preparing to start. Check the current goal status." };
    }
    if (state.autonomy?.paused || runningGoals(state).length >= limits.activeGoals) {
      return { error: "Background work cannot start right now. The goal is still saved." };
    }
    const at = now();
    mutate(target => {
      const saved = goalsOf(target).find(item => item.id === goal.id && item.status === goalStatus.saved && goalRevision(item) === revision);
      if (saved) Object.assign(saved, { status: goalStatus.active, startedAt: at, updatedAt: at, revision: revision + 1, budget, ownerAmendment });
    });
    return { id: goal.id, status: goalStatus.active, final: `I’ve started “${goal.title}.”` };
  }

  return { name: "goal_update", schema: z.strictObject({ id: z.uuid(), action: z.enum(["cancel", "resume", "amend", "start"]),
    answer: z.string().trim().min(1).max(1000).optional().describe("For resume: what Alex said that unblocks it. For amend: what he added or changed about the work."),
    objective: z.string().trim().min(1).max(600).optional().describe("For amend, the revised definition of done when Alex changed it. Keep earlier requirements that still apply."),
    research: researchRequestSchema.optional().describe("For an amended Wide Research goal, supply the complete revised research scope. Preserve unaffected subjects and fields."),
      checkInEvery: z.number().int().min(4).max(96).optional().describe("For amend, when he says how often he wants to hear about this work: how many steps pass between your updates.") }),
    description: "Start a saved goal only when Alex asks to begin it now. Amend or cancel a saved goal without starting it. Cancel or amend active work or an unsent result. Resume a blocked goal with Alex's answer. When he changes what done means, give the new objective and his correction. Earlier work never overrides it.",
    run: ({ id, action, answer, objective, checkInEvery, research }) => {
      const eligible = item => item.id === id && ([goalStatus.saved, goalStatus.active, goalStatus.blocked].includes(item.status) || goalReady(item));
      const goal = goalsOf(state).find(eligible);
      if (!goal) return { error: "That goal has no saved work, active work, or unsent result to change." };
      if (!askedFor(goal)) return { error: "Use interest_update to keep or dismiss an inferred interest." };
      let revisedResearch;
      if (research) {
        if (action !== "amend" || !goal.research) return { error: "A revised research scope belongs to an existing Wide Research goal." };
        try { revisedResearch = normalizeResearchPlan(research); } catch { return { error: "The revised research scope is invalid." }; }
        const current = new Set(goal.research.items.map(item => item.id));
        if (!revisedResearch.items.every(item => current.has(item.id) || mentionsResearchSubject(ownerText(), item.label))) {
          return { error: "Only add public subjects Alex named in this amendment." };
        }
      } else if (action === "amend" && goal.research && (answer || objective)) {
        return { error: "Include the full revised research scope so workers can apply the correction." };
      }
      if (action === "start") {
        if (goal.status !== goalStatus.saved) return { error: "Only a saved goal can start." };
        if (answer || objective || checkInEvery) return { error: "Amend the saved goal before starting it." };
        return activate(goal);
      }
      if (action === "resume" && goal.status !== goalStatus.blocked) return { error: "Only a blocked goal can resume." };
      if (objective && action !== "amend") return { error: "Only an amendment can change the objective." };
      if (action === "amend" && !answer && !objective && !checkInEvery && !revisedResearch) return { error: "Say what changed or how often he wants updates." };
      const changesWork = action !== "amend" || Boolean(answer || objective || revisedResearch);
      const correction = action === "amend" ? answer ?? objective : action === "resume" ? answer : undefined;
      const at = now();
      if (changesWork) steps.get(id)?.abort();
      const nextStatus = action === "cancel" ? goalStatus.cancelled
        : changesWork && goal.status !== goalStatus.saved ? goalStatus.active : goal.status;
      mutate(target => {
        const saved = goalsOf(target).find(eligible);
        if (!saved) return;
        saved.updatedAt = at;
        if (action === "amend" && checkInEvery) saved.checkInEvery = checkInEvery;
        if (!changesWork) return;
        Object.assign(saved, { revision: goalRevision(saved) + 1, status: nextStatus, failures: 0 });
        if (objective) saved.objective = objective;
        if (revisedResearch) {
          saved.research = revisedResearch;
          saved.notes = `Verified 0 of ${revisedResearch.items.length} items.`;
        }
        if (correction) {
          saved.ownerAmendment = [saved.ownerAmendment, correction].filter(Boolean).join("\n").slice(-4000);
        }
        if (action === "amend" && correction) {
          saved.notes = `${saved.notes}\nAlex added, and this overrides anything above it: ${correction}`.slice(-3000);
        } else if (action === "resume") {
          saved.notes = `${saved.notes}\nAlex answered: ${answer ?? "go ahead"}`.slice(-3000);
        }
        for (const field of ["waiting", "waitFor", "resumeAt", "update", "wrapUp", "trail", "recoveries", "executionOutcome", "deliveryOutcome", "deliveryReason", "text", "attach"]) delete saved[field];
      });
      return { id, status: nextStatus };
    } };
}
