export function rosterMatches(picture, text) {
  const people = [...picture.matchAll(/^-\s+\*\*([^*\n]{2,80})\*\*[^\n]*\[crm:([0-9a-f-]{36})\]/gim)]
    .map(([, name, id]) => ({ name: name.trim(), id, first: name.trim().split(/\s+/)[0].toLowerCase() }));
  const counts = new Map();
  for (const person of people) counts.set(person.first, (counts.get(person.first) ?? 0) + 1);
  const mentions = word => new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(text);
  return people.filter(person => mentions(person.name) ||
    (person.first.length >= 3 && counts.get(person.first) === 1 && mentions(person.first))).slice(0, 2);
}

function compact(value, limit) {
  const seen = JSON.stringify(value, (key, item) => typeof item === "string" && item.length > 400 ? item.slice(0, 400) + "…" : item);
  return typeof seen === "string" ? seen.slice(0, limit) : "";
}

export async function prefetchConnectedContext({ mcp, text, picture, timeoutMs = 2500 }) {
  const available = name => mcp.has?.(name) ?? true;
  const within = promise => Promise.race([promise.catch(() => null), new Promise(resolve => {
    setTimeout(resolve, timeoutMs, null).unref?.();
  })]);
  const people = available("crm_person_get") ? rosterMatches(picture, text) : [];
  const wantsMemory = available("memory_search") && text.trim().split(/\s+/).length >= 4;
  const [records, memory] = await Promise.all([
    Promise.all(people.map(async person => {
      const found = await within(mcp.call("crm_person_get", { entityId: person.id }));
      return found && found.ok !== false && !found.error ? { label: `CRM record: ${person.name}`, body: compact(found, 1400) } : null;
    })),
    wantsMemory ? within(mcp.call("memory_search", { query: text.slice(0, 300), userMessage: text.slice(0, 300), rerankTopN: 4 })) : null,
  ]);
  const notes = (Array.isArray(memory?.results) ? memory.results : [])
    .filter(item => typeof item?.text === "string" && typeof item.source === "string" && !item.source.toLowerCase().includes("executive-text/"))
    .slice(0, 3).map(item => ({ label: `Memory note: ${item.vault ? item.vault + " · " : ""}${item.source}`, body: item.text.replace(/\s+/g, " ").slice(0, 350) }));
  return [...records.filter(Boolean), ...notes];
}
