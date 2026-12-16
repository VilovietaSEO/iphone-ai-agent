import { connectionIsReady } from "../adapters/mcp-client.mjs";
import { validateDiscoveredArguments } from "./validate-discovered-arguments.mjs";

const limit = 4;
const deadlineMs = 8_000;
const calendarSpan = 30 * 86_400_000;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
const id = value => typeof value === "string" && value.length <= 500 && value.trim() === value && value.length ? value : undefined;
const count = value => Number.isSafeInteger(value) && value > 0;

function date(value) {
  const time = typeof value === "string" ? Date.parse(value) : value;
  return Number.isFinite(time) && Math.abs(time) <= 8_640_000_000_000_000 ? new Date(time).toISOString() : undefined;
}

function result(title, summary, at, ref) {
  const preview = text(summary, 400);
  return { title: text(title, 160), ...(preview ? { summary: preview } : {}), ...(at ? { at } : {}), ref };
}

async function bounded(run, remaining) {
  const timeoutMs = remaining();
  if (timeoutMs <= 0) return null;
  let timer;
  try {
    return await Promise.race([
      new Promise(resolve => { timer = setTimeout(resolve, timeoutMs, null); }),
      Promise.resolve().then(() => run(timeoutMs)),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function route(label, rows, map, partial = false) {
  if (!Array.isArray(rows)) return { label, results: null };
  const usable = rows.slice(0, limit).map(map).filter(Boolean);
  const incomplete = partial || rows.length > limit || usable.length < Math.min(rows.length, limit);
  return { label, results: usable.length || !rows.length ? usable : null, partial: incomplete };
}

function combine(routes, gaps = []) {
  const read = routes.filter(({ results }) => results !== null);
  const results = [];
  // Interleave the bounded pages, retaining the first match from each readable route.
  for (let offset = 0; offset < limit && results.length < limit; offset++) {
    for (const part of read) {
      if (part.results[offset]) results.push(part.results[offset]);
      if (results.length === limit) break;
    }
  }
  const clipped = read.reduce((total, part) => total + part.results.length, 0) > limit;
  const coverage = routes.map(({ label, results, partial }) => results === null ? `${label} unavailable` : partial ? `${label} partial` : label);
  return {
    status: !read.length ? "unavailable" : gaps.length || clipped || routes.some(part => part.results === null || part.partial) ? "partial" : "ok",
    coverage: [...coverage, ...gaps, ...(clipped ? ["Results capped at four"] : [])],
    results,
  };
}

function crmPerson(row, type) {
  if (!record(row) || row.domain !== `crm_${type}` || row.entityKind !== type) return null;
  const nativeId = id(row.entityId);
  if (!nativeId || !text(row.displayName, 160)) return null;
  return result(row.displayName, row.content, date(row.updatedAt), { provider: "crm", type, id: nativeId });
}

function gmailMessage(row, connectionId) {
  const nativeId = id(row?.messageId);
  const threadId = id(row?.threadId);
  if (!nativeId || !threadId || typeof row.subject !== "string") return null;
  return result(text(row.subject, 160) || "(No subject)", row.snippet, date(row.sentAt), {
    provider: "gmail", type: "message", id: nativeId, connectionId, threadId,
  });
}

function slackMessage(row, connectionId) {
  const nativeId = id(row?.ts);
  const channelId = id(row?.channel?.id);
  if (!nativeId || !channelId || typeof row.text !== "string" || !/^\d{1,12}\.\d{1,8}$/.test(nativeId)) return null;
  return result(text(row.channel.name, 160) || "Slack message", row.text, date(Number(nativeId) * 1000), {
    provider: "slack", type: "message", id: nativeId, connectionId, channelId, threadId: id(row.thread_ts) ?? nativeId,
  });
}

function calendarEvent(row) {
  const nativeId = id(row?.eventId);
  const connectionId = id(row?.connectionId);
  const at = date(row?.start);
  if (!nativeId || !connectionId || !at || !text(row.title, 160)) return null;
  const attendees = Array.isArray(row.with) ? row.with.slice(0, 12).map(name => text(name, 100)).filter(Boolean).join(", ") : "";
  const summary = [attendees, text(row.where, 300)].filter(Boolean).join(" · ");
  return result(row.title, summary, at, {
    provider: "google-calendar", type: "event", id: nativeId, connectionId, calendarId: id(row.calendarId) ?? "primary",
  });
}

function accountProvider(connection) {
  const provider = connection?.providerConfigKey ?? connection?.provider;
  return provider === "google-mail" ? "gmail" : provider;
}

export function createConnectedRecall({ mcp, readAccounts, calendarRead, now = Date.now }) {
  const start = () => {
    const deadline = performance.now() + deadlineMs;
    return () => Math.ceil(deadline - performance.now());
  };
  const descriptor = name => {
    if (!mcp || mcp.connected === false || typeof mcp.call !== "function") return undefined;
    const listed = Array.isArray(mcp.catalog) ? mcp.catalog.find(tool => tool.name === name) : undefined;
    return listed ? (listed.kind === "read" ? listed : undefined)
      : mcp.reads?.find(tool => tool.name === name);
  };
  const callable = (tool, args) => tool?.inputSchema?.properties &&
    Object.keys(args).every(key => Object.hasOwn(tool.inputSchema.properties, key)) &&
    validateDiscoveredArguments(tool.inputSchema, args) === "valid";
  const call = (name, args, remaining) => callable(descriptor(name), args)
    ? bounded(timeout => mcp.call(name, args, timeout), remaining)
    : null;

  return {
    async crm(query) {
      const remaining = start();
      const routes = await Promise.all(["person", "organization"].map(async type => {
        const raw = await call(`crm_${type}_search`, { query, limit }, remaining);
        const label = type === "person" ? "CRM people" : "CRM organizations";
        return route(label, raw?.ok === true && !raw.error ? raw.items : null,
          row => crmPerson(row, type), raw?.pageInfo?.hasNextPage !== false);
      }));
      return combine(routes);
    },

    async meetings(query) {
      const anchor = now();
      const from = date(anchor - calendarSpan);
      const to = date(anchor + calendarSpan);
      const label = `Google Calendar events (${from?.slice(0, 10)} to ${to?.slice(0, 10)})`;
      if (typeof calendarRead !== "function" || query.length > 100 || !from || !to) {
        return combine([{ label, results: null }], query.length > 100 ? ["Calendar search is limited to 100 characters"] : []);
      }
      const raw = await bounded(() => calendarRead({ from, to, search: query }, { recordEvidence: false, maxAccounts: 2 }), start());
      const available = raw?.ok !== false && !raw?.error && count(raw?.calendarsRead);
      return combine([route(label, available ? raw.events : null, calendarEvent,
        raw?.partial === true || count(raw?.calendarsNotReached) || count(raw?.calendarsOmitted) ||
          count(raw?.unavailableConnections) || count(raw?.omittedConnections))]);
    },

    async communications(query, { mailbox, providers = ["gmail", "slack"] } = {}) {
      const selected = ["gmail", "slack"].filter(provider => providers.includes(provider));
      const candidates = { gmail: ["gmail_search_messages", "Gmail", Infinity], slack: ["slack_search_messages", "Slack", 1] };
      const routes = [];
      const gaps = [];
      const needed = selected.filter(provider => {
        const [name, label] = candidates[provider];
        if (descriptor(name)) return true;
        routes.push({ label, results: null });
        return false;
      });
      if (!needed.length) return combine(routes);
      const remaining = start();
      const inventory = typeof readAccounts === "function" ? await bounded(readAccounts, remaining) : null;
      const calls = needed.flatMap(provider => {
        const [name, label, maxAccounts] = candidates[provider];
        const matching = Array.isArray(inventory?.connections)
          ? inventory.connections.filter(connection => accountProvider(connection) === provider &&
              (!mailbox || (provider === "gmail" && connection.providerAccountEmail?.toLowerCase() === mailbox.toLowerCase()))) : [];
        const ready = [...new Set(matching.filter(connectionIsReady).map(connection => id(connection.connectionId)).filter(Boolean))];
        if (!ready.length) {
          routes.push({ label, results: null });
          return [];
        }
        if (ready.length < matching.length || ready.length > maxAccounts) gaps.push(`${label} account coverage limited`);
        return ready.slice(0, maxAccounts).map(async (connectionId, index) => {
          const raw = await call(name, { connectionId, query, limit }, remaining);
          const account = `${label} account ${index + 1}`;
          if (provider === "gmail") {
            return route(account, raw?.ok === true && !raw.error ? raw.messages : null, row => gmailMessage(row, connectionId),
              raw?.complete !== true || raw?.truncated === true || Boolean(raw?.nextCursor));
          }
          const search = raw?.messages;
          const valid = raw?.ok === true && !raw.error && Array.isArray(search?.matches) &&
            Number.isSafeInteger(search.total) && search.total >= search.matches.length;
          if (!valid) return { label: account, results: null };
          return route(account, search.matches, row => slackMessage(row, connectionId),
            count(search.paging?.pages - 1) || search.total > search.matches.length || Boolean(raw.response_metadata?.next_cursor));
        });
      });
      if (count(inventory?.omittedConnections)) gaps.push("Some connected accounts could not be identified");
      return combine([...routes, ...await Promise.all(calls)], gaps);
    },
  };
}
