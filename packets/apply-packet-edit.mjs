import { normalizePacketLine } from "./normalize-packet-line.mjs";

export function applyEdit(content, { action, section, line, match }, cap) {
  const lines = content.replace(/\s+$/, "").split("\n");
  const entry = line === undefined ? undefined : "- " + normalizePacketLine(line).replace(/^[-*]\s+/, "");
  if (action === "add") {
    if (!entry || !section) return { error: "Give a section and a line." };
    if (lines.some(item => normalizePacketLine(item).toLowerCase() === entry.toLowerCase())) return { unchanged: true };
    const heading = "## " + normalizePacketLine(section).replace(/^#+\s*/, "").slice(0, 60);
    let at = lines.findIndex(item => normalizePacketLine(item).toLowerCase() === heading.toLowerCase());
    if (at < 0) {
      lines.push("", heading);
      at = lines.length - 1;
    }
    let end = at + 1;
    while (end < lines.length && !/^#{1,2}\s/.test(lines[end])) end++;
    while (end > at + 1 && !lines[end - 1].trim()) end--;
    lines.splice(end, 0, entry);
    return bounded(lines, cap, { after: entry });
  }
  const needle = normalizePacketLine(match ?? "").toLowerCase();
  if (needle.length < 4) return { error: "Give the exact existing text to match." };
  const hits = lines.flatMap((item, index) => !/^#/.test(item) && normalizePacketLine(item).toLowerCase().includes(needle) ? [index] : []);
  if (hits.length !== 1) {
    return { error: hits.length ? "That text matches more than one line. Quote more of it." : "No line matches that text." };
  }
  const before = lines[hits[0]];
  if (action === "replace") {
    if (!entry) return { error: "Give the replacement line." };
    if (normalizePacketLine(before) === entry) return { unchanged: true };
    lines[hits[0]] = entry;
    return bounded(lines, cap, { before, after: entry });
  }
  lines.splice(hits[0], 1);
  return bounded(lines, cap, { before });
}

function bounded(lines, cap, change) {
  const content = lines.join("\n") + "\n";
  if (Buffer.byteLength(content) > cap) return { error: "That note is full. Merge or remove a line first." };
  return { content, ...change };
}
