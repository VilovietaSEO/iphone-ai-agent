import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const at = z.number().int().nonnegative();

export const levels = ["now", "today", "this_week", "whenever"];
export const levelMeaning = {
  now: "hours matter: money, a deal, a client or a deadline is at risk today",
  today: "should be answered before the day ends",
  this_week: "needs an answer this week",
  whenever: "worth answering, and nothing is lost by waiting",
};
const followUp = { now: 2 * hour, today: 4 * hour, this_week: 2 * day, whenever: 7 * day };

const phaseSchema = z.strictObject({
  status: z.enum(["pending", "running", "retryable", "completed", "failed", "unknown"]),
  attempts: z.number().int().min(0).max(2),
});

export const meetingSchema = z.strictObject({
  key: z.string().min(1).max(160), title: z.string().max(160), start: at, end: at,
  calendarAccountKey: z.string().regex(/^[a-f0-9]{32}$/).optional(),
  calendarSourceKey: z.string().regex(/^[a-f0-9]{32}$/).optional(),
  calendarEventKey: z.string().regex(/^[a-f0-9]{32}$/).optional(),
  calendarReminderKey: z.string().regex(/^[a-f0-9]{32}$/).optional(),
  where: z.string().max(300).optional(), who: z.array(z.string().max(80)).max(6).optional(),
  meeting: z.boolean().optional(), reminded: z.array(z.number().int().positive()).max(4).optional(),
  reminderAttempts: z.array(z.strictObject({
    lead: z.number().int().positive(), outcome: z.enum(["attempted", "unknown"]),
  })).max(4).refine(attempts => new Set(attempts.map(attempt => attempt.lead)).size === attempts.length, "Reminder leads must be unique.").optional(),
  prepped: z.boolean().optional(), debriefed: z.boolean().optional(),
  prep: phaseSchema.optional(), debrief: phaseSchema.optional(),
});
export const calendarSchema = z.strictObject({ syncedAt: at, events: z.array(meetingSchema).max(20),
  binding: z.string().regex(/^[a-f0-9]{64}$/u).optional() });
export const commitmentRevision = z.strictObject({ id: z.uuid(), updatedAt: at });
export const trackedCommitmentSchema = z.strictObject({
  id: z.uuid(), who: z.string().min(1).max(100), about: z.string().min(1).max(180), level: z.enum(levels),
  since: at, nextAt: at, nudges: z.number().int().nonnegative(), updatedAt: at,
  thread: z.string().max(300).optional(), draft: z.boolean().optional(), doneAt: at.optional(),
  kind: z.enum(["promise", "owed"]).optional(), due: at.optional(),
});
export const maxReplies = 30;
export const taskListPath = "executive-text/task-list";

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const morePages = value => isRecord(value) && (
  ["nextPageToken", "next_page_token", "nextCursor", "next_cursor", "nextPage", "next_page", "nextOffset", "next_offset", "next"]
    .some(field => Boolean(value[field])) ||
  ["hasMore", "has_more", "hasNextPage", "has_next_page", "truncated", "partial"].some(field => value[field] === true)
);

function unpackCalendar(raw) {
  const rows = [];
  let found = false;
  let partial = false;
  function visit(value, depth) {
    if (value == null) return;
    if (depth > 4) {
      partial = true;
      return;
    }
    if (typeof value === "string") {
      let decoded;
      try { decoded = JSON.parse(value); } catch { partial = true; return; }
      visit(decoded, depth + 1);
    } else if (Array.isArray(value)) {
      for (const item of value) if (item?.type === "text") visit(item.text, depth + 1);
    } else if (isRecord(value)) {
      if (value.ok === false || value.isError === true) {
        partial = true;
        return;
      }
      partial ||= [value, value.pagination, value.pageInfo, value.page_info].some(morePages);
      if (Array.isArray(value.events)) {
        found = true;
        for (const event of value.events) rows.push(event);
      } else {
        partial ||= Object.hasOwn(value, "events");
        visit(value.result ?? value.structuredContent ?? value.content ?? value.data, depth + 1);
      }
    }
  }
  visit(raw, 0);
  return { rows, found, partial };
}

