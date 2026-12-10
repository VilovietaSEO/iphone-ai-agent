import { randomUUID } from "node:crypto";
import { z } from "zod";
import { durableTextIsSafe } from "../../durable-memory/check-durable-text.mjs";
import { autonomyOf } from "../autonomy-state.mjs";
import { askedFor, goalHandoffSchema, goalIntakeChoiceLimit, goalKind, goalStatus, openGoals } from "./goal.mjs";
import { usualBudget } from "./goal-pace.mjs";
import { normalizeResearchPlan, researchRequestSchema } from "../research/research-plan.mjs";
import { beginWait, goalWaitRequestSchema } from "./goal-wait.mjs";

export const goalStartSchema = z.strictObject({
  mode: z.enum(["run", "save"]).optional().describe("Use save when Alex wants a goal recorded without starting it. Use run only for commissioned work that should start."),
  title: z.string().trim().min(1).max(80).describe("A short name for the work."),
  objective: z.string().trim().min(10).max(600).describe("What done looks like, concretely enough to check. For a loop, when it should end. Use his own words when he said it. The work is judged against this, so it has to be something that can be answered yes or no."),
  kind: z.enum(Object.values(goalKind)).optional().describe("loop when he asked you to keep doing the same thing over and over until some end. goal, or left out, for work toward a finished result."),
  everyMinutes: z.number().int().min(5).max(10_080).optional().describe("For a loop: how many minutes between one pass and the next."),
  checkInEvery: z.number().int().min(4).max(96).optional().describe("Only when he said how often he wants to hear about this work: how many steps pass between your short updates. Leave it out otherwise."),
  notes: z.string().trim().min(1).max(3000).describe("Exactly where the work stands now: what is finished, what is left, and anything needed to pick it up."),
  startAfterMinutes: z.number().int().min(1).max(10_080).optional().describe("Wait this long before the first step. Use it to check back on something slow you just started, such as a job that takes twenty minutes."),
  waitFor: goalWaitRequestSchema.optional(),
  research: researchRequestSchema.optional().describe("For an explicit request for wide or parallel public research only. List the independent public subjects Andrew named, one shared brief with source requirements, and the facts to find for every subject. Each finding already includes its exact supporting excerpt and source link. Use for public information."),
  text: z.string().trim().min(1).max(300).describe("What to tell Alex right now, in one short text. Do not ask whether to continue."),
}).refine(value => value.kind !== goalKind.loop || value.everyMinutes, "A loop needs everyMinutes.")
  .refine(value => value.mode !== "save" || (!value.waitFor && !value.startAfterMinutes), "A saved goal cannot have a timer or wait.")
  .refine(value => !value.research || (value.mode !== "save" && value.kind !== goalKind.loop && !value.waitFor && !value.startAfterMinutes),
    "Wide Research is a one-off goal started now.");

const continueGoalSchema = goalHandoffSchema.extend({
  title: goalStartSchema.shape.title,
  objective: goalStartSchema.shape.objective,
  notes: goalStartSchema.shape.notes,
});

const normalized = value => value.trim().replace(/\s+/gu, " ").toLowerCase().replace(/[.!?]+$/u, "");
const wideRequest = /\b(?:wide[ -]research|parallel[ -]research|research\b[^.!?]{0,400}\bin parallel)\b/iu;
export const mentionsResearchSubject = (asked, label) => {
  const word = RegExp.escape(label.normalize("NFKC"));
  return new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, "iu").test(asked.normalize("NFKC").replace(/\s+/gu, " "));
};
const sameCadence = (left, right) => (left.kind ?? goalKind.goal) === (right.kind ?? goalKind.goal) &&
  left.everyMinutes === right.everyMinutes;
