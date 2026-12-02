import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

const stem = word => word.slice(0, 6);
const words = text => String(text ?? "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length > 1).map(stem);
const plainName = name => String(name ?? "").trim().toLowerCase().replaceAll("-", "_");

function build(catalog) {
  const docs = catalog.map(tool => {
    const fields = tool.inputSchema?.properties && typeof tool.inputSchema.properties === "object" ? Object.entries(tool.inputSchema.properties) : [];
    const name = words(tool.name);
    const all = [...name, ...name, ...name, ...words(tool.title), ...words(tool.description),
      ...fields.flatMap(([key, value]) => [...words(key), ...words(value?.description)])];
    const counts = new Map();
    for (const word of all) counts.set(word, (counts.get(word) ?? 0) + 1);
    return { tool, counts, length: all.length };
  });
  const spread = new Map();
  for (const doc of docs) for (const word of doc.counts.keys()) spread.set(word, (spread.get(word) ?? 0) + 1);
  return { docs, spread, average: docs.reduce((sum, doc) => sum + doc.length, 0) / Math.max(1, docs.length), byName: new Map(catalog.map(tool => [tool.name, tool])) };
}

export function createToolbox({ catalog, dir, now = Date.now, keep = 30, idleMs = 3 * 86_400_000, log = () => {} }) {
  const file = dir ? join(dir, "tools-loaded.json") : null;
  const used = new Map();
  let opening = null;
  let built = null;
  let source = null;

  const index = () => {
    const current = catalog() ?? [];
    if (current !== source) {
      source = current;
      built = build(current);
    }
    return built;
  };

  let saving = Promise.resolve();
  function persist() {
    if (!file) return saving;
    saving = saving.then(async () => {
      try {
        await mkdir(dir, { recursive: true });
        await writeFile(file + ".tmp", JSON.stringify({ version: 1, used: [...used] }));
        await rename(file + ".tmp", file);
      } catch {
        log("The list of loaded tools could not be saved.");
      }
    });
    return saving;
  }

  return {
    ready() {
      opening ??= (async () => {
        if (!file) return;
        try {
          const saved = JSON.parse(await readFile(file, "utf8"));
          if (saved?.version === 1 && Array.isArray(saved.used)) {
            for (const row of saved.used) {
              if (!Array.isArray(row) || row.length !== 2) continue;
              if (typeof row[0] !== "string" || row[0].length === 0 || !Number.isFinite(row[1])) continue;
              const [name, at] = row;
              if (!used.has(name)) used.set(name, at);
            }
          }
        } catch {
          return;
        }
      })();
      return opening;
    },
    settled: () => saving,
    names(allow = () => true) {
      return index().docs.map(doc => doc.tool).filter(allow).map(tool => tool.name).sort();
    },
    get(name) {
      return index().byName.get(plainName(name));
    },
    loaded(allow = () => true) {
      const { byName } = index();
      return [...used].filter(([, at]) => now() - at < idleMs).map(([name]) => byName.get(name)).filter(tool => tool && allow(tool));
    },
    touch(names) {
      const { byName } = index();
      let changed = false;
      for (const name of names) {
        if (!byName.has(name)) continue;
        used.delete(name);
        used.set(name, now());
        changed = true;
      }
      for (const [name, at] of [...used]) if (now() - at >= idleMs) used.delete(name);
      while (used.size > keep) used.delete(used.keys().next().value);
      if (changed) void persist();
    },
    find(query, limit = 5, allow = () => true) {
      const { docs, spread, average, byName } = index();
      const asked = String(query ?? "").trim();
      if (/^select:/i.test(asked)) {
        const names = [...new Set(asked.slice(7).split(",").map(plainName).filter(Boolean))];
        const tools = names.map(name => byName.get(name)).filter(tool => tool && allow(tool));
        return { tools, unknown: names.filter(name => !tools.some(tool => tool.name === name)) };
      }
      const exact = byName.get(plainName(asked));
      if (exact && allow(exact)) return { tools: [exact], unknown: [] };
      const terms = [...new Set(words(asked))];
      const total = docs.length;
      const ranked = docs.filter(doc => allow(doc.tool)).map(doc => {
        let score = 0;
        for (const term of terms) {
          const count = doc.counts.get(term);
          if (!count) continue;
          const seenIn = spread.get(term) ?? 0;
          score += Math.log(1 + (total - seenIn + 0.5) / (seenIn + 0.5)) * (count * 2.2) / (count + 1.2 * (0.25 + 0.75 * doc.length / (average || 1)));
        }
        return { tool: doc.tool, score };
      }).filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));
      return { tools: ranked.slice(0, Math.max(1, Math.min(10, limit))).map(item => item.tool), unknown: [] };
    },
  };
}
