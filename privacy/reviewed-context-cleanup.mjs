// Keep these fields apart from goal, task, and notice records, which have their
// own owner and need to stop before their contents can change.
const fields = [
  ["history", "context", ["history"], ["user", "assistant"]],
  ["checkpoint", "context", ["checkpoint", "entries"], ["text"]],
  ["activity", "context", ["activity"], ["summary"]],
  ["preference", "preferences", ["proactivePreference"]],
  ["lookups", "derived", ["autonomy", "lookups"], ["query"]],
  ["note changes", "derived", ["autonomy", "changes"], ["before", "after"]],
  ["upkeep", "derived", ["autonomy", "upkeep", "lastSummary"]],
  ["nightly", "derived", ["autonomy", "nightly", "summary"]],
  ["drafts", "derived", ["autonomy", "drafts"], ["to", "subject", "body"]],
  ["legacy notice receipts", "derived", ["autonomy", "gate", "log"], ["summary"], row => !row.deliveryKey],
];

export function reviewWorkerContext(state, rewrite, stamp) {
  const patches = [];
  for (const [name, category, path, keys, include = () => true] of fields) {
    const property = path.at(-1);
    const owner = path.slice(0, -1).reduce((cursor, key) => cursor?.[key], state);
    const before = owner?.[property];
    if (before === undefined) continue;
    const changes = [];
    const after = keys ? before.map(row => {
      if (!include(row)) return row;
      const replacement = {};
      for (const key of keys) {
        if (typeof row[key] !== "string") continue;
        const value = rewrite(row[key]);
        if (value !== row[key]) replacement[key] = value;
      }
      if (!Object.keys(replacement).length) return row;
      const updated = { ...row, ...replacement };
      changes.push([row, updated]);
      return updated;
    }) : rewrite(before);
    if (!keys && before !== after) changes.push([before, after]);
    if (!changes.length) continue;
    const id = stamp(["forget worker context", name]);
    patches.push({ target: { category, id, version: stamp([id, changes]), action: "rewrite" },
      write: () => { owner[property] = after; } });
  }
  const routing = state.permissionRouting;
  const shareRequests = (routing?.requests ?? []).filter(({ adapter, payload }) =>
    adapter === "share_expense_file" && typeof payload === "string" && rewrite(payload) !== payload);
  if (shareRequests.length) {
    const id = stamp(["forget worker context", "pending expense shares"]);
    const codes = new Set(shareRequests.map(request => request.code));
    patches.push({
      target: { category: "context", id, version: stamp([id, shareRequests]), action: "rewrite" },
      write: () => {
        routing.requests = routing.requests.map(request => {
          if (!codes.has(request.code)) return request;
          const { payload, grantLabel, ...cleared } = request;
          return { ...cleared, status: "blocked", settledAt: cleared.settledAt ?? cleared.requestedAt };
        });
      },
    });
  }
  return patches;
}
