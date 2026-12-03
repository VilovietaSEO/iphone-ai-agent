import { describeExchange } from "./describe-exchange.mjs";

const fillerWords = new Set("the and for with that this from what who how does are you your can not have has was were which when where why into about them they their our its also than then again".split(" "));
const weight = { title: 3, summary: 2, body: 1 };

export const searchWords = query => [...new Set(String(query).toLowerCase().split(/[^\p{L}\p{N}]+/u)
  .filter(word => word.length > 2 && !fillerWords.has(word)))].slice(0, 8);

function around(text, word) {
  const flat = text.replace(/\s+/g, " ");
  const at = Math.max(0, flat.toLowerCase().indexOf(word) - 90);
  return `${at ? "…" : ""}${flat.slice(at, at + 220)}${flat.length > at + 220 ? "…" : ""}`;
}

export function findExchanges(transcriptTurns, query, limit = 8) {
  const words = searchWords(query);
  if (!words.length) return [];
  const needed = Math.ceil(words.length / 2);
  return transcriptTurns.map(transcriptTurn => {
    const entry = describeExchange(transcriptTurn);
    const fields = { title: entry.title.toLowerCase(), summary: entry.summary.toLowerCase(),
      body: `${transcriptTurn.user}\n${transcriptTurn.assistant}`.toLowerCase() };
    const hits = words.filter(word => Object.values(fields).some(field => field.includes(word)));
    const score = words.reduce((sum, word) => sum + (["title", "summary", "body"].map(name => fields[name].includes(word) ? weight[name] : 0).find(Boolean) ?? 0), 0);
    const unseen = words.find(word => hits.includes(word) && !fields.title.includes(word) && !fields.summary.includes(word));
    return { transcriptTurn, entry, hits: hits.length, score, unseen };
  }).filter(item => item.hits >= needed)
    .sort((a, b) => b.score - a.score || b.transcriptTurn.seq - a.transcriptTurn.seq)
    .slice(0, limit)
    .map(({ transcriptTurn, entry, unseen }) => (unseen
      ? { ...entry, inside: around(`${transcriptTurn.user} ${transcriptTurn.assistant}`, unseen) } : entry));
}
