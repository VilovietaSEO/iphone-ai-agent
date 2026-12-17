const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value, max) => typeof value === "string" && value.length <= max && value.trim() ? value : undefined;
const nextFields = ["nextPageToken", "next_page_token", "nextCursor", "next_cursor", "nextPage", "next_page", "nextOffset", "next_offset", "next"];
const moreFields = ["hasMore", "has_more", "hasNextPage", "has_next_page"];

export function calendarPage(raw, collection) {
  let cursor;
  let partial = false;
  let hasMore = false;
  function read(value, depth) {
    if (value == null || depth > 8) return;
    if (typeof value === "string") {
      try { return read(JSON.parse(value), depth + 1); } catch { return; }
    }
    if (Array.isArray(value)) {
      const content = value.filter(item => item?.type === "text");
      return content.length === 1 ? read(content[0].text, depth + 1) : undefined;
    }
    if (!record(value) || value.ok === false || value.isError === true || value.error || value.delivery?.sourceIsError === true) return;
    for (const page of [value, value.pagination, value.pageInfo, value.page_info].filter(record)) {
      partial ||= page.partial === true || page.truncated === true;
      hasMore ||= moreFields.some(field => page[field] === true);
      for (const field of nextFields.filter(field => Boolean(page[field]))) {
        const token = text(page[field], 4096);
        if (!token || (cursor && cursor !== token)) partial = true;
        else cursor = token;
      }
    }
    const rows = value[collection] ?? value.items;
    if (rows !== undefined) return Array.isArray(rows) ? rows : undefined;
    return read(value.result ?? value.structuredContent ?? value.content ?? value.data, depth + 1);
  }
  const rows = read(raw, 0);
  return { rows: rows ?? [], available: Boolean(rows), partial: partial || (hasMore && !cursor), cursor };
}

function quotaDelay(failure) {
  let detail = failure?.toolError ?? failure;
  if (typeof detail === "string") {
    try { detail = JSON.parse(detail); } catch { return; }
  }
  const quota = detail?.status === 429 || ["upstream_rate_limited", "rate_limited", "provider_rate_limited", "google_quota_limit"]
    .includes(detail?.error_code ?? detail?.code ?? detail?.error);
  if (!quota) return;
  const seconds = detail.retry_after_seconds;
  return typeof seconds === "number" && Number.isSafeInteger(seconds) && seconds > 0 ? seconds : 180;
}

const offersRead = (account, tool) => (account.readTools ?? []).some(item => (typeof item === "string" ? item : item?.name) === tool);
const canList = account => offersRead(account, "list-calendars");

const describeTool = "describe_service_connection_tool";

function queryArgs(properties, pairs) {
  const args = {};
  for (const [value, ...fields] of pairs) {
    if (value === undefined) continue;
    const field = fields.find(key => Object.hasOwn(properties, key));
    if (!field) return null;
    args[field] = value;
  }
  return args;
}

const pageArgs = (size, cursor) => [[size, "pageSize", "maxResults"], [cursor, "pageToken", "cursor"]];
const isPrimary = (entry, id, owner) => entry.primary === true || id === "primary" ||
  (entry.primary !== false && owner && id.toLowerCase() === owner.toLowerCase());

function accessDenied(value) {
  const detail = value?.result?.error ?? value?.error ?? value;
  const status = detail?.status ?? detail?.code ?? value?.httpStatus;
  return [401, 403, "401", "403", "access_denied", "permission_denied"].includes(status)
    || /^(?:HTTP )?(?:401|403)\b/iu.test(String(value?.toolError ?? "").trim());
}