const string = value => typeof value === "string" ? value : undefined;
const firstLink = text => /https:\/\/[^\s<>"']+/.exec((string(text) ?? "").replaceAll("&amp;", "&"))?.[0];
const locationOf = event => firstLink(event.hangoutLink) ?? firstLink(event.location) ?? firstLink(event.description) ?? string(event.location);
const titleOf = (event, max) => (string(event.summary) ?? "Busy").replace(/\s+/g, " ").slice(0, max);
const attendeesOf = event => Array.isArray(event.attendees) ? event.attendees.filter(isRecord) : [];
const namesOf = people => people.filter(person => person.self !== true)
  .map(person => (string(person.displayName) ?? string(person.email) ?? "").slice(0, 80)).filter(Boolean);
const validAttendee = person => isRecord(person) &&
  (person.self === undefined || typeof person.self === "boolean") &&
  ["displayName", "email", "responseStatus"].every(field => person[field] === undefined || typeof person[field] === "string");
const calendarDate = z.iso.date();
const calendarDateTime = z.iso.datetime({ offset: true, local: true });

export const calendarAccountKey = connectionId => createHash("sha256").update(connectionId).digest("hex").slice(0, 32);
export const calendarSourceKey = (connectionId, calendarId) => calendarAccountKey(`${connectionId}\n${calendarId}`);

export function decodeCalendarRead(raw, connectionId, now, calendarId = "primary") {
  const { rows, found, partial } = unpackCalendar(raw);
  if (!found) return { coverage: "unavailable", events: [] };
  const accountKey = calendarAccountKey(connectionId);
  const reminderScope = calendarId === "primary" ? connectionId : JSON.stringify([connectionId, calendarId]);
  let incomplete = partial;
  const events = [];
  for (const event of rows) {
    if (!isRecord(event) || !string(event.id)?.trim()) {
      incomplete = true;
      continue;
    }
    if (event.status === "cancelled") continue;
    if (event.status !== undefined && !string(event.status)) incomplete = true;
    const allDay = event.start?.date !== undefined || event.end?.date !== undefined;
    const field = allDay ? "date" : "dateTime";
    const dateShape = allDay ? calendarDate : calendarDateTime;
    const start = dateShape.safeParse(event.start?.[field]);
    const end = dateShape.safeParse(event.end?.[field]);
    if (!start.success || !end.success) {
      incomplete = true;
      continue;
    }
    const startAt = Date.parse(start.data);
    const endAt = Date.parse(end.data);
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || startAt < 0 || endAt < startAt) {
      incomplete = true;
      continue;
    }
    if (allDay || endAt <= now || endAt === startAt) continue;
    if (event.attendees !== undefined && (!Array.isArray(event.attendees) || !event.attendees.every(validAttendee))) incomplete = true;
    const people = attendeesOf(event);
    if (people.some(person => person.self === true && person.responseStatus === "declined")) continue;
    const where = locationOf(event);
    const who = namesOf(people).slice(0, 6);
    events.push({ key: createHash("sha256").update(`${reminderScope}\n${event.id}\n${startAt}`).digest("hex").slice(0, 32),
      calendarAccountKey: accountKey, calendarSourceKey: calendarSourceKey(connectionId, calendarId), title: titleOf(event, 160), start: startAt, end: endAt,
      ...(where ? { where: where.slice(0, 300) } : {}), ...(who.length ? { who } : {}) });
  }
  return { coverage: incomplete ? "partial" : "complete", events };
}

export const calendarEvents = (raw, connectionId, now) => decodeCalendarRead(raw, connectionId, now).events;

export function calendarRows(raw, account) {
  return unpackCalendar(raw).rows.flatMap(event => {
    if (!isRecord(event)) return [];
    const allDay = typeof event.start?.date === "string";
    const start = string(allDay ? event.start.date : event.start?.dateTime);
    const end = string(allDay ? event.end?.date : event.end?.dateTime);
    if (!start || event.status === "cancelled") return [];
    const people = attendeesOf(event);
    const mine = string(people.find(person => person.self === true)?.responseStatus);
    const where = locationOf(event);
    const who = namesOf(people).slice(0, 12);
    return [{ title: titleOf(event, 200), start, ...(end ? { end } : {}), ...(allDay ? { allDay: true } : {}),
      ...(who.length ? { with: who } : {}), ...(where ? { where: where.slice(0, 300) } : {}), ...(mine && mine !== "accepted" ? { hisResponse: mine } : {}),
      ...(account.label ? { calendar: account.label } : {}), ...(string(event.updated) ? { updated: event.updated } : {}), connectionId: account.connectionId, ...(account.calendarId ? { calendarId: account.calendarId } : {}), eventId: (string(event.id) ?? "").slice(0, 200) }];
  });
}

