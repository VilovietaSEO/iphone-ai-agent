import { historyPair } from "./compaction.mjs";
import { contextPacketSpecs } from "./packets/packet-registry.mjs";

export { contextPacketSpecs, observedSection, editablePacketNames, ruleSections, learnedSection } from "./packets/packet-registry.mjs";

const lastDateMs = 8_640_000_000_000_000;
// JSON.parse produces plain objects for JSON records.
const jsonRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

export const saidSections = { tell_me: "Tell me about", never_tell_me: "Never tell me about", when: "When", how: "How" };
export function sectionLines(content, section) {
  const lines = content.split("\n");
  const at = lines.findIndex(line => norm(line).toLowerCase() === `## ${section}`.toLowerCase());
  if (at < 0) return [];
  const rest = lines.slice(at + 1);
  const end = rest.findIndex(line => /^#{1,2}\s/.test(line));
  return (end < 0 ? rest : rest.slice(0, end)).filter(line => line.trim().startsWith("- "));
}

const norm = value => value.replace(/\s+/g, " ").trim();

export const credentialFree = value => historyPair(0, value, "").user === value;
export const authorized = (note, actor, action) => contextPacketSpecs[note]?.editors[actor]?.includes(action) ?? false;

export function lintLine(line) {
  if (typeof line !== "string" || /[\r\n]/.test(line)) return "Use one line.";
  const value = norm(line);
  if (value.length < 3 || value.length > 280) return "Keep the line between 3 and 280 characters.";
  if (!credentialFree(value)) return "Leave credentials and sign-in links out of notes.";
  return null;
}

export function applyEdit(content, { action, section, line, match }, cap) {
  const lines = content.replace(/\s+$/, "").split("\n");
  const entry = line === undefined ? undefined : "- " + norm(line).replace(/^[-*]\s+/, "");
  if (action === "add") {
    if (!entry || !section) return { error: "Give a section and a line." };
    if (lines.some(item => norm(item).toLowerCase() === entry.toLowerCase())) return { unchanged: true };
    const heading = "## " + norm(section).replace(/^#+\s*/, "").slice(0, 60);
    let at = lines.findIndex(item => norm(item).toLowerCase() === heading.toLowerCase());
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
  const needle = norm(match ?? "").toLowerCase();
  if (needle.length < 4) return { error: "Give the exact existing text to match." };
  const hits = lines.flatMap((item, index) => !/^#/.test(item) && norm(item).toLowerCase().includes(needle) ? [index] : []);
  if (hits.length !== 1) {
    return { error: hits.length ? "That text matches more than one line. Quote more of it." : "No line matches that text." };
  }
  const before = lines[hits[0]];
  if (action === "replace") {
    if (!entry) return { error: "Give the replacement line." };
    if (norm(before) === entry) return { unchanged: true };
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

export function usable(name, content) {
  return typeof content === "string" && content.trim().length > 0 &&
    Buffer.byteLength(content) <= contextPacketSpecs[name].cap && credentialFree(content);
}

export function createPacketStore(mcp, { vault, base = "executive-text/standing" }) {
  const path = name => `${base}/${name}`;
  const same = (value, target) => typeof value === "string" && value.replace(/\.md$/, "") === target;

  async function read(name) {
    const result = await mcp.call("memory_get", { vault, path: path(name) });
    if (result?.ok && same(result.note?.path, path(name)) && typeof result.note.content === "string" &&
        Number.isSafeInteger(result.note.revision)) {
      return { content: result.note.content, revision: result.note.revision };
    }
    if (result?.error === "note not found") return null;
    throw new Error("Context packet unavailable.");
  }

  async function write(name, content, revision) {
    const result = await mcp.call("memory_put", { vault, path: path(name), content,
      ...(revision ? { baseRevision: revision }
        : { title: `iPhone AI Agent — ${contextPacketSpecs[name]?.title ?? name}`, props: { embed: false } }) });
    if (result?.ok && same(result.note?.path, path(name)) && Number.isSafeInteger(result.note.revision)) {
      if (!revision || result.note.revision > revision) return { content, revision: result.note.revision };
      const back = await read(name);
      if (back?.content === content) return back;
    }
    const error = new Error("Context packet write unconfirmed.");
    error.conflict = result?.conflict === true;
    throw error;
  }

  const slotName = slot => `snapshot-${String(slot).padStart(2, "0")}`;
  return {
    read, write,
    async loadAll(seeds = {}) {
      const entries = await Promise.all(Object.keys(contextPacketSpecs).map(async name => {
        const found = await read(name);
        return [name, found ?? { content: seeds[name] ?? contextPacketSpecs[name].template, revision: 0 }];
      }));
      return Object.fromEntries(entries);
    },
    async snapshot(slot, notes, at) {
      const existing = await read(slotName(slot));
      await write(slotName(slot), JSON.stringify({ at, notes }), existing?.revision ?? 0);
    },
    async readSnapshot(slot) {
      const found = await read(slotName(slot));
      if (!found) return null;
      try {
        const parsed = JSON.parse(found.content);
        if (!jsonRecord(parsed)) return null;
        const { at, notes } = parsed;
        if (!Number.isSafeInteger(at) || at < 0 || at > lastDateMs || !jsonRecord(notes)) return null;
        if (Object.keys(contextPacketSpecs).some(name => Object.hasOwn(notes, name) && typeof notes[name] !== "string")) return null;
        return { at, notes };
      } catch {
        return null;
      }
    },
  };
}
