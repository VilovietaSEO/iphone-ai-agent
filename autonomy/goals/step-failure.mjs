import { z } from "zod";
import { credentialFree } from "../../packets/check-packet-usable.mjs";

export const failureReason = Object.freeze({ timedOut: "timed_out", stepError: "step_error", noReport: "no_report", waitExpired: "wait_expired" });

export const stepFailureSchema = z.strictObject({
  at: z.number().int().nonnegative(),
  step: z.number().int().nonnegative(),
  reason: z.enum(Object.values(failureReason)),
  detail: z.string().max(200).optional(),
});

const inPlainWords = {
  [failureReason.timedOut]: "the step ran out of time",
  [failureReason.stepError]: "the step hit an error",
  [failureReason.noReport]: "the step ended without reporting",
  [failureReason.waitExpired]: "what it was waiting for never happened",
};

export const describeFailure = failure => inPlainWords[failure.reason] + (failure.detail ? ` (${failure.detail})` : "");

export function classifyStepFailure(error) {
  if (!error) return { reason: failureReason.noReport };
  const said = String(error.message ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  return {
    reason: error.name === "TimeoutError" || error.name === "AbortError" ? failureReason.timedOut : failureReason.stepError,
    ...(said && credentialFree(said) ? { detail: said } : {}),
  };
}

export function recordFailure(goal, failure, at) {
  goal.trail = [...(goal.trail ?? []), { at, step: goal.steps, ...failure }].slice(-12);
}
