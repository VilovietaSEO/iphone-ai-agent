import { workVisibleDuringCleanup } from "../privacy/reviewed-work-cleanup.mjs";
import { z } from "zod";
import { goalKind, goalStatus } from "../autonomy/goals/goal.mjs";
import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";
import { durableKind } from "../durable-memory/durable-memory-schema.mjs";
import { exchangeId, exchangeSeq } from "../history/describe-exchange.mjs";
import { searchWords } from "../history/find-exchanges.mjs";
import { goalProgress, ongoingWork } from "../ongoing/describe-ongoing-work.mjs";

const localSources = ["memory", "history", "tasks"];
const sources = [...localSources, "meetings", "crm", "communications"];
const limit = 4;
const literalTopic = /^[\p{L}\p{M}\p{N} '’\-]+$/u;
const titleLimit = 160;
const summaryLimit = 400;
const tidy = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
const iso = value => {
  const time = typeof value === "string" ? Date.parse(value) : value;
  return Number.isFinite(time) && Math.abs(time) <= 8_640_000_000_000_000 ? new Date(time).toISOString() : undefined;
};

function item(title, summary, at, ref) {
  const preview = tidy(summary, summaryLimit);
  const observed = iso(at);
  return { title: tidy(title, titleLimit), ...(preview ? { summary: preview } : {}), ...(observed ? { at: observed } : {}), ref };
}

const unavailable = reason => ({ status: "unavailable", coverage: [reason], results: [] });
const available = (coverage, results, partial = false) => ({
  status: partial ? "partial" : "ok", coverage: [coverage], results,
});

function taskMatches(source, query, now, scrub) {
  const state = workVisibleDuringCleanup(source);
  const todos = state.todos ?? [];
  const replies = state.autonomy?.replies ?? [];
  const goals = state.autonomy?.goals ?? [];
  const goalsById = new Map(goals.map(goal => [goal.id, goal]));
  const todoById = new Map(todos.map(todo => [todo.id, todo]));
  const view = { ...state, todos: todos.filter(todo => todo.doneAt === undefined),
    autonomy: { ...state.autonomy, replies: replies.filter(reply => reply.doneAt === undefined) } };
  const ongoing = ongoingWork(view, now).map(work => ({
    ...work, note: todoById.get(work.id)?.note, at: work.nextAt ?? work.startedAt ?? todoById.get(work.id)?.updatedAt,
  }));
  const done = [
    ...todos.filter(todo => todo.doneAt !== undefined).map(todo => ({
      kind: "todo", id: todo.id, title: todo.title, note: todo.note, status: "done", at: todo.doneAt,
    })),
    ...replies.filter(reply => reply.doneAt !== undefined).map(reply => ({
      kind: reply.kind ?? "reply", id: reply.id, title: `${reply.who}: ${reply.about}`, status: "done", at: reply.doneAt,
    })),
    ...goals.filter(goal => goal.status === goalStatus.done || goal.status === goalStatus.cancelled)
      .map(goal => ({ kind: goal.kind === goalKind.loop ? "loop" : "goal", id: goal.id, title: goal.title,
        status: goal.status, at: goal.updatedAt })),
  ];
  const topic = query.normalize("NFKC").toLowerCase();
  const words = searchWords(topic);
  const terms = words.length ? words : (topic.match(/[\p{L}\p{M}\p{N}]{2,}/gu) ?? []);
  const safe = value => typeof value === "string" && durableTextIsSafe(value) && scrub(value) === value;
  return [...ongoing, ...done].flatMap(work => {
    const goal = work.kind === "goal" || work.kind === "loop" ? goalsById.get(work.id) : undefined;
    if (goal && !safe(work.title)) return [];
    const goalTerms = goal ? [goal.objective, goal.asked].filter(safe) : [];
    const haystack = [work.title, work.note, ...goalTerms].filter(Boolean).join(" ").normalize("NFKC").toLowerCase();
    const hits = terms.filter(word => haystack.includes(word)).length;
    const exact = work.id.toLowerCase() === topic;
    return exact || hits ? [{ work, goal, exact, hits }] : [];
  }).sort((a, b) => Number(b.exact) - Number(a.exact) || b.hits - a.hits).map(({ work, goal }) => {
    const outcome = goal?.executionOutcome;
    const progress = goal ? goalProgress(goal, now, { paused: state.autonomy?.paused }) : {};
    const { delivery } = progress;
    return item(work.title, [
      work.status.replaceAll("_", " "), work.note, outcome ? progress.coverage : progress.last, progress.next,
      outcome && `execution: ${outcome.replaceAll("_", " ")}`,
      delivery && `delivery: ${delivery}`,
    ].filter(Boolean).join(" · "), work.at, { provider: "local", type: work.kind, id: work.id });
  });
}

function projectConnected(raw) {
  if (!["ok", "partial", "unavailable"].includes(raw?.status) || !Array.isArray(raw.results) || !Array.isArray(raw.coverage)) {
    return unavailable("Connected search response was unavailable");
  }
  const coverage = raw.coverage.slice(0, 12).map(label => tidy(label, 160)).filter(Boolean);
  const results = raw.results.slice(0, limit).flatMap(row => {
    if (!tidy(row?.title, titleLimit) || !row.ref) return [];
    const { provider, type, id, connectionId, calendarId, threadId, channelId } = row.ref;
    if (![provider, type, id].every(value => typeof value === "string" && value.trim() && value.length <= 500)) return [];
    return [item(row.title, row.summary, row.at, {
      provider, type, id,
      ...(typeof connectionId === "string" && connectionId.length <= 500 ? { connectionId } : {}),
      ...(typeof calendarId === "string" && calendarId.length <= 500 ? { calendarId } : {}),
      ...(typeof threadId === "string" && threadId.length <= 500 ? { threadId } : {}),
      ...(typeof channelId === "string" && channelId.length <= 500 ? { channelId } : {}),
    })];
  });
  if (raw.status === "unavailable") return { status: raw.status, coverage, results: [] };
  if (!results.length && raw.results.length) return unavailable("Connected search response was unavailable");
  const clipped = raw.results.length > results.length || raw.coverage.length > coverage.length;
  return { status: clipped ? "partial" : raw.status, coverage, results };
}

export function createUnifiedRecallTool({
  store, transcript, state, connected, now = Date.now, allowConnected = () => false, scrub = value => value,
}) {
  async function search(source, query, kind, includeSuperseded) {
    if (source === "memory") {
      if (!store) return unavailable("Durable memory is unavailable");
      const matches = store.search({ query, kind, includeSuperseded, currentOnly: !includeSuperseded, limit: limit + 1 });
      return available(includeSuperseded ? "Durable facts including historical records" : "Current durable facts",
        matches.slice(0, limit).map(fact => item(fact.fact, `${fact.kind} · ${fact.status}`, fact.observedAt, {
          provider: "local", type: "durable_fact", id: String(fact.id),
          ...(fact.firstTurn ? { firstTurn: exchangeId(fact.firstTurn) } : {}),
          ...(fact.lastTurn ? { lastTurn: exchangeId(fact.lastTurn) } : {}),
        })), matches.length > limit);
    }
    if (source === "history") {
      if (!transcript) return unavailable("Chat history is unavailable");
      const matches = await transcript.search(query, limit + 1);
      const status = transcript.status?.();
      const readable = matches.slice(0, limit).filter(row => exchangeSeq(row.id) !== null);
      return available("Saved chat exchanges", readable.map(row => item(row.title, row.inside ?? row.summary, row.at,
        { provider: "local", type: "exchange", id: row.id })),
      matches.length > readable.length || Boolean(status?.rejectedActiveRows || status?.rejectedArchiveRows));
    }
    if (source === "tasks") {
      if (!state) return unavailable("Local tasks are unavailable");
      const matches = taskMatches(state, query, now(), scrub);
      return available("Current work and retained local completions", matches.slice(0, limit), matches.length > limit);
    }
    if (!literalTopic.test(query) || !/[\p{L}\p{N}]/u.test(query)) {
      return unavailable("Connected search needs a plain-text owner topic");
    }
    const approved = allowConnected(source, query);
    const providerScope = source === "communications" && Array.isArray(approved?.providers) && approved.providers.length &&
      approved.providers.every(provider => provider === "gmail" || provider === "slack");
    if (approved !== true && !providerScope) return unavailable("Connected search needs authorization in the current message");
    if (typeof connected?.[source] !== "function") return unavailable("Connected search is unavailable");
    const result = providerScope ? await connected[source](query, { providers: approved.providers }) : await connected[source](query);
    return projectConnected(result);
  }

  return {
    name: "recall_search",
    readOnly: true,
    outsideContent: true,
    schema: z.strictObject({
      query: z.string().trim().min(2).max(200),
      sources: z.array(z.enum(sources)).nonempty().max(sources.length)
        .refine(selected => new Set(selected).size === selected.length, "Choose each source once.").optional(),
      kind: z.enum(durableKind).optional(),
      includeSuperseded: z.boolean().optional(),
    }),
    description: "Look up current durable memory, saved chats and ongoing or recently completed work. Select meetings, CRM or communications only when the owner asks to search those connected sources. Results show each source's coverage and references for follow-up.",
    async run({ query, sources: selected = localSources, kind, includeSuperseded = false }) {
      if (!durableTextIsSafe(query) || scrub(query) !== query) {
        return { sources: selected.map(source => ({ source, ...unavailable("Protected search terms were withheld") })) };
      }
      const checked = await Promise.allSettled(selected.map(source => search(source, query, kind, includeSuperseded)));
      return { sources: checked.map((outcome, index) => ({
        source: selected[index], ...(outcome.status === "fulfilled" ? outcome.value : unavailable("Source could not be searched")),
      })) };
    },
  };
}