export function mergeCalendar(previous, events, now, { completeAccounts, completeSources, fullyCovered = true } = {}) {
  const before = new Map((previous?.events ?? []).map(event => [event.key, event]));
  const seen = new Set();
  const merged = events.filter(event => !seen.has(event.key) && seen.add(event.key)).map(event => {
    const old = before.get(event.key);
    const identities = old && Object.fromEntries(["calendarSourceKey", "calendarEventKey", "calendarReminderKey"]
      .filter(key => old[key] !== undefined).map(key => [key, old[key]]));
    return { ...identities, ...event, ...(old?.meeting !== undefined ? { meeting: old.meeting } : {}), ...(old?.reminded?.length ? { reminded: old.reminded } : {}),
      ...(old?.reminderAttempts?.length ? { reminderAttempts: old.reminderAttempts } : {}),
      ...(old?.prepped ? { prepped: true } : {}), ...(old?.debriefed ? { debriefed: true } : {}),
      ...(old?.prep ? { prep: old.prep } : {}), ...(old?.debrief ? { debrief: old.debrief } : {}) };
  });
  const retained = (previous?.events ?? []).filter(event => {
    if (seen.has(event.key)) return false;
    if (event.end <= now) return event.end > now - 6 * hour;
    if (event.calendarSourceKey) return !completeSources?.has(event.calendarSourceKey);
    return event.calendarAccountKey ? completeAccounts && !completeAccounts.has(event.calendarAccountKey) : !fullyCovered;
  });
  const all = [...retained, ...merged];
  const uncheckedSources = new Set(retained.filter(event => event.end > now && event.calendarSourceKey).map(event => event.key));
  const priority = event => {
    if (uncheckedSources.has(event.key)) return -1;
    if (event.end <= now) return 2;
    if (before.has(event.key) && event.meeting && event.start <= now + 2 * hour) return 0;
    return 1;
  };
  const selected = all.length > 20 ? all.sort((a, b) => priority(a) - priority(b) ||
    (a.end <= now && b.end <= now ? b.start - a.start : a.start - b.start)).slice(0, 20) : all;
  return { syncedAt: fullyCovered ? now : previous?.syncedAt ?? 0, events: selected.sort((a, b) => a.start - b.start) };
}

export function meetingPhaseOpen(event, kind, now) {
  if (!event?.meeting || !event.who?.length) return false;
  return kind === "prep" ? now >= event.start - 120 * minute && now <= event.start - 40 * minute
    : now >= event.end + 15 * minute && now <= event.end + 6 * hour;
}

const phaseDue = (event, kind, now) => meetingPhaseOpen(event, kind, now) &&
  !(kind === "prep" ? event.prepped : event.debriefed) &&
  (!event[kind] || (["pending", "retryable"].includes(event[kind].status) && event[kind].attempts < 2));
export const prepDue = (events, now) => events.find(event => phaseDue(event, "prep", now));
export const debriefDue = (events, now) => events.find(event => phaseDue(event, "debrief", now));

export const looksLikeMeeting = event => Boolean(event.who?.length) || /^https:/.test(event.where ?? "");
const windowFor = lead => Math.max(3, Math.min(6, lead / 2)) * minute;

export function dueReminders(events, leads, now) {
  return events.flatMap(event => (event.meeting && now < event.start ? leads.filter(lead => !(event.reminded ?? []).includes(lead) &&
    !event.reminderAttempts?.some(attempt => attempt.lead === lead) &&
    now >= event.start - lead * minute && now < event.start - lead * minute + windowFor(lead)).slice(-1).map(lead => ({ event, lead })) : []));
}

const key = text => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const openReplies = commitments => (commitments ?? []).filter(commitment => !commitment.doneAt)
  .sort((a, b) => levels.indexOf(a.level) - levels.indexOf(b.level) || a.since - b.since);

export function trackReply(commitments = [], { id, who, about, level, thread, remindAt, draft, since, kind, due }, now) {
  const retained = commitments.filter(commitment => !commitment.doneAt || commitment.doneAt >= now - 7 * day);
  const existingCommitment = retained.find(commitment => !commitment.doneAt && commitment.kind === kind &&
    ((thread && commitment.thread === thread && !kind) || (key(commitment.who) === key(who) && key(commitment.about) === key(about))));
  if (!existingCommitment && openReplies(retained).length >= maxReplies) return { error: "The list of replies he owes is full. Close the ones that are done first." };
  const nextCommitment = { ...(existingCommitment ?? { id: id ?? randomUUID(), since: since ?? now, nudges: 0 }), who, about, level, updatedAt: now,
    nextAt: remindAt ?? (due ? Math.max(now + hour, due - day) : existingCommitment && existingCommitment.level === level ? existingCommitment.nextAt : now + followUp[level]),
    ...(thread ? { thread } : {}), ...(draft ? { draft: true } : {}), ...(kind ? { kind } : {}), ...(due ? { due } : {}) };
  return { replies: [...retained.filter(commitment => commitment.id !== nextCommitment.id), nextCommitment].slice(-(maxReplies + 20)),
    item: nextCommitment, updated: Boolean(existingCommitment) };
}

