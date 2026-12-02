import { historyPair } from "../compaction.mjs";

export const checkpointSections = ["Decisions", "Corrections and constraints", "Open work", "Commitments"];
export const checkpointHeading = "## ";
export const checkpointSourceIds = line => [...line.matchAll(/\[t(\d+)\]/g)].map(match => Number(match[1]));
const credentialFree = value => historyPair(0, value, "").user === value;

export const checkpointCap = 12_000;

export function validateCheckpoint(markdown, { ids, required = [], cap = checkpointCap }) {
  if (typeof markdown !== "string" || !markdown.trim()) return "The checkpoint is empty.";
  if (markdown.length > cap) return `The checkpoint is over ${cap} characters. Shorten it.`;
  if (!credentialFree(markdown)) return "The checkpoint holds a credential or sign-in link. Remove it.";
  const lines = markdown.split("\n").map(line => line.trimEnd()).filter(line => line.trim());
  const found = lines.filter(line => line.startsWith(checkpointHeading)).map(line => line.slice(checkpointHeading.length).trim());
  if (found.length !== checkpointSections.length || found.some((name, index) => name !== checkpointSections[index])) {
    return `Use exactly these sections in this order: ${checkpointSections.join(", ")}.`;
  }
  const seen = new Set();
  for (const line of lines) {
    if (line.startsWith(checkpointHeading)) continue;
    if (!line.startsWith("- ")) return "Use only the four headings and bullet lines.";
    const sources = checkpointSourceIds(line);
    if (!sources.length || !/(?:\[t\d+\])+$/.test(line)) return "End every bullet with the id of its turn, like [t41].";
    const unknown = sources.find(id => !ids.has(id));
    if (unknown !== undefined) return `[t${unknown}] is not an id you were given.`;
    for (const id of sources) seen.add(id);
  }
  const dropped = required.find(group => !group.some(id => seen.has(id)));
  return dropped ? `A commitment from the prior checkpoint was dropped. Keep it, or record how it ended, with [t${dropped[0]}].` : null;
}

export function checkpointBullets(markdown, name) {
  const lines = (markdown ?? "").split("\n");
  const start = lines.findIndex(line => line.trim() === checkpointHeading + name);
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(line => line.startsWith(checkpointHeading));
  return (end < 0 ? rest : rest.slice(0, end)).map(line => line.trim()).filter(line => line.startsWith("- "));
}

export function recoverCheckpoint(plan) {
  const kept = name => checkpointBullets(plan.prior, name).map(line => line.length > 320 ? `${line.slice(0, 280).trimEnd()}… ${line.match(/(?:\[t\d+\])+$/)?.[0] ?? ""}` : line).slice(-15);
  const last = plan.turns.at(-1).seq;
  const asked = plan.turns.slice(-8).filter(turn => turn.user.trim()).map(turn =>
    `- Alex said: ${turn.user.replace(/\s+/g, " ").replace(/[\[\]]/g, "").slice(0, 200)} [t${turn.seq}]`);
  return [
    `${checkpointHeading}${checkpointSections[0]}`, ...kept(checkpointSections[0]),
    `${checkpointHeading}${checkpointSections[1]}`, ...kept(checkpointSections[1]),
    `- This checkpoint has reduced detail because the full summary could not be verified. Older turns are in the archive. [t${last}]`,
    `${checkpointHeading}${checkpointSections[2]}`, ...kept(checkpointSections[2]), ...asked,
    `${checkpointHeading}${checkpointSections[3]}`, ...kept(checkpointSections[3]),
  ].join("\n") + "\n";
}
