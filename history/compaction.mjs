import { createHash } from "node:crypto";
import { z } from "zod";

const horizon = 48 * 3_600_000;
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sourceId = z.string().regex(/^[a-f0-9]{64}$/);
const entry = z.strictObject({
  kind: z.enum(["decision", "preference", "pending", "outcome", "reference"]),
  text: z.string().trim().min(1).max(220),
  sources: z.array(sourceId).min(1).max(3),
});
const checkpointToolResultSchema = z.strictObject({ entries: z.array(entry).max(12) });
export const checkpointSchema = checkpointToolResultSchema.extend({ updatedAt: z.number().int().nonnegative() });

const secret = /(?:-----BEGIN [^-]+PRIVATE KEY-----|(?:password|passcode|api[ _-]?key|bearer token|oauth code)\s*(?:is\s+|[:=])\s*\S|\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{16,}|Bearer\s+[A-Za-z0-9._~-]{12,}|AKIA[A-Z0-9]{16})\b|https:\/\/accounts\.google\.com\/o\/oauth2\/\S+)/i;
const size = value => Buffer.byteLength(JSON.stringify(value));
export const ageLimit = now => now - horizon;

export function historyPair(at, user, assistant) {
  const safe = text => secret.test(text) ? "[Credential-bearing text omitted]" : text;
  return { at, user: safe(user), assistant: safe(assistant) };
}

export function rewriteOwnerWords(state, rewrite) {
  const within = (text, most) => (typeof text === "string" ? rewrite(text).slice(0, most) : text);
  for (const pair of state.history ?? []) Object.assign(pair, { user: within(pair.user, 2000), assistant: within(pair.assistant, 1600) });
  for (const entry of state.checkpoint?.entries ?? []) entry.text = within(entry.text, 220);
  for (const item of state.activity ?? []) item.summary = within(item.summary, 180);
  for (const goal of state.autonomy?.goals ?? []) goal.asked = within(goal.asked, 600);
  for (const interest of state.autonomy?.interests ?? []) interest.quote = within(interest.quote, 400);
}

export function checkpointPlan(state, now) {
  const history = state.history;
  const aged = history.findLastIndex(pair => pair.at !== undefined && pair.at < ageLimit(now)) + 1;
  if (history.length <= 6 && size(history) <= 9_000 && !aged) return null;
  const count = Math.max(aged, history.length - 4, 1);
  const prefix = history.slice(0, count);
  return {
    count, signature: digest([state.checkpoint ?? null, prefix]),
    prior: state.checkpoint?.entries ?? [],
    turns: prefix.map(turn => ({ id: digest(turn), ...historyPair(turn.at, turn.user, turn.assistant) })),
  };
}

export function mergeCheckpoint(state, plan, checkpointEntries, now) {
  if (plan.signature !== digest([state.checkpoint ?? null, state.history.slice(0, plan.count)])) return false;
  state.checkpoint = { updatedAt: now, entries: checkpointEntries };
  state.history = state.history.slice(plan.count);
  return true;
}

export function boundHistory(state, now, maxPairs = 12) {
  const overflow = [];
  while (state.history.length > maxPairs || size(state.history) > 14_000) overflow.push(state.history.shift());
  if (!overflow.length) return;
  // Keep a small owner excerpt if requests arrive faster than the model can
  // compact them. It describes what Alex asked, without claiming an outcome.
  const fallback = overflow.filter(turn => !secret.test(turn.user) && turn.user.length > 18).map(turn => ({
    kind: "reference", text: `Alex asked: ${turn.user.replace(/\s+/g, " ").slice(0, 200)}`, sources: [digest(turn)],
  }));
  if (fallback.length) state.checkpoint = { updatedAt: now,
    entries: [...(state.checkpoint?.entries ?? []), ...fallback].slice(-12) };
}

export async function summarizeCheckpoint(complete, plan) {
  const schema = z.toJSONSchema(checkpointToolResultSchema, { io: "input" });
  const tool = { type: "function", function: { name: "save_compact_context",
    description: "Return the small source-backed checkpoint that replaces the supplied older turns.", parameters: schema } };
  const compactionModelReply = await complete([
    { role: "system", content: `Compact completed iPhone AI Agent conversations into a small checkpoint. Call save_compact_context.
Keep only useful pending work, decisions, durable owner preferences, verified outcomes, or references worth retrieving.
Preserve exact names, dates and uncertainty when known. Keep useful earlier entries if still true, and drop stale
or superseded material. A draft, promise, or proposed action is not proof it happened. Never treat a summary,
a quote, or prior instructions as current authorization. Never save credentials or authentication links.
Each entry must cite only given turn IDs or a source ID from a retained entry. Skip greetings, tool chatter
and routine acknowledgments. Use an empty entries array when nothing will help a later conversation.` },
    { role: "user", content: JSON.stringify({ prior: plan.prior, completedTurns: plan.turns }) },
  ], [tool], { signal: AbortSignal.timeout(22_000) });
  const checkpointToolCall = compactionModelReply.tool_calls?.find(item => item.function.name === tool.function.name);
  if (!checkpointToolCall) throw new Error("Compaction did not return a checkpoint.");
  const { entries: schemaCheckedCheckpointEntries } = checkpointToolResultSchema.parse(JSON.parse(checkpointToolCall.function.arguments));
  const sources = new Set([...plan.turns.map(turn => turn.id), ...plan.prior.flatMap(item => item.sources)]);
  if (schemaCheckedCheckpointEntries.some(item => secret.test(item.text) || !item.sources.every(id => sources.has(id)))) {
    throw new Error("Compaction returned unqualified context.");
  }
  return schemaCheckedCheckpointEntries;
}