export function changeReply(commitments = [], { id, action, level, until }, now) {
  const commitment = commitments.find(entry => entry.id === id && !entry.doneAt);
  if (!commitment) return { error: "That item is not open." };
  const nextCommitment = action === "done" ? { ...commitment, doneAt: now, updatedAt: now }
    : action === "snooze" ? { ...commitment, nextAt: until ?? now + day, updatedAt: now }
      : { ...commitment, level: level ?? commitment.level, nextAt: now + followUp[level ?? commitment.level], updatedAt: now };
  return { replies: commitments.map(entry => (entry.id === id ? nextCommitment : entry)), item: nextCommitment };
}

export const dueReplies = (commitments, now) => openReplies(commitments).filter(commitment => commitment.nextAt <= now);
export function urgency(commitment, now) {
  if (!commitment.due) return commitment.level;
  const pressing = now >= commitment.due ? "now" : commitment.due - now <= day ? "today" : commitment.level;
  return commitment.kind === "owed" && pressing === "now" ? "today" : levels.indexOf(pressing) < levels.indexOf(commitment.level) ? pressing : commitment.level;
}
export const nudged = (commitment, now) => ({ ...commitment, nudges: commitment.nudges + 1, updatedAt: now,
  nextAt: now + followUp[urgency(commitment, now)] * Math.min(4, 1 + Math.floor((commitment.nudges + 1) / 2)) * (commitment.kind === "owed" ? 3 : 1) });
export const nudgeKey = commitment => createHash("sha256").update(`reply\n${commitment.id}\n${commitment.nudges}`).digest("hex");

const sinceText = (from, now) => {
  const days = Math.floor((now - from) / day);
  return days >= 2 ? `${days} days` : days === 1 ? "a day" : `${Math.max(1, Math.round((now - from) / hour))} hours`;
};
const dueText = (commitment, zone) => (commitment.due ? `due ${new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", month: "short", day: "numeric" }).format(new Date(commitment.due))}` : "no date set");
export const replyLine = (commitment, now, zone = "UTC") => (commitment.kind === "promise" ? `You told ${commitment.who} you would ${commitment.about} (${dueText(commitment, zone)}${commitment.draft ? ", draft saved" : ""})`
  : commitment.kind === "owed" ? `${commitment.who} said they would ${commitment.about} (${dueText(commitment, zone)})`
    : `${commitment.who}: ${commitment.about} (waiting ${sinceText(commitment.since, now)}${commitment.draft ? ", draft saved" : ""})`);

export function taskListNote({ replies: commitments = [], todos = [], goals = [], meetings = [], now, zone }) {
  const clock = value => new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
  const head = "#".repeat(2) + " ";
  const openCommitments = openReplies(commitments);
  const part = (title, lines) => [head + title, "", ...(lines.length ? lines.map(line => `- ${line}`) : ["Nothing here."]), ""];
  return ["#" + " Alex's task list", "", `Kept by iPhone AI Agent. Last updated ${clock(now)}.`, "",
    ...levels.flatMap(level => {
      const repliesAtLevel = openCommitments.filter(item => !item.kind && item.level === level);
      return repliesAtLevel.length ? part(`Waiting on your reply: ${level.replace("_", " ")}`, repliesAtLevel.map(item => `${item.who}: ${item.about} (since ${clock(item.since)}${item.draft ? ", draft saved" : ""})`)) : [];
    }),
    ...(openCommitments.some(item => !item.kind) ? [] : part("Waiting on your reply", [])),
    ...part("You promised", openCommitments.filter(commitment => commitment.kind === "promise").map(promise => `${promise.who}: ${promise.about} (${dueText(promise, zone)}${promise.draft ? ", draft saved" : ""})`)),
    ...part("Promised to you", openCommitments.filter(commitment => commitment.kind === "owed").map(promise => `${promise.who}: ${promise.about} (${dueText(promise, zone)})`)),
    ...part("Your TODOs", todos.map(item => `${item.title}${item.due ? ` (due ${item.due})` : ""}${item.note ? `: ${item.note}` : ""}`)),
    ...part("Meetings coming up", meetings.filter(event => event.meeting && event.end > now).map(event => `${clock(event.start)}: ${event.title}${event.who?.length ? ` with ${event.who.join(", ")}` : ""}`)),
    ...part("Work the assistant has in hand", goals.filter(goal => ["active", "blocked"].includes(goal.status)).map(goal => `${goal.title} (${goal.status === "blocked" ? "waiting on you" : "in progress"})`)),
    ...part("Closed in the last week", commitments.filter(commitment => commitment.doneAt && commitment.doneAt >= now - 7 * day).map(commitment => `${commitment.who}: ${commitment.about}`)),
  ].join("\n");
}
