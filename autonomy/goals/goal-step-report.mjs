import { z } from "zod";
import { goalAttachmentSchema } from "./goal.mjs";

export const stepVerdict = Object.freeze({ continue: "continue", done: "done", blocked: "blocked" });

export const goalStepReportSchema = z.strictObject({
  status: z.enum(Object.values(stepVerdict)),
  notes: z.string().trim().min(1).max(3000).describe("Exactly where the work stands after this step."),
  text: z.string().trim().min(1).max(900).optional().describe("For done: the text Alex gets with the result. For blocked: the one question only he can answer."),
  attachWorkFile: z.preprocess(value => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const attachment = { ...value };
    if (typeof attachment.title === "string") attachment.title = attachment.title.trim();
    if (typeof attachment.startAt === "string") attachment.startAt = attachment.startAt.trim();
    return attachment;
  }, goalAttachmentSchema).optional()
    .describe("For done, when the work file is the deliverable: send it as a document with this title."),
}).refine(value => value.status === stepVerdict.continue || value.text, "Done and blocked need a text for Alex.");
