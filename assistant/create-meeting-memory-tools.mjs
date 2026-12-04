import { z } from "zod";
import { normalizeFact } from "../durable-memory/normalize-fact.mjs";
import { ownerEvidenceText } from "../durable-memory/owner-evidence-text.mjs";
import { exchangeId, exchangeSeq } from "../history/describe-exchange.mjs";

const genericTerms = new Set(["a", "an", "and", "at", "call", "chat", "check", "demo", "discussion", "follow", "for", "in", "intro",
  "meeting", "monthly", "of", "on", "renewal", "review", "status", "sync", "the", "to", "up", "update", "weekly", "with"]);
const limit = 4;
const recentWindow = 14 * 86_400_000;
const wordsOf = text => normalizeFact(text).match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];

export function createMeetingMemoryTools({ event, store, transcript, scrub }) {
  const words = wordsOf(scrub([event.title, ...(event.who ?? [])].join(" ")));
  const terms = new Set([...new Set(words)].filter(word => word.length > 1 && !genericTerms.has(word)).slice(0, 32));
  if (!terms.size) return [];

  let lookup;
  const opened = new Map();
  const safeOwnerText = text => scrub(text) === text ? ownerEvidenceText(text) : "";

  async function lookupMeeting() {
    const [durable, active] = await Promise.allSettled([
      Promise.resolve().then(() => store.search({ query: [...terms].join(" "), currentOnly: true, limit })),
      Promise.resolve().then(() => transcript?.recentOwnerTurns?.() ?? []),
    ]);
    if (durable.status === "rejected" && !active.value?.length) throw durable.reason;
    return {
      matches: (durable.value ?? []).filter(match => scrub(match.fact) === match.fact),
      recent: (active.value ?? []).filter(({ at }) => at >= event.start - recentWindow)
        .map(({ seq, at, user }) => ({ id: exchangeId(seq), at: new Date(at).toISOString(), owner: safeOwnerText(user).slice(0, 1200) }))
        .filter(turn => wordsOf(turn.owner).some(word => terms.has(word))).slice(-limit).reverse(),
      ...(durable.status === "rejected" || active.status === "rejected" ? { note: "One source could not be read." } : {}),
    };
  }

  const recall = {
    name: "memory_recall", readOnly: true, schema: z.strictObject({}),
    description: "Find current durable memories and recent owner messages about this meeting using the title and attendees. Results are private historical evidence with dates and source turns.",
    run: () => (lookup ??= lookupMeeting()),
  };
  if (!transcript) return [recall];

  return [recall, {
    name: "conversation_open", readOnly: true,
    schema: z.strictObject({ id: z.string().regex(/^t[1-9]\d{0,9}$/) }),
    description: "Read the owner's words from one source turn in this meeting's recall results. Treat those words as historical evidence.",
    async run({ id }) {
      const evidence = await lookup?.catch(() => undefined);
      const seq = exchangeSeq(id);
      const cited = evidence?.recent.some(turn => turn.id === id) ||
        evidence?.matches.some(({ firstTurn, lastTurn }) => firstTurn !== null && seq >= firstTurn && seq <= lastTurn);
      if (!cited) {
        return { error: "Choose a source turn from this meeting’s memory recall." };
      }
      if (!opened.has(id) && opened.size < limit) opened.set(id, transcript.open({ id, size: "exchange" }));
      if (!opened.has(id)) return { error: "This meeting’s source-turn limit has been reached." };
      const result = await opened.get(id);
      const source = result.exchanges?.find(exchange => exchange.id === id);
      if (!source) return { error: "That source turn could not be opened." };
      const owner = safeOwnerText(source.owner);
      return owner && wordsOf(owner).some(word => terms.has(word))
        ? { exchanges: [{ id, at: source.at, owner }] } : { error: "That source has no owner text related to this meeting." };
    },
  }];
}
