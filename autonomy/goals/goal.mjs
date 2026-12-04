import { z } from "zod";
import { goalWaitSchema } from "./goal-wait.mjs";
import { stepFailureSchema } from "./step-failure.mjs";

const at = z.number().int().nonnegative();
const text = max => z.string().max(max);

export const goalStatus = Object.freeze({ active: "active", blocked: "blocked", ready: "ready", done: "done", cancelled: "cancelled" });
export const goalOutcome = Object.freeze({ completed: "completed", needsInput: "needs_input", exhausted: "exhausted", failed: "failed" });
export const goalDelivery = Object.freeze({ pending: "pending", attempted: "attempted", accepted: "accepted", unknown: "unknown" });
export const goalOrigin = Object.freeze({ inferred: "inferred" });
export const goalKind = Object.freeze({ goal: "goal", loop: "loop" });
export const goalBudgets = Object.freeze([24, 48, 64, 88, 112, 136]);
export const wrapUpKind = Object.freeze({ sendWhatExists: "send_what_exists", askHim: "ask_him" });

export const goalHandoffReadTools = Object.freeze([
  "todo_list", "search_serp", "search_serp_status", "extract_url", "extract_url_status", "artifact_read", "report_artifact_read",
]);
export const goalHandoffTodoLimit = 10;
export const goalHandoffSchema = z.strictObject({
  sourceRow: z.int().positive(),
  completedReads: z.array(z.enum(goalHandoffReadTools)).max(5).optional(),
  checkpoint: z.strictObject({
    todos: z.array(z.strictObject({ id: z.uuid(), title: z.string().trim().min(1).max(150) })).max(goalHandoffTodoLimit),
    partial: z.boolean(),
  }).optional(),
});

export const goalAttachmentSchema = z.strictObject({
  title: z.string().min(1).max(100),
  format: z.enum(["pdf", "docx"]),
  startAt: z.string().min(3).max(120).optional()
    .describe("Send the work file only from the last place this exact text appears, for example the heading that opens the finished document after your working notes."),
});

export const goalSchema = z.strictObject({
  id: z.uuid(), title: text(80), asked: text(600), objective: text(600),
  status: z.enum(Object.values(goalStatus)),
  notes: text(3000), steps: z.number().int().nonnegative(), failures: z.number().int().nonnegative(),
  createdAt: at, updatedAt: at,
  text: text(900).optional(),
  attach: goalAttachmentSchema.optional(),
  waiting: z.boolean().optional(),
  executionOutcome: z.enum(Object.values(goalOutcome)).optional(),
  deliveryOutcome: z.enum(Object.values(goalDelivery)).optional(),
  skills: z.array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64)).max(4).optional(),
  origin: z.enum(Object.values(goalOrigin)).optional(),
  kind: z.enum(Object.values(goalKind)).optional(),
  everyMinutes: z.number().int().min(5).max(10_080).optional(),
  budget: z.number().int().refine(steps => goalBudgets.includes(steps)).optional(),
  budgetFrom: z.number().int().nonnegative().optional(),
  checkInEvery: z.number().int().min(4).max(96).optional(),
  toldAtStep: z.number().int().nonnegative().optional(),
  update: text(900).optional(),
  resumeAt: at.optional(),
  waitFor: goalWaitSchema.optional(),
  trail: z.array(stepFailureSchema).max(12).optional(),
  recoveries: z.number().int().nonnegative().optional(),
  wrapUp: z.enum(Object.values(wrapUpKind)).optional(),
  handoff: goalHandoffSchema.optional(),
});

export const goalReady = goal => goal.status === goalStatus.ready
  && (goal.deliveryOutcome === undefined || goal.deliveryOutcome === goalDelivery.pending);
export const openGoals = state => (state.autonomy?.goals ?? [])
  .filter(goal => goal.status === goalStatus.active || goal.status === goalStatus.blocked || goal.status === goalStatus.ready);
export const askedFor = goal => goal.origin !== goalOrigin.inferred;
export const runningGoals = state => (state.autonomy?.goals ?? []).filter(goal => goal.status === goalStatus.active);
