import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";

const normalize = value => String(value ?? "").normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
const text = value => typeof value === "string" ? value : "";
const candidateFor = (haystack, needle) => {
  const value = normalize(needle);
  if (value.length < 2) return false;
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const tokenChars = /[@.]/u.test(value) ? "\\p{L}\\p{N}@._+-" : "\\p{L}\\p{N}";
  return new RegExp(`(?:^|[^${tokenChars}])${escaped}(?=$|[^${tokenChars}])`, "u").test(normalize(haystack));
};
const slackTimestamp = value => typeof value === "string" && /^\d{9,12}\.\d{1,8}$/u.test(value);
const getDate = value => {
  if (slackTimestamp(value)) return Math.trunc(Number(value) * 1000);
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d\d:\d\d)$/u.test(value)) return Date.parse(value);
  return NaN;
};

const authors = row => [row.from, row.sender, row.author, row.to, row.cc, row.userName, row.user_name]
  .flatMap(value => Array.isArray(value) ? value : [value])
  .flatMap(value => typeof value === "string" ? [value] : [value?.name, value?.displayName, value?.email].filter(Boolean))
  .map(text).filter(Boolean).slice(0, 48);

const identity = record => [record?.displayName, record?.props?.email, record?.contact?.email, record?.props?.primaryDomain].map(text).filter(Boolean);
const emailAddresses = value => normalize(value).match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/gu) ?? [];
const observedIdentity = (record, row) => {
  const email = normalize(record?.props?.email ?? record?.contact?.email);
  const domain = normalize(record?.props?.primaryDomain);
  const addresses = row.people.flatMap(emailAddresses);
  if (email) return addresses.includes(email);
  if (domain && addresses.length) return addresses.some(address => address.split("@")[1] === domain);
  return Boolean(record?.displayName && row.people.some(label => candidateFor(label, record.displayName)));
};

const slackUser = value => typeof value === "string" && /^[UW][A-Z0-9]{2,39}$/u.test(value);

const incomplete = value => !value || typeof value !== "object" || value.ok === false || value.success === false ||
  value.error || value.partial || value.complete === false || value.providerCoverageComplete === false ||
  value.truncated || value.hasMore || value.has_more || value.nextCursor || value.omitted?.length ||
  value.response_metadata?.next_cursor || Object.hasOwn(value, "preview") ||
  ["pending", "queued", "running", "failed", "cancelled"].includes(value.status);

