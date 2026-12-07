import { z } from "zod";
import { goalDelivery } from "../autonomy/goals/goal.mjs";

export const workKind = Object.freeze({ goal: "goal", loop: "loop", schedule: "schedule", reply: "reply", promise: "promise", todo: "todo" });
export const workStatus = Object.freeze({
  running: "running", resting: "resting", checking: "checking", waitingOnOwner: "waiting_on_owner", finishing: "finishing",
  scheduled: "scheduled", saved: "saved_for_later", open: "open",
});

export const ongoingWorkSchema = z.strictObject({
  kind: z.enum(Object.values(workKind)),
  id: z.string().min(1).max(80),
  title: z.string().min(1).max(160),
  status: z.enum(Object.values(workStatus)),
  startedAt: z.number().int().nonnegative().optional(),
  step: z.strictObject({ n: z.number().int().nonnegative(), of: z.number().int().positive() }).optional(),
  last: z.string().max(200).optional(),
  next: z.string().max(200).optional(),
  delivery: z.enum(Object.values(goalDelivery)).optional(),
  nextAt: z.number().int().nonnegative().optional(),
});