const directAssignment = /^(?:(?:please|in the background,?|(?:can|could|would|will) you)\s+)*(?:analy[sz]e|audit|build|check|collect|compare|compile|continue|create|do|draft|find|finish|fix|go through|keep|let|look into|make|monitor|organize|prepare|put together|read|research|review|run|sort|summari[sz]e|track|watch|write)\b/iu;
const recurringRequest = /\b(?:every|each|daily|weekly|monthly|repeatedly|keep (?:checking|checking on|monitoring|watching))\b/iu;
const explicitStart = /^(?:please\s+)?(?:start|begin|create|set up)\s+(?:(?:a|another|new|background|separate)\s+)*goal\b/iu;
const explicitSave = /^(?:please\s+)?(?:save|park|set aside)\b[^.!?]*\b(?:goal|project|assignment)\b/iu;
const pauseInstruction = /\b(?:don['’]t (?:start|do|run)|do not (?:start|do|run)|hold off)\b/iu;
const commissionedResearch = text => directAssignment.test(text.trim()) ||
  /^(?:please\s+)?(?:wide|parallel)[ -]research\s+on\b/iu.test(text.trim());
const deferredOrTentative = /\b(?:for later|whether we should|whether i should|don['’]t (?:start|do|run)|hold off|thinking about|what if|would it make sense|just curious)\b/iu;

export const isExplicitNewGoal = text => explicitStart.test(text.trim()) && !pauseInstruction.test(text);

export const isExplicitGoalSave = text => explicitSave.test(text.trim()) && (/\bfor later\b/iu.test(text) || pauseInstruction.test(text));

export function startGoalTool({ state, mutate, text, ownerText = () => text, now, inUse, judge, canStart, assignBudget, researchReady = () => false }) {
  const goalsOf = target => autonomyOf(target).goals ??= [];

  const candidates = () => openGoals(state).filter(askedFor);
  const intakeCandidates = (asked, { title, objective }) => {
    const open = candidates();
    if (open.length <= goalIntakeChoiceLimit) return open;
    const terms = value => new Set(normalized(value).match(/[\p{L}\p{N}]{3,}/gu) ?? []);
    const wanted = terms(`${title} ${objective} ${asked}`);
    const score = value => [...terms(value)].filter(term => wanted.has(term)).length;
    return open.map(goal => ({ goal, match: 2 * score(goal.title) + score(`${goal.objective} ${goal.asked}`) }))
      .sort((left, right) => right.match - left.match || right.goal.updatedAt - left.goal.updatedAt)
      .slice(0, goalIntakeChoiceLimit)
      .map(({ goal }) => goal);
  };
  const exactObjective = work => candidates().find(goal => sameCadence(goal, work) &&
    normalized(goal.asked) === normalized(work.asked) && normalized(goal.objective) === normalized(work.objective));
  const existingResult = goal => ({ started: false, reused: true, id: goal.id, status: goal.status,
    instruction: "Use this goal’s current status in your reply. Apply any explicit correction with goal_update." });
  function admit(work) {
    if (work.mode !== "save" && state.autonomy?.paused) return { error: "Autonomy is paused." };
    if (canStart?.() === false) return { error: "This request is no longer active." };
    const match = exactObjective(work);
    if (match) return existingResult(match);
  }

  function newGoal({ title, objective, notes }, asked) {
    const at = now();
    const using = inUse().slice(0, 4);
    return { id: randomUUID(), title, asked, objective, status: goalStatus.active, notes,
      steps: 0, failures: 0, createdAt: at, updatedAt: at, ...(using.length ? { skills: using } : {}) };
  }

  function saveGoal(goal) {
    mutate(target => goalsOf(target).push(structuredClone(goal)));
  }

  async function continueInBackground(request) {
    const parsed = continueGoalSchema.safeParse(request);
    if (!parsed.success) return { error: "The background continuation details were invalid." };
    const { title, objective, notes, ...handoff } = parsed.data;
    const existing = state.autonomy?.goals?.find(goal => goal.handoff?.sourceRow === handoff.sourceRow);
    if (existing) return { started: true, id: existing.id, final: "I already saved this as a background goal." };
    const found = candidates().find(goal => sameCadence(goal, {}) &&
      Boolean(goal.handoff?.browser) === Boolean(handoff.browser) &&
      (!handoff.browser || goal.handoff.browser.chatId === handoff.browser.chatId) &&
      normalized(goal.asked) === normalized(text));
    if (found?.status === goalStatus.saved) return { error: "That goal is saved for later. Use goal_update if Alex asked to start it." };
    if (found) return { started: true, reused: true, id: found.id, final: `I already have “${found.title}” saved.` };
    const blocked = admit({ objective, asked: text });
    if (blocked) return blocked;
    const original = ownerText();
    const asked = original.replace(/\s+/g, " ").trim();
    if (isExplicitGoalSave(original) || pauseInstruction.test(original)) return { error: "This request does not authorize a background start." };
    const titles = (handoff.checkpoint?.todos ?? []).map(todo => todo.title);
    if (!asked || asked.length > 600 || ![original, title, objective, notes, ...titles].every(durableTextIsSafe)) {
      return { error: "The original request or saved progress cannot be carried into a background goal." };
    }
    const open = intakeCandidates(original, { title, objective });
    if (!handoff.browser && open.length && judge) {
      const verdict = await judge(original, { title, objective }, open);
      if (verdict !== "new_work") return { error: "Check the existing goals and answer in the current conversation." };
      if (ownerText() !== original) return { error: "Read Alex’s latest message before starting work." };
      const changed = admit({ objective, asked });
      if (changed) return changed;
    }
    const goal = { ...newGoal({ title, objective, notes }, asked), handoff, budget: usualBudget };
    saveGoal(goal);
    return { started: true, id: goal.id, final: "I saved this as a background goal and will continue there." };
  }

  return { name: "goal_start", schema: goalStartSchema,
    description: "For explicit wide or parallel public research, set research with the independent named subjects and shared fields. Start commissioned work in the background, or save a goal for later without starting it. Use it only for work Alex commissioned that needs to continue beyond this reply. A waiting or blocked goal does not prevent starting different work. Call this tool before reporting a start or explaining why a new goal could not start. Answer questions and explore possibilities in chat. Check self_status if he may mean a goal that already exists. Use goal_update to correct that goal. A running goal ends this reply with your text and carries on. Use mode save when he expressly asks to set the goal aside. A saved goal only starts through goal_update. A running goal is given a number of steps to work with, texts him a short update every so often, and when its steps are used it is judged against the objective and carries on by itself if that is not met. Before you call this, be sure you know what finished looks like for a goal, or when to stop for a loop: if he has not said and it is not plain from what he asked, ask him that one thing first, in a short friendly line, and start when he answers. When you have just started something slow elsewhere and need to come back to it, start a goal for that with startAfterMinutes, or with waitFor so it is checked on a timer without using steps.",
    continueInBackground,
    run: async ({ title, objective, notes, text: reply, mode = "run", kind, everyMinutes, checkInEvery, startAfterMinutes, waitFor, research }) => {
      const asked = ownerText();
      const work = { mode, kind, everyMinutes, objective, asked: asked.replace(/\s+/gu, " ").trim().slice(0, 600) };
      if (![asked, title, objective, notes, reply].every(durableTextIsSafe)) {
        return { error: "The request or progress contains information that cannot be saved in a goal." };
      }
      let researchPlan;
      if (!research && mode === "run" && wideRequest.test(asked) && !deferredOrTentative.test(asked)) {
        return { error: "Use research with named independent public subjects and shared fields before starting this request." };
      }
      if (research) {
        if (!wideRequest.test(asked) || deferredOrTentative.test(asked) || !commissionedResearch(asked)) return { error: "Alex needs to request wide or parallel research for this mode." };
        if (!researchReady()) return { error: "Public research sources are unavailable. No research started." };
        try { researchPlan = normalizeResearchPlan(research); } catch { return { error: "Wide Research needs two or more distinct subjects and shared fields." }; }
        if (!researchPlan.items.every(({ label }) => mentionsResearchSubject(asked, label))) {
          return { error: "Use only the public subjects Alex explicitly named." };
        }
      }
      const open = intakeCandidates(asked, { title, objective });
      const verdict = await judge?.(asked, { title, objective, mode, kind, everyMinutes }, open);
      if (canStart?.() === false || ownerText() !== asked) {
        return { error: "This request changed while deciding what to do. Use Alex’s latest message." };
      }
      if (verdict?.startsWith("existing_")) {
        const match = open[Number(verdict.slice("existing_".length)) - 1];
        const current = candidates().find(goal => goal.id === match?.id && goal.revision === match.revision);
        if (current) return existingResult(current);
        return { error: "The referenced work changed. Check self_status before answering." };
      }
      if (mode === "save") {
        if (verdict !== "save_for_later" && (verdict || !isExplicitGoalSave(asked) ||
            !asked.toLowerCase().includes(title.toLowerCase()))) {
          return { error: "Saving a goal for later needs an explicit request to save this work without starting it." };
        }
        const blocked = admit(work);
        if (blocked) return blocked;
        const goal = { ...newGoal({ title, objective, notes }, work.asked), status: goalStatus.saved,
          ...(kind === goalKind.loop ? { kind, everyMinutes } : {}), ...(checkInEvery ? { checkInEvery } : {}) };
        saveGoal(goal);
        return { started: false, saved: true, id: goal.id, status: goal.status,
          final: `Saved “${goal.title}” for later. I’ll wait for you to tell me to start.` };
      }
      if (verdict === "save_for_later" || isExplicitGoalSave(asked) || (verdict !== "new_work" && pauseInstruction.test(asked))) {
        return { error: "Alex asked to leave this work for later. Use mode save if he asked to record a goal." };
      }
      if (verdict === "discussion") return { error: "No running goal was requested. Respond in the current conversation." };
      if (verdict === "clarify" || (verdict !== "new_work" &&
          (!(researchPlan ? commissionedResearch(asked) : directAssignment.test(asked.trim()) || isExplicitNewGoal(asked)) || deferredOrTentative.test(asked) ||
            (kind === goalKind.loop && !recurringRequest.test(asked))))) {
        return { error: "A running goal was not confirmed. Answer what you can and ask one focused question if a decision is needed." };
      }
      const blocked = admit(work);
      if (blocked) return blocked;
      const base = newGoal({ title, objective, notes }, work.asked);
      const goal = { ...base,
        ...(researchPlan ? { research: researchPlan, notes: `Verified 0 of ${researchPlan.items.length} items.` } : {}),
        ...(kind === goalKind.loop ? { kind, everyMinutes } : {}), ...(checkInEvery ? { checkInEvery } : {}),
        ...(waitFor ? { waitFor: beginWait(waitFor) } : {}),
        ...(waitFor || startAfterMinutes ? { resumeAt: base.createdAt + (waitFor?.everyMinutes ?? startAfterMinutes) * 60_000 } : {}) };
      goal.budget = researchPlan ? usualBudget : await assignBudget(goal);
      if (ownerText() !== asked) return { error: "Alex added a message while starting this goal. Read his latest text first." };
      const changed = admit(work);
      if (changed) return changed;
      saveGoal(goal);
      return { started: true, id: goal.id, final: researchPlan ? `I’ve started research on ${researchPlan.items.length} subjects. I’ll send the findings and any gaps when it finishes.` : reply };
    } };
}