export function createCrmEvidence() {
  const messages = new Map();
  const records = new Map();
  const threads = new Map();
  const profiles = new Map();
  const seen = new Set();

  function observe(id, name, args, result) {
    if (seen.has(id) || seen.size >= 32) {
      messages.delete(id);
      records.delete(id);
      threads.delete(id);
      profiles.delete(id);
      return;
    }
    seen.add(id);
    if (!args || incomplete(result) || result.delivery?.artifacts?.length || result.delivery?.sourceIsError) return;
    const data = result.data ?? result.result?.structuredContent ?? result.result ?? result;
    if (incomplete(data) || (data.thread && incomplete(data.thread))) return;
    if (["crm_person_get", "crm_organization_get"].includes(name)) {
      const record = data.record;
      if (data.ok === true && record?.entityId === args.entityId && identity(record).length &&
          !["archived", "merged"].includes(record.relationshipStatus)) records.set(id, record);
      return;
    }
    if (name === "read_service_connection" && args.tool === "get-user-info") {
      const user = data.user;
      if (typeof args.connectionId !== "string" || !args.connectionId || !slackUser(args.args?.user) ||
          user?.id !== args.args.user || data.ok !== true || user.deleted || user.is_bot || user.is_app_user) return;
      const people = [user.real_name, user.profile?.real_name, user.profile?.display_name, user.profile?.email].map(text)
        .filter(label => label && label.length <= 320 && durableTextIsSafe(label));
      if (people.length) profiles.set(id, { connectionId: args.connectionId, userId: user.id, people });
      return;
    }
    const email = name === "gmail_get_thread" || name === "gmail_get_message";
    const slack = name === "slack_get_thread" || (name === "read_service_connection" && args.tool === "get-thread-replies");
    const kind = email ? "email" : slack ? "message" : undefined;
    if (!kind) return;
    const source = email ? (name === "gmail_get_thread" ? args.threadId : data.message?.threadId)
      : (args.threadTs ?? args.args?.thread_ts);
    if (typeof source !== "string" || !source || source.length > 250 || !durableTextIsSafe(source)) return;
    let rows = data.thread?.messages ?? data.messages;
    if (name === "gmail_get_message") {
      const row = data.message;
      const anchor = [...threads.values()].find(thread => thread.source === source && thread.connectionId === args.connectionId &&
        thread.messageIds.has(args.messageId));
      if (!anchor || !args.connectionId || args.representation !== "text" || row?.messageId !== args.messageId ||
          row.representation !== "text" || row.bodyComplete !== true) return;
      rows = [row];
    }
    if (!Array.isArray(rows) || rows.length > 50) return;
    if (slack && (!slackTimestamp(source) || !rows.some(row => row?.ts === source))) return;
    if (name === "gmail_get_thread") {
      if (data.thread?.threadId && data.thread.threadId !== source) return;
      const messageIds = new Set(rows.filter(row => row?.threadId === source && typeof row.messageId === "string")
        .map(row => row.messageId));
      if (messageIds.size) threads.set(id, { source, messageIds, connectionId: args.connectionId });
    }
    const observed = rows.flatMap(row => {
      if (row?.bodyComplete === false || (email && row?.threadId && row.threadId !== source)) return [];
      const body = text(row?.textBody ?? row?.text ?? row?.bodyText ?? row?.body);
      const subject = text(row?.subject ?? data.thread?.subject ?? data.subject);
      if (slack && (row?.ts !== source && row?.thread_ts !== source || row?.bot_id || row?.subtype === "bot_message")) return [];
      const people = row && authors(row);
      const author = slack && slackUser(row?.user) && typeof args.connectionId === "string" && args.connectionId
        ? { connectionId: args.connectionId, userId: row.user } : undefined;
      if (!body || (!people?.length && !author) || body.length > 12_000 || !durableTextIsSafe([body, subject, ...people].join("\n"))) return [];
      return [{ body, subject, people, author, at: getDate(row.sentAt ?? row.ts), kind, source }];
    });
    if (observed.length) messages.set(id, observed);
  }

  const resolved = row => {
    if (!row.author) return row;
    const profile = [...profiles.values()].find(item => item.connectionId === row.author.connectionId && item.userId === row.author.userId);
    return { ...row, people: profile?.people ?? [] };
  };

  const inBody = (row, value) => normalize(value).length >= 3 && normalize(row.body).includes(normalize(value));
  return {
    observe,
    record({ evidence, contact, displayName, source, appendNote, relationshipTypes, commercialLifecycle, organizationName }, current) {
      return messages.get(evidence)?.map(resolved).some(row => {
        if (source !== row.source || !observedIdentity(current ?? { displayName }, row)) return false;
        if (appendNote && !inBody(row, appendNote)) return false;
        if (contact?.email && !row.people.flatMap(emailAddresses).includes(normalize(contact.email))) return false;
        const fields = [displayName, ...Object.values(contact ?? {}), organizationName].filter(Boolean);
        if (!fields.every(value => row.people.some(label => candidateFor(label, value)) || inBody(row, value))) return false;
        return [...(relationshipTypes ?? []), commercialLifecycle].filter(Boolean)
          .every(value => candidateFor(row.body, value.replaceAll("_", " ")));
      }) ?? false;
    },
    work({ evidence, entityIds = [], activityType, occurredAt, dueAt, title, content }) {
      return messages.get(evidence)?.map(resolved).some(row => {
        if (activityType && (activityType !== row.kind || getDate(occurredAt) !== row.at)) return false;
        if (dueAt && !inBody(row, dueAt)) return false;
        if (!inBody(row, title) && normalize(title) !== normalize(row.subject)) return false;
        if (content && !inBody(row, content)) return false;
        if (!activityType && !inBody(row, title)) return false;
        return entityIds.every(entityId => [...records.values()].some(record =>
          record.entityId === entityId && observedIdentity(record, row)));
      }) ?? false;
    },
  };
}
