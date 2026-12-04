import { z } from "zod";
import { durableKind } from "./durable-memory-schema.mjs";

export const createRecallTool = ({ store }) => ({
  name: "memory_recall",
  readOnly: true,
  schema: z.strictObject({
    query: z.string().trim().min(2).max(200),
    kind: z.enum(durableKind).optional(),
    since: z.union([z.iso.date(), z.iso.datetime({ offset: true })]).optional(),
    includeSuperseded: z.boolean().optional(),
  }),
  description: "Search your durable memory of Alex: facts, preferences, commitments, decisions and people distilled from your whole conversation, including old chats that have left your view. Returns up to eight matches, each with a date and the turns it came from; open those turns with conversation_open for the exact words.",
  run({ since, ...options }) {
    const matches = store.search({ ...options, ...(since ? { since: Date.parse(since) } : {}) });
    if (!matches.length) return { matches, note: "Nothing in durable memory matches." };
    store.markRecalled(matches.map(match => match.id));
    return { matches };
  },
});
