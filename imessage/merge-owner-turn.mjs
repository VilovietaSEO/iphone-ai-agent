import { isDeepStrictEqual as equal } from "node:util";

const appended = new Map([
  ["activity", 12], ["autonomy.lookups", 20], ["autonomy.changes", 40],
]);
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const keyed = value => value.every(item => record(item) && typeof item.id === "string") &&
  new Set(value.map(item => item.id)).size === value.length;

function additions(before, after) {
  for (let retained = Math.min(before.length, after.length); retained >= 0; retained--) {
    if (equal(before.slice(before.length - retained), after.slice(0, retained))) return after.slice(retained);
  }
}

export function mergeOwnerTurn(before, proposed, current) {
  let conflict = false;
  function merge(base, next, latest, path) {
    if (equal(base, next) || equal(next, latest)) return latest;
    if (equal(base, latest)) return next;
    if ((base === undefined || record(base)) && record(next) && record(latest)) {
      const prior = base ?? {};
      const keys = new Set([...Object.keys(prior), ...Object.keys(latest), ...Object.keys(next)]);
      return Object.fromEntries([...keys].flatMap(key => {
        const value = merge(prior[key], next[key], latest[key], path ? `${path}.${key}` : key);
        return value === undefined ? [] : [[key, value]];
      }));
    }
    if ((base === undefined || Array.isArray(base)) && Array.isArray(next) && Array.isArray(latest)) {
      const prior = base ?? [];
      const ceiling = appended.get(path);
      if (ceiling) return [...latest, ...additions(prior, next)].slice(-ceiling);
      if ([prior, next, latest].every(keyed)) {
        const maps = [prior, next, latest].map(rows => new Map(rows.map(item => [item.id, item])));
        const order = new Set([...latest.map(item => item.id), ...next.map(item => item.id)]);
        return [...order].flatMap(id => {
          const value = merge(maps[0].get(id), maps[1].get(id), maps[2].get(id), path + "[]");
          return value === undefined ? [] : [value];
        });
      }
    }
    conflict = true;
    return latest;
  }

  const state = merge(before, proposed, current, "");
  return { state: structuredClone(state), conflict };
}
