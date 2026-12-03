import { z } from "zod";

export const waitVerdict = Object.freeze({ happened: "happened", notYet: "not_yet", failed: "failed", unknown: "unknown" });

export const goalWaitRequestSchema = z.strictObject({
  what: z.string().trim().min(10).max(300).describe("What you are waiting for, in plain words, such as: the site audit started at noon has finished."),
  tool: z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/).describe("The read-only tool that shows whether it has happened, such as the status tool for the job you started."),
  arguments: z.record(z.string(), z.unknown()).refine(value => JSON.stringify(value).length <= 1000, "Keep the arguments under 1,000 characters.")
    .describe("The arguments for that tool, such as the job's ID."),
  everyMinutes: z.number().int().min(1).max(1440).describe("How many minutes between checks."),
}).describe("Wait for something without using steps. The tool is called on a timer and the result is judged; you are woken only when it has happened or failed.");

export const goalWaitSchema = goalWaitRequestSchema.extend({ tries: z.number().int().nonnegative() });

export const beginWait = request => ({ ...request, tries: 0 });
