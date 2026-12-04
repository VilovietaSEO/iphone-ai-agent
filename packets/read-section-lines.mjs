import { normalizePacketLine } from "./normalize-packet-line.mjs";

export function sectionLines(content, section) {
  const lines = content.split("\n");
  const at = lines.findIndex(line => normalizePacketLine(line).toLowerCase() === `## ${section}`.toLowerCase());
  if (at < 0) return [];
  const rest = lines.slice(at + 1);
  const end = rest.findIndex(line => /^#{1,2}\s/.test(line));
  return (end < 0 ? rest : rest.slice(0, end)).filter(line => line.trim().startsWith("- "));
}