async function discoverCalendars(account, call, properties, pageLimit, calendarLimit) {
  const label = text(account.providerAccountEmail ?? account.label, 200);
  const primary = { calendarId: "primary", identityId: "primary", label };
  if (!canList(account)) return { sources: [primary], status: "primary only", limited: Array.isArray(account.readTools), omitted: 0 };
  if (!properties) return { sources: [primary], status: "primary fallback", limited: true, omitted: 0 };
  const sources = new Map();
  const seen = new Set();
  let cursor;
  let available = false;
  let limited = false;
  let omitted = 0;
  for (let page = 0; page < pageLimit; page++) {
    const args = queryArgs(properties, pageArgs(100, cursor));
    const result = args && await call(account, "list-calendars", args);
    const decoded = calendarPage(result, "calendars");
    if (!decoded.available) { limited = true; break; }
    available = true;
    limited ||= decoded.partial;
    for (const entry of decoded.rows) {
      const id = text(entry?.id ?? entry?.calendarId, 500);
      if (!id) { limited = true; continue; }
      if (entry.hidden === true) continue;
      const unavailable = entry.accessRole === "freeBusyReader" || entry.accessRole === "none";
      const identityId = isPrimary(entry, id, account.providerAccountEmail) ? "primary" : id;
      sources.set(identityId, { calendarId: id, identityId, label: text(entry.summaryOverride ?? entry.summary ?? entry.title, 160) ?? label,
        timeZone: text(entry.timeZone, 100), ...(unavailable ? { unavailable: true } : {}) });
    }
    cursor = decoded.cursor;
    if (!cursor) break;
    if (seen.has(cursor) || page + 1 === pageLimit) { limited = true; break; }
    seen.add(cursor);
  }
  if (!available) return { sources: [primary], status: "primary fallback", limited: true, omitted };
  if (!sources.has("primary") && Object.hasOwn(properties, "pageToken")) sources.set("primary", primary);
  const ordered = [...sources.values()].sort((a, b) => Number(b.identityId === "primary") - Number(a.identityId === "primary"));
  omitted = Math.max(0, ordered.length - calendarLimit);
  return { sources: ordered.slice(0, calendarLimit), status: limited || omitted ? "partial" : "complete", limited: limited || omitted > 0, omitted };
}

