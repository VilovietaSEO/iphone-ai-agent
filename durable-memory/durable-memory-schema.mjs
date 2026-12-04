import { z } from "zod";

export const durableKind = Object.freeze({ fact: "fact", preference: "preference", commitment: "commitment", decision: "decision", relationship: "relationship" });
export const durableStatus = Object.freeze({ current: "current", superseded: "superseded", done: "done" });
export const durableSource = Object.freeze({ chat: "chat", packet: "packet" });

const id = z.int().positive();
const fact = z.string().trim().min(3).max(300).regex(/^[^\r\n]+$/);
const kind = z.enum(durableKind);
const quote = z.string().trim().min(3).max(1200);
export const durableFactSchema = z.strictObject({
  id, fact, kind, status: z.enum(durableStatus), source: z.enum(durableSource), quote: quote.nullable(),
  firstTurn: id.nullable(), lastTurn: id.nullable(), observedAt: z.int().nonnegative().max(8_640_000_000_000_000),
  supersedes: id.nullable(),
});
export const distilledFactsSchema = z.strictObject({
  facts: z.array(z.strictObject({ fact, kind, quote, firstTurn: id, lastTurn: id, supersedes: fact.optional() })).max(12),
});
