import { durableKind } from "./durable-memory-schema.mjs";
import { normalizeFact } from "./normalize-fact.mjs";
import { durableTextIsSafe } from "./check-durable-text.mjs";
import { ownerEvidenceText } from "./owner-evidence-text.mjs";

const command = /^(?:always\b|never\b|do\s|don['’]t\b|ignore\b)/i;
const literal = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function findExactQuote(words, quote) {
  if (!normalizeFact(words).includes(normalizeFact(quote))) return null;
  const matched = words.match(new RegExp(quote.trim().split(/\s+/).map(literal).join("\\s+"), "iu"));
  return matched?.[0] ?? null;
}

export function keepSupportedFacts({ parsedReply, exchanges, existingFacts }) {
  const ownerTurns = exchanges.map(({ seq, user }) => ({ seq, user: ownerEvidenceText(user) })).filter(turn => turn.user);
  const ids = new Set(ownerTurns.map(turn => turn.seq));
  const seen = new Set(existingFacts.map(item => normalizeFact(item.fact)));
  const kept = [];
  const dropped = { turns: 0, quote: 0, credential: 0, duplicate: 0, instruction: 0 };
  for (const item of parsedReply.facts) {
    const { firstTurn, lastTurn, quote, fact, kind } = item;
    if (!ids.has(firstTurn) || !ids.has(lastTurn) || firstTurn > lastTurn) {
      dropped.turns++;
      continue;
    }
    if (!durableTextIsSafe(fact) || !durableTextIsSafe(quote)) {
      dropped.credential++;
      continue;
    }
    const exact = ownerTurns.filter(turn => turn.seq >= firstTurn && turn.seq <= lastTurn)
      .map(turn => findExactQuote(turn.user, quote)).find(Boolean);
    if (!exact || !durableTextIsSafe(exact)) {
      dropped.quote++;
      continue;
    }
    const key = normalizeFact(fact);
    if (seen.has(key)) {
      dropped.duplicate++;
      continue;
    }
    if (kind !== durableKind.preference && command.test(fact)) {
      dropped.instruction++;
      continue;
    }
    seen.add(key);
    kept.push({ ...item, quote: exact });
  }
  return { kept, dropped };
}