export async function readScraperCalendars(mcp, accounts, {
  from, to, search, upcomingOnly = false, signal, timeoutMs = 48_000, requestTimeoutMs = 16_000, pageLimit = 3, calendarLimit = Infinity, maxResults = 100, showDeleted = false,
  discoveryCache, cooldowns, sourceConcurrency = 1,
}) {
  const deadline = performance.now() + timeoutMs;
  const calendarReads = [];
  const discoveries = [];
  const deferred = new Map(cooldowns);
  const denied = new Set();
  const call = async (account, tool, args, describe = false) => {
    const remaining = Math.min(requestTimeoutMs, Math.ceil(deadline - performance.now()));
    const sourceKey = JSON.stringify([account.connectionId, args.calendarId ?? null]);
    if (signal?.aborted || denied.has(sourceKey) || denied.has(JSON.stringify([account.connectionId, null])) || remaining <= 0 || (deferred.get(account.connectionId) ?? 0) > Date.now()) return null;
    let timer;
    try {
      const result = await Promise.race([
        new Promise(resolve => { timer = setTimeout(resolve, remaining, null); }),
        Promise.resolve().then(() => signal?.aborted ? null : mcp.call(describe ? describeTool : "read_service_connection", {
          connectionId: account.connectionId, tool, ...(describe ? {} : { args }),
        }, remaining, signal)),
      ]);
      if (accessDenied(result)) denied.add(sourceKey);
      const seconds = quotaDelay(result);
      if (seconds) deferred.set(account.connectionId, Date.now() + seconds * 1000);
      return result;
    } catch (error) {
      if (accessDenied(error)) denied.add(sourceKey);
      const seconds = quotaDelay(error);
      if (seconds) deferred.set(account.connectionId, Date.now() + seconds * 1000);
      return null;
    } finally { clearTimeout(timer); }
  };
  const hasDescriptions = mcp.labels?.().some(tool => tool.name === describeTool) ||
    mcp.reads?.some(tool => tool.name === describeTool);
  const olderArgs = {
    "list-calendars": ["maxResults", "cursor"],
    "list-events": ["calendarId", "timeMin", "timeMax", "maxResults", "singleEvents", "q", "showDeleted", "cursor"],
    "list-upcoming-events": ["calendarId", "timeMin", "limit"],
  };
  const describe = async (account, tool) => {
    if (!hasDescriptions) return Object.fromEntries(olderArgs[tool].map(name => [name, {}]));
    const result = await call(account, tool, {}, true);
    const properties = result?.tool?.inputSchema?.properties;
    return result?.ok === true && result.tool?.callable === true && record(properties) ? properties : null;
  };
  const work = [...accounts];
  const maxAccountsInFlight = Math.max(1, Math.floor(4 / sourceConcurrency));
  await Promise.all(Array.from({ length: Math.min(maxAccountsInFlight, work.length) }, async () => {
    for (let account; (account = work.shift());) {
      const cached = discoveryCache?.get(account.connectionId);
      const [eventProperties, discovery] = await Promise.all([
        describe(account, "list-events"),
        cached?.until > Date.now() ? cached.result : (async () => {
          const properties = canList(account) ? await describe(account, "list-calendars") : null;
          return discoverCalendars(account, call, properties, 2, calendarLimit);
        })(),
      ]);
      let upcomingProperties;
      if (discovery.status === "complete" && cached?.result !== discovery) {
        if (discoveryCache?.size >= 16) discoveryCache.delete(discoveryCache.keys().next().value);
        discoveryCache?.set(account.connectionId, { until: Date.now() + 45 * 60_000, result: discovery });
      }
      discoveries.push({ connectionId: account.connectionId, status: discovery.status, limited: discovery.limited, omitted: discovery.omitted });
      const queued = [...discovery.sources];
      await Promise.all(Array.from({ length: Math.min(sourceConcurrency, queued.length) }, async () => {
        for (let source; (source = queued.shift());) {
          if (source.unavailable) {
            calendarReads.push({ connectionId: account.connectionId, ...source, rows: [], coverage: "unavailable" });
            continue;
          }
          const rows = [];
          const cursors = new Set();
          let cursor;
          let available = false;
          let partial = false;
          for (let page = 0; page < pageLimit; page++) {
            const args = eventProperties && queryArgs(eventProperties, [
              [source.calendarId, "calendarId"], [from, "startTime", "timeMin"], [to, "endTime", "timeMax"],
              ...pageArgs(maxResults, cursor), [search || undefined, "fullText", "q"],
              [Object.hasOwn(eventProperties, "singleEvents") ? true : undefined, "singleEvents"],
              [showDeleted && Object.hasOwn(eventProperties, "showDeleted") ? true : undefined, "showDeleted"],
            ]);
            const decoded = calendarPage(args && await call(account, "list-events", args), "events");
            if (!decoded.available) { partial = true; break; }
            available = true;
            rows.push(...decoded.rows.slice(0, maxResults));
            partial ||= decoded.partial || decoded.rows.length > maxResults;
            cursor = decoded.cursor;
            if (!cursor) break;
            if (cursors.has(cursor) || page + 1 === pageLimit) { partial = true; break; }
            cursors.add(cursor);
          }
          if (!available && upcomingOnly && !search && !showDeleted && offersRead(account, "list-upcoming-events")) {
            const properties = await (upcomingProperties ??= describe(account, "list-upcoming-events"));
            const args = properties && queryArgs(properties, [
              [source.calendarId, "calendarId"], [from, "startTime", "timeMin"], [maxResults, "pageSize", "limit", "maxResults"],
            ]);
            const upcoming = calendarPage(args && await call(account, "list-upcoming-events", args), "events");
            if (upcoming.available) {
              const end = Date.parse(to);
              const starts = upcoming.rows.map(event => Date.parse(event?.start?.dateTime ?? event?.start?.date));
              const ordered = starts.every((at, index) => Number.isFinite(at) && (!index || at >= starts[index - 1]));
              if (ordered) {
                rows.push(...upcoming.rows.filter((_event, index) => starts[index] < end));
                available = true;
                partial = upcoming.partial || (Boolean(upcoming.cursor) && !(starts.at(-1) >= end));
              }
            }
          }
          calendarReads.push({ connectionId: account.connectionId, ...source, ownerEmail: text(account.providerAccountEmail, 320), rows,
            coverage: available ? (partial ? "partial" : "complete") : "unavailable" });
        }
      }));
    }
  }));
  return { calendarReads, discoveries, cooldowns: deferred };
}
