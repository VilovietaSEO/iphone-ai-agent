import { z } from "zod";
import { goalAttachmentSchema } from "./goal.mjs";
import { goalWaitRequestSchema } from "./goal-wait.mjs";

export const stepVerdict = Object.freeze({ continue: "continue", done: "done", blocked: "blocked" });

export const goalStepReportSchema = z.strictObject({
  status: z.enum(Object.values(stepVerdict)),
  notes: z.string().trim().min(1).max(3000).describe("Exactly where the work stands after this step."),
  text: z.string().trim().min(1).max(900).optional().describe("For done: the text Alex gets with the result. For blocked: the one question only he can answer."),
  update: z.string().trim().min(1).max(700).optional().describe("For continue: a short text Alex gets now while you carry on. Give it when this step asks for one, and at any step for something he should know straight away, such as a thing you cannot do without him that does not stop the rest. Plain words about what you found or built, where he can see it and what comes next. No step counts, file sizes, version numbers or tool names. Leave it out when there is nothing he needs to hear."),
  resumeAfterMinutes: z.number().int().min(1).max(10_080).optional().describe("For continue: how long to wait before the next step. Leave it out to carry straight on. Use it when the next step is only worth doing later, such as tomorrow when there will be something new."),
  waitFor: goalWaitRequestSchema.optional(),
  attachWorkFile: z.preprocess(value => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const attachment = { ...value };
    if (typeof attachment.title === "string") attachment.title = attachment.title.trim();
    if (typeof attachment.startAt === "string") attachment.startAt = attachment.startAt.trim();
    return attachment;
  }, goalAttachmentSchema).optional()
    .describe("For done, when the work file is the deliverable: send it as a document with this title."),
}).refine(value => value.status === stepVerdict.continue || value.text, "Done and blocked need a text for Alex.");

const owesUpdate = report => report.status !== stepVerdict.continue || report.update;
const finishes = report => report.status !== stepVerdict.continue;

export function stepReportSchema({ updateRequired = false, mustFinish = false } = {}) {
  if (mustFinish) return goalStepReportSchema.refine(finishes, "This is the last step. Finish with done or blocked.");
  if (updateRequired) return goalStepReportSchema.refine(owesUpdate, "This step needs an update for Alex. Give it in update.");
  return goalStepReportSchema;
}
