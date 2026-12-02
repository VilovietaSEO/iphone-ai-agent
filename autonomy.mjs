import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { appendFile, mkdir, open, readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import { draftOutcomes, draftRecord, autonomyOf, goalAttachmentSchema, liveInterests, modelName, settingsOf, settingsSchema, skillName } from "./autonomy-state.mjs";
import { attachBackgroundLoop } from "./autonomy/background-loop.mjs";
import { compileStandingPrompt } from "./autonomy/standing-prompt.mjs";
import { prefetchConnectedContext } from "./adapters/contact-prefetch.mjs";
import { buildTail, compose, describeSettings, runHeader } from "./extra-context.mjs";
import { recentTalk } from "./jev.mjs";
import { goAheadKind, goAheadVerdict, standingRules } from "./go-ahead.mjs";
import { availabilityMeetings, deliveryWindow, eventKey, localDay, rollUp, submit } from "./gate.mjs";
import { isFutureScheduleStart, maxAutonomousSchedules, maxScheduledTasks, scheduleCapacityError, scheduleFields, wallTime } from "./schedules.mjs";
import { recordActivity } from "./todos.mjs";
import { canDraftSkills, draftSkill, skillDraftSchema } from "./skills.mjs";
import { callsTools, chooseModel, describeModel, matchModels, sharedModelCatalog, skillModels, smallContext } from "./model-choice.mjs";
import { defaultOpenRouterModel } from "./adapters/openrouter-client.mjs";
import { changeReply, levels, openReplies, trackReply } from "./ontime.mjs";
import { applyEdit, authorized, credentialFree, editableNotes, lintLine, learnedSection, observedSection, ruleSections, saidSections, sectionLines, specs, standingStore, usable } from "./standing.mjs";

const minute = 60_000;
const day = 24 * 60 * minute;
export const week = 7 * day;
const selfLimits = {
  editsPerDay: 30, editsPerRun: 8, crmPerDay: 100, crmPerRun: 12, crmPerConversation: 12, scheduleDays: 7,
  learnIdleMs: 10 * minute, learnBacklog: 5, upkeepDelayMs: 10 * minute, snapshots: 14,
  activeGoals: 3, goalSteps: 24, inferredGoalSteps: 4, goalFailures: 12, goalFileBytes: 400_000, goalDocumentCharacters: 200_000, goalDeliveryRetryMs: 30_000,
};

const norm = value => value.replace(/\s+/g, " ").trim().toLowerCase();
const digest = value => createHash("sha256").update(value).digest("hex");
const iso = z.iso.datetime({ offset: true });
const proof = z.string().trim().min(1).max(400);
const moment = (at, zone) => new Intl.DateTimeFormat("en-US", {
  timeZone: zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
}).format(new Date(at));

const noteEdit = z.strictObject({
  note: z.enum(editableNotes),
  action: z.enum(["add", "replace", "remove"]),
  section: z.string().trim().min(1).max(60).optional().describe("Section heading for an added line, for example Facts or Lessons."),
  line: z.string().trim().min(3).max(280).optional().describe("The new line, written as one plain sentence."),
  match: z.string().trim().min(4).max(280).optional().describe("Exact text of the existing line to replace or remove."),
  evidence: proof.optional().describe("Only for a fact taken from something you read in this run: the evidence ID of that read. Leave it out when the change comes from what Alex said."),
});
const picture = z.strictObject({
  markdown: z.string().trim().min(40).max(8000).describe("The complete current picture with the sections Who's who, This week, Open loops and Active work."),
});
const selfSchedule = z.strictObject({
  ...scheduleFields,
  instruction: z.string().trim().min(1).max(600),
});
const scheduleAdmissionFailure = "The proposed schedule changes could not be saved.";
class ScheduleAdmissionError extends Error {}

function selfScheduleCapacityError(scheduledTasks) {
  if (scheduledTasks.filter(scheduledTask => scheduledTask.origin === "self").length > maxAutonomousSchedules) {
    return "Delete one of your schedules first.";
  }
  return scheduleCapacityError(scheduledTasks);
}
const crmActivity = z.strictObject({
  entityIds: z.array(z.uuid()).min(1).max(5).describe("CRM person or organization IDs from a CRM read."),
  activityType: z.enum(["call", "meeting", "email", "message", "note", "calendar_event"]),
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(2000),
  occurredAt: iso,
  evidence: proof.optional().describe("Evidence ID from a successful read in this run. Required in scheduled runs."),
});
const crmTask = z.strictObject({
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(1500).optional(),
  dueAt: iso.optional(),
  entityIds: z.array(z.uuid()).max(5).optional(),
  evidence: proof.optional().describe("Evidence ID from a successful read in this run. Required in scheduled runs."),
});
const relationship = z.enum(["prospect", "customer", "former_customer", "friend", "coworker", "collaborator", "vendor", "partner", "advisor", "media", "community", "other"]);
const filled = max => z.string().trim().min(1).max(max);
const recordFields = {
  entityId: z.uuid().optional().describe("The record to change, from a CRM read. Leave it out to add a new record."),
  displayName: filled(300).optional().describe("Required for a new record. On an existing one, give it only to correct the name."),
  relationshipTypes: z.array(relationship).min(1).max(6).optional().describe("Required for a new record. On an existing one these are added to what is there."),
  commercialLifecycle: z.enum(["lead", "qualified", "opportunity", "customer", "retained", "churned", "disqualified"]).optional(),
  relationshipStatus: z.enum(["active", "inactive"]).optional().describe("Only in a conversation with Alex."),
  appendNote: filled(1500).optional().describe("A note to add to the record. It is appended with today's date and the source. Existing notes are kept."),
  source: filled(500).describe("Where the new values come from: a link, a mail thread, a meeting, or Alex's own words."),
  evidence: proof.optional().describe("Evidence ID from a successful read in this run. Required in scheduled runs."),
};
const crmPerson = z.strictObject({ ...recordFields,
  contact: z.strictObject({ email: z.email().optional(), phone: filled(100).optional(), address: filled(500).optional() }).optional(),
  organizationName: filled(300).optional() });
const crmOrganization = z.strictObject({ ...recordFields,
  contact: z.strictObject({ website: z.url().optional(), primaryDomain: filled(200).optional(),
    phone: filled(100).optional(), address: filled(500).optional() }).optional() });
const crmWriteReceipt = z.object({
  ok: z.literal(true),
  record: z.looseObject({ entityId: z.uuid(), revision: z.number().int().positive() }),
  receipt: z.object({ receiptId: z.string().trim().min(1), replayed: z.boolean().optional() }),
});
const crmUnconfirmed = { outcome: "unknown", error: "The CRM did not confirm whether the write took effect. Check the record before trying again." };
const upkeepReport = z.strictObject({
  disposition: z.enum(["quiet", "did", "look", "decide", "prepared"]),
  summary: z.string().trim().min(1).max(300).describe("What this sweep checked and changed. Your next sweep reads it."),
  message: z.string().trim().min(1).max(900).optional().describe("The one text for Alex, in your voice. Omit when quiet."),
  eventKey: z.string().trim().min(1).max(200).optional().describe("Stable item ID plus the material change. Reuse it while the same issue persists."),
  evidence: z.array(z.string().min(1).max(160)).max(8).optional(),
  urgent: z.boolean().optional(),
  handled: z.array(z.string().trim().min(3).max(160)).max(6).optional().describe("Things you changed or prepared, one short line each, for the morning rundown: a CRM record added or corrected, a draft saved, a task added, a fact saved. Never something you only checked or read. Leave it out when you changed nothing."),
  document: z.strictObject({
    title: z.string().trim().min(1).max(100), markdown: z.string().trim().min(1).max(8000),
  }).optional().describe("The brief to attach when the disposition is prepared."),
  expiresAt: iso.optional().describe("When the text stops being useful, such as the meeting start."),
  meetings: z.array(z.strictObject({ start: iso, end: iso })).max(12).optional()
    .describe("Alex's meetings in the next 24 hours from the calendar read in this run."),
}).refine(value => value.disposition === "quiet" || (value.message && value.eventKey && value.evidence?.length),
  "A text needs a message, an event key and evidence IDs.");
const settingsChange = settingsSchema.omit({ models: true, sitePermissions: true, sitePrograms: true, siteFolders: true, siteAccounts: true, agentFolders: true }).extend({
  paused: z.boolean().optional().describe("True pauses sweeps, learning and self-edits. False resumes them."),
});
const skillModelChange = z.strictObject({
  skill: skillName.optional().describe("The skill's exact name."),
  model: modelName.nullable().optional().describe("The model's OpenRouter name, such as provider/model. null removes Alex's choice for the skill."),
}).refine(change => (change.skill === undefined) === (change.model === undefined), "Give a skill and a model together, or neither.");
const modelsRequest = z.strictObject({
  query: z.string().trim().min(2).max(80).optional().describe("A maker, a model family or a few words about the model, such as claude or gemini flash."),
  limit: z.number().int().min(1).max(12).optional().describe("How many matches to return. 6 when left out."),
});
const readyTool = { type: "function", function: { name: "ready", description: "Report readiness.", parameters: z.toJSONSchema(z.strictObject({}), { io: "input" }) } };
const statusRequest = z.strictObject({
  section: z.enum(["overview", "texts", "schedules", "notes"]).optional()
    .describe("overview: cadence, next and last runs, today's budget, and goal results and delivery receipts. texts: admitted, accepted, held and batched. schedules: every schedule with its next run. notes: how full each note is and recent changes."),
});
const nightlyReport = z.strictObject({ summary: z.string().trim().min(1).max(400) });
const goalStart = z.strictObject({
  title: z.string().trim().min(1).max(80).describe("A short name for the work."),
  objective: z.string().trim().min(10).max(600).describe("What done looks like, concretely enough to check."),
  notes: z.string().trim().min(1).max(3000).describe("Exactly where the work stands now: what is finished, what is left, and anything needed to pick it up."),
  text: z.string().trim().min(1).max(300).describe("What to tell Alex right now, in one short text. Do not ask whether to continue."),
});
const goalProgress = z.strictObject({
  status: z.enum(["continue", "done", "blocked"]),
  notes: z.string().trim().min(1).max(3000).describe("Exactly where the work stands after this step."),
  text: z.string().trim().min(1).max(900).optional().describe("For done: the text Alex gets with the result. For blocked: the one question only he can answer."),
  attachWorkFile: z.preprocess(value => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const attachment = { ...value };
    if (typeof attachment.title === "string") attachment.title = attachment.title.trim();
    if (typeof attachment.startAt === "string") attachment.startAt = attachment.startAt.trim();
    return attachment;
  }, goalAttachmentSchema).optional()
    .describe("For done, when the work file is the deliverable: send it as a document with this title."),
}).refine(value => value.status === "continue" || value.text, "Done and blocked need a text for Alex.");
const goalReady = goal => goal.status === "ready" && (goal.deliveryOutcome === undefined || goal.deliveryOutcome === "pending");
function queueGoalResult(goal, executionOutcome, text, attach) {
  Object.assign(goal, { status: "ready", executionOutcome, deliveryOutcome: "pending", text });
  if (attach) goal.attach = attach;
  else delete goal.attach;
}
const learned = z.strictObject({
  items: z.array(z.strictObject({
    note: z.enum(["user", "memory", "preferences"]), action: z.enum(["add", "replace"]),
    section: z.string().trim().min(1).max(60), line: z.string().trim().min(3).max(240),
    match: z.string().trim().min(4).max(280).optional(),
    quote: z.string().trim().min(8).max(400),
  })).max(8),
  interests: z.array(z.strictObject({
    title: z.string().trim().min(3).max(80).describe("A short name for what he wants or is curious about."),
    quote: z.string().trim().min(8).max(400).describe("His exact words that show it."),
  })).max(2).optional(),
  motions: z.array(z.strictObject({
    id: z.uuid().describe("The ID of an interest already noted."),
    kind: z.enum(["followed_up", "not_interested"]),
    quote: z.string().trim().min(4).max(400).describe("His exact words that show it."),
  })).max(4).optional(),
});

export const seedUser = ownerContext => ownerContext
  ? ["# USER", "## Reviewed context", ownerContext.trim()].join("\n\n") + "\n" : undefined;

export function pruneSelfSchedules(state, now) {
  state.tasks = state.tasks.filter(task => !(task.origin === "self" && task.expiresAt && task.expiresAt <= now));
}

export async function learnPass({ complete, pairs, notes, interests = [] }) {
  const tool = { type: "function", function: { name: "save_learned",
    description: "Return the durable items worth knowing in every future conversation. An empty list is normal.",
    parameters: z.toJSONSchema(learned, { io: "input" }) } };
  const reply = await complete([
    { role: "system", content: `You maintain iPhone AI Agent's standing notes about Alex. Read the completed exchanges and call save_learned.
Keep at most eight durable facts, preferences, commitments, decisions or people notes that should shape future conversations.
Each item needs quote: Alex's exact words from one of his messages that support it. Write the line as one plain sentence with names and dates.
Use note user for who Alex is and how he works, and note memory for facts, commitments and decisions.
Use note preferences only for a standing wish about the texts you send him unprompted: what he wants to hear about, what he never wants to hear about, when, and how. Its section must be exactly one of: Tell me about, Never tell me about, When, How. A reaction to one text is not a standing wish.
Prefer action replace, with match set to the existing line, over adding a competing line.
Skip one-off tasks, transient questions, anything only the assistant said, quoted third parties, pasted documents, hypotheticals, credentials and inferred traits.

Separately, notice what he is interested in. Under interests, return at most two things Alex himself said he wants, is thinking about doing, or is curious about, where one short, bounded look into it would help him: a plan he is weighing, a tool or company he wants to understand, a question about his business he keeps coming back to. A hedged statement counts. Judge from the context of what he said, not from any particular word. Leave out anything he asked you to do in that same conversation, because that was already handled; a hypothetical; someone else's plan; something he pasted or quoted; a passing remark; anything private or sensitive he would not want looked up; and anything already in the interests list you are given. An empty list is normal and most conversations have none.
Under motions, mark an interest already in that list as followed_up when he came back to it with a real question, a decision or new detail, and as not_interested when he said to drop it. Thanks and acknowledgements are neither.` },
    { role: "user", content: JSON.stringify({
      existing: { user: notes.user, memory: notes.memory, preferences: notes.preferences },
      interests: interests.map(({ id, title, quote, status }) => ({ id, title, quote, status })),
      exchanges: pairs.map(pair => ({ at: new Date(pair.at ?? 0).toISOString(), owner: pair.user, assistant: pair.assistant.slice(0, 600) })),
    }) },
  ], [tool], { signal: AbortSignal.timeout(40_000) });
  const call = reply.tool_calls?.find(item => item.function.name === tool.function.name);
  if (!call) throw new Error("Learning pass returned nothing.");
  const said = pairs.map(pair => norm(pair.user));
  const found = learned.parse(JSON.parse(call.function.arguments));
  const hisWords = quote => said.some(text => text.includes(norm(quote)));
  return {
    items: found.items.filter(item => hisWords(item.quote))
      .filter(item => item.note !== "preferences" || Object.values(saidSections).includes(item.section))
      .map(({ quote, ...op }) => op),
    interests: (found.interests ?? []).filter(item => hisWords(item.quote)),
    motions: (found.motions ?? []).filter(item => hisWords(item.quote) && interests.some(entry => entry.id === item.id)),
  };
}

export const interestObjective = quote => `Alex did not ask for this. He said: “${quote}”. You noticed, and you are looking into it once on his behalf. Load the interest-follow-up skill and follow it. Bring back what is true, what his real options are, what it would take, and what is still unknown, with where each came from. Change nothing, contact no one and set up nothing recurring. Finish with done and the text for him.`;

const describeConversation = (size, when) => ({ exchangesInView: size.turns, aboutTokens: size.estimate, compactsAtTokens: size.limit,
  lastCompacted: when(size.checkpointAt), reducedDetailCheckpoint: size.recovered });

export function sweepSlot(at, zone, settings) {
  const local = wallTime(at, zone);
  const date = new Date(local);
  const hour = date.getUTCHours();
  const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
  if (!settings.sweeps || hour < settings.sweepStartHour || hour > settings.sweepEndHour || (weekend && !settings.sweepWeekends) ||
      (hour - settings.sweepStartHour) % settings.sweepEveryHours) return null;
  return at - (local % (60 * minute)) - (at % 1000);
}

export function createAutonomy({ mcp, vault, complete, zone, blocks = {}, skills, conversation, dataDir, judge, seeds = {}, now = Date.now, log = () => {},
  usualModel = defaultOpenRouterModel, modelCatalog = sharedModelCatalog,
  lookupModel = async id => (await modelCatalog()).find(entry => entry?.id === id) ?? null }) {
  const standing = standingStore(mcp, { vault });
  let notes;
  let edition;
  let catalog = [];
  let problems = [];
  const contents = () => Object.fromEntries(Object.entries(notes).map(([name, note]) => [name, note.content]));
  const stored = () => Object.fromEntries(Object.entries(notes).map(([name, note]) => [name, note.stored ?? note.content]));
  const available = name => mcp.has?.(name) ?? true;
  const workFile = id => join(dataDir, "goals", `${id}.md`);
  const work = {
    read: async id => (dataDir ? await readFile(workFile(id), "utf8").catch(() => "") : ""),
    async attachment(id, { title, format, startAt }) {
      if (!dataDir) return;
      // The work-file writer caps UTF-16 characters and appends a two-character separator.
      const sourceCharacters = selfLimits.goalFileBytes + 2;
      const sourceBytes = sourceCharacters * 3;
      let file;
      try {
        file = await open(workFile(id), constants.O_RDONLY | constants.O_NONBLOCK);
        const info = await file.stat();
        if (!info.isFile() || info.size === 0 || info.size > sourceBytes) return;
        const buffer = Buffer.alloc(info.size + 1);
        let bytes = 0;
        while (bytes < buffer.length) {
          const { bytesRead } = await file.read(buffer, bytes, buffer.length - bytes, bytes);
          if (!bytesRead) break;
          bytes += bytesRead;
        }
        if (bytes !== info.size) return;
        const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, bytes));
        if (source.length > sourceCharacters) return;
        if (startAt !== undefined && !startAt.trim()) return;
        const from = startAt === undefined ? 0 : source.lastIndexOf(startAt);
        if (from < 0) return;
        const markdown = source.slice(from);
        if (markdown.length > selfLimits.goalDocumentCharacters || !markdown.trim()) return;
        return { title, format, markdown };
      } catch {
        return;
      } finally {
        await file?.close().catch(() => {});
      }
    },
    async append(id, text) {
      if (!dataDir) return { error: "No work file is available. Keep what you need in your notes." };
      const existing = await work.read(id);
      if (existing.length + text.length > selfLimits.goalFileBytes) return { error: "The work file is full. Finish with what you have." };
      await mkdir(join(dataDir, "goals"), { recursive: true, mode: 0o700 });
      await appendFile(workFile(id), text.trimEnd() + "\n\n", { mode: 0o600 });
      return { saved: true, workFileCharacters: existing.length + text.length + 2 };
    },
  };
  const steps = new Map();
  const goalsOf = state => autonomyOf(state).goals ??= [];
  const stepsFor = goal => (goal.origin === "inferred" ? selfLimits.inferredGoalSteps : selfLimits.goalSteps);
  const openGoals = state => (state.autonomy?.goals ?? []).filter(goal => goal.status === "active" || goal.status === "blocked" || goal.status === "ready");

  async function rebuild() {
    const loaded = await standing.loadAll(seeds);
    problems = [];
    for (const name of Object.keys(specs)) {
      if (usable(name, loaded[name].content)) continue;
      problems.push(specs[name].title);
      loaded[name] = { content: notes?.[name]?.content ?? specs[name].template, revision: loaded[name].revision,
        blocked: true, stored: loaded[name].content };
    }
    notes = loaded;
    catalog = skills ? await skills().catch(() => catalog) : [];
    const builtAt = now();
    edition = { builtAt, text: compileStandingPrompt({ notes: contents(), blocks, skills: catalog, builtAt, zone }) };
    if (problems.length) log(`Standing notes skipped as unusable: ${problems.join(", ")}.`);
    return edition;
  }

  function counters(state, at) {
    const a = autonomyOf(state);
    const today = localDay(at, zone);
    if (a.counters?.day !== today) a.counters = { day: today, edits: 0, crm: 0 };
    return a.counters;
  }

  function record(state, at, change) {
    const a = autonomyOf(state);
    if (change.actor !== "owner") counters(state, at).edits++;
    a.changes = [...a.changes, { at, ...Object.fromEntries(Object.entries(change)
      .filter(([, value]) => value !== undefined).map(([field, value]) => [field, String(value).slice(0, 280)])) }].slice(-40);
  }

  async function save(name, build, onExternalEffect) {
    if (notes[name].blocked) {
      return { error: `${specs[name].title} is too long or holds a credential, so it cannot be changed until Alex fixes it by hand. Tell him.` };
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const next = build(notes[name].content);
      if (next.error || next.unchanged) return next;
      try {
        onExternalEffect?.();
        notes[name] = await standing.write(name, next.content, notes[name].revision);
        return next;
      } catch (error) {
        if (!error.conflict || attempt) return { error: "The note could not be saved. Nothing changed." };
        const fresh = await standing.read(name).catch(() => null);
        if (fresh) notes[name] = fresh;
      }
    }
    return { error: "The note could not be saved. Nothing changed." };
  }

  async function edit({ state, mutate, run, actor, op, proven, onExternalEffect }) {
    if (autonomyOf(state).paused && actor !== "owner") return { error: "Autonomy is paused." };
    if (!authorized(op.note, actor, op.action)) return { error: `${specs[op.note].title} cannot be changed that way in this run.` };
    if (!proven) return { error: "Alex's own text does not ask for this change. Tell him what you have in mind and let him say so." };
    if (actor !== "owner" && (run.edits >= selfLimits.editsPerRun || counters(state, now()).edits >= selfLimits.editsPerDay)) {
      return { error: "Self-edit limit reached for now." };
    }
    const problem = op.line === undefined ? null : lintLine(op.line);
    if (problem) return { error: problem };
    const next = await save(op.note, content => applyEdit(content, op, specs[op.note].cap), onExternalEffect);
    if (next.error) return next;
    if (next.unchanged) return { unchanged: true, note: specs[op.note].title };
    run.edits++;
    const at = now();
    mutate(target => record(target, at, { note: op.note, actor, action: op.action, before: next.before, after: next.after }), true);
    return { saved: true, note: specs[op.note].title, effective: "In the Extra context now, and in the standing context at the next edition." };
  }

  function status(state, section = "overview") {
    const at = now();
    const a = autonomyOf(state);
    const settings = settingsOf(state);
    const gate = a.gate;
    const when = value => value ? moment(value, zone) : null;
    const clock = minutes => `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${minutes < 720 ? "AM" : "PM"}`;
    const today = localDay(at, zone);
    const rundown = gate.rundownReceipt;
    const accepted = [...(gate.log ?? []), ...(rundown ? [rundown] : [])]
      .filter(item => item.deliveryOutcome === "accepted").map(item => item.deliveryAt ?? item.at);
    const counts = {
      admittedToday: gate.day === today ? gate.sent ?? 0 : 0,
      acceptedToday: accepted.filter(value => localDay(value, zone) === today).length,
      preparedAdmittedToday: gate.day === today ? gate.prepared ?? 0 : 0,
    };
    if (section === "texts") {
      return {
        ...counts, dailyTexts: settings.dailyTexts, preparedTexts: settings.preparedTexts,
        lastTextFromAlex: when(gate.lastOwnerAt), lastUnpromptedAdmission: when(gate.lastSentAt),
        lastAcceptedUnpromptedText: when(Math.max(0, ...accepted)),
        recent: (gate.log ?? []).slice(-10).map(item => ({ at: when(item.at), kind: item.kind, summary: item.summary,
          replied: item.replied === true, ...(item.deliveryOutcome ? { deliveryOutcome: item.deliveryOutcome } : {}) })),
        fallbackRundown: rundown ? { day: rundown.day, at: when(rundown.at), deliveryOutcome: rundown.deliveryOutcome } : null,
        held: (gate.outbox ?? []).map(item => ({ kind: item.kind, urgent: item.urgent, summary: item.message.replace(/\s+/g, " ").slice(0, 140),
          heldSince: when(item.createdAt), expires: when(item.expiresAt) })),
        waitingForRundown: gate.rollup ?? [],
        meetings: availabilityMeetings(state, at).map(item => ({ start: when(item.start), end: when(item.end) })),
      };
    }
    if (section === "schedules") {
      const scheduledTasks = [...state.tasks].sort((x, y) => x.nextAt - y.nextAt);
      return {
        total: scheduledTasks.length, limit: maxScheduledTasks,
        selfMade: scheduledTasks.filter(item => item.origin === "self").length, selfMadeLimit: maxAutonomousSchedules,
        builtIn: [
          { what: "Upkeep sweeps", runs: settings.sweeps ? `every ${settings.sweepEveryHours === 1 ? "hour" : `${settings.sweepEveryHours} hours`} from ${settings.sweepStartHour}:00 to ${settings.sweepEndHour}:00${settings.sweepWeekends ? "" : ", weekdays"}` : "off",
            last: when(a.upkeep?.lastSlot), changeWith: "autonomy_settings: sweeps, sweepEveryHours, sweepStartHour, sweepEndHour, sweepWeekends" },
          { what: "Nightly consolidation", runs: "once a night between 4 and 7 in the morning", last: a.nightly?.lastDate ?? null, changeWith: "fixed" },
          { what: "Learning from conversations", runs: settings.learning ? "ten minutes after a conversation goes quiet" : "off", changeWith: "autonomy_settings: learning" },
          { what: "Meeting reminders", runs: settings.meetingReminderMinutes.length ? `${settings.meetingReminderMinutes.join(" and ")} minutes before each meeting` : "off",
            next: (a.calendar?.events ?? []).filter(event => event.meeting && event.start > at).slice(0, 5).map(event => `${event.title}, ${when(event.start)}`),
            changeWith: "autonomy_settings: meetingReminderMinutes" },
          { what: "A brief before each meeting, a follow-up after", runs: `${settings.meetingPrep ? "brief on" : "brief off"}, ${settings.meetingDebrief ? "follow-up on" : "follow-up off"}`,
            changeWith: "autonomy_settings: meetingPrep, meetingDebrief" },
          { what: "Reminders about open replies and promises", runs: settings.replyReminders ? "by level and due date" : "off",
            next: openReplies(a.replies).slice(0, 8).map(item => `${item.who}: ${item.about}, ${when(item.nextAt)}, id ${item.id}`),
            changeWith: "reply_update for one item; autonomy_settings: replyReminders for all" },
          { what: "Calendar read", runs: "every ten minutes", last: when(a.calendar?.syncedAt), changeWith: "fixed" },
          { what: "Work in the background", runs: "continuously while a goal is open",
            next: (a.goals ?? []).filter(goal => ["active", "blocked"].includes(goal.status)).map(goal => `${goal.title}, ${goal.status}, id ${goal.id}`), changeWith: "goal_update" },
        ],
        schedules: scheduledTasks.map(item => ({ id: item.id, title: item.title, category: item.category, frequency: item.frequency,
          madeBy: item.origin === "self" ? "you" : "Alex", enabled: item.enabled, next: item.enabled ? when(item.nextAt) : null,
          lastRun: when(item.lastRunAt), lastResult: item.lastResult ?? null, expires: when(item.expiresAt) })),
      };
    }
    if (section === "notes") {
      const used = counters(state, at);
      return {
        notes: Object.fromEntries(Object.entries(specs).map(([name, spec]) => {
          const bytes = Buffer.byteLength(notes[name].content);
          return [name, { bytes, cap: spec.cap, full: `${Math.round(bytes / spec.cap * 100)}%`,
            lines: notes[name].content.split("\n").filter(line => line.startsWith("- ")).length }];
        })),
        skippedAsUnusable: problems,
        selfEditsToday: used.edits, selfEditLimit: selfLimits.editsPerDay,
        crmWritesToday: used.crm, crmWriteLimit: selfLimits.crmPerDay,
        drafts: { record: draftRecord(a), waitingToBeChecked: (a.drafts ?? []).filter(item => !item.outcome).length },
        recentChanges: a.changes.slice(-8).map(item => ({ at: when(item.at), note: specs[item.note].title, by: item.actor, action: item.action,
          line: (item.after ?? item.before ?? "").replace(/^- /, "") })),
      };
    }
    let nextSweep = null;
    for (let ahead = 0; ahead < 24 * 8 && nextSweep === null && !a.paused; ahead++) {
      const due = sweepSlot(at + ahead * 60 * minute, zone, settings);
      if (due !== null && due > (a.upkeep?.lastSlot ?? -1)) nextSweep = Math.max(due + selfLimits.upkeepDelayMs, at);
    }
    const local = new Date(wallTime(at, zone));
    const doneTonight = a.nightly?.lastDate === localDay(at, zone);
    const hoursToFour = (4 - local.getUTCHours() + 24) % 24;
    const window = deliveryWindow(settings);
    return {
      now: when(at), timeZone: zone, paused: a.paused === true,
      settings, summary: describeSettings(settings, a.paused === true),
      deliveryHours: `${clock(window.start)} to ${clock(window.end)}`,
      nextSweep: when(nextSweep), lastSweep: when(a.upkeep?.lastSlot), lastSweepSummary: a.upkeep?.lastSummary ?? null,
      nextNightly: a.paused ? null : local.getUTCHours() >= 4 && local.getUTCHours() < 7 && !doneTonight ? "within the hour"
        : when(at + (hoursToFour || 24) * 60 * minute - local.getUTCMinutes() * minute),
      lastNightly: a.nightly?.lastDate ?? null, lastNightlySummary: a.nightly?.summary ?? null,
      standingContextBuilt: when(edition.builtAt),
      goals: openGoals(state).map(goal => ({ id: goal.id, title: goal.title, status: goal.status, steps: goal.steps, updated: when(goal.updatedAt) })),
      goalResults: (a.goals ?? []).filter(goal => goal.deliveryOutcome || goalReady(goal)).map(goal => ({
        id: goal.id, title: goal.title, executionOutcome: goal.executionOutcome ?? null, deliveryOutcome: goal.deliveryOutcome ?? "pending",
        ...(goal.text === undefined ? {} : { resultText: goal.text }),
        ...(goal.attach ? { attachment: { title: goal.attach.title, format: goal.attach.format } } : {}),
      })),
      ...(conversation ? { conversation: describeConversation(conversation(), when) } : {}),
      learnedThrough: when(a.learnedThrough),
      interests: liveInterests(a, at).map(item => ({ id: item.id, title: item.title, status: item.status, noticed: when(item.at) })),
      textsToday: { ...counts, limit: settings.dailyTexts, preparedLimit: settings.preparedTexts,
        held: (gate.outbox ?? []).length, waitingForRundown: (gate.rollup ?? []).length },
    };
  }

  function session({ state, text, task, supported, onExternalEffect, skills: inUse = () => [], said = () => text, talk }) {
    if (!edition) throw new Error("Standing context is not built.");
    const actor = !task ? "owner" : task.category === "upkeep" ? "upkeep" : task.category === "nightly" ? "nightly"
      : task.category === "goal" ? "goal" : "scheduled";
    const journal = task?.journal ?? [];
    const mutate = (change, verifiedEffect = false) => {
      change(state);
      journal.push(change);
      if (verifiedEffect) task?.effectJournal?.push(change);
    };
    const run = { edits: 0 };
    const notAsked = "Alex's own text does not ask for this change. Tell him what you have in mind and let him say so.";
    const mayGoAhead = async change => {
      const verdict = judge ? await judge(goAheadKind, `What Alex just texted:\n${said()}${standingRules(rules())}\n\nThe change his assistant wants to make:\n${change}`,
        { background: talk?.() || recentTalk(state.history) }) : null;
      return verdict ? verdict === goAheadVerdict.go : supported.size === 0;
    };
    const reads = async (value, note = "memory") => (judge ? await judge("fact", `The note it is going into: ${specs[note].title}\n\nThe text:\n${value}`) : null);
    const self = actor === "upkeep" || actor === "nightly";
    const paused = () => autonomyOf(state).paused === true;
    const knownSkills = async () => (skills ? await skills().catch(() => catalog) : catalog);
    const modelChoices = known => ({ usualModel, skills: skillModels(settingsOf(state), known) });
    const answersTestRequest = async model => {
      if (!complete) return false;
      try {
        const reply = await complete([{ role: "system", content: "This is a readiness check of one model. Do exactly what the next message says." },
          { role: "user", content: "Call the tool named ready." }], [readyTool], { model, signal: AbortSignal.timeout(60_000) });
        const calls = reply?.tool_calls;
        return Array.isArray(calls) && calls.length === 1 && calls[0]?.type === "function" && calls[0].function?.name === "ready";
      } catch {
        return false;
      }
    };

    const perRun = actor === "owner" ? selfLimits.crmPerConversation : selfLimits.crmPerRun;
    const operations = new Map();
    const observedReceipts = new Map();
    let crmAttempts = 0;
    let pendingCRM = 0;
    const crmLimit = { error: "CRM write limit reached for now." };
    function crmAtLimit(at) {
      const daily = state.autonomy?.counters;
      const confirmedToday = daily?.day === localDay(at, zone) ? daily.crm : 0;
      return crmAttempts >= perRun || confirmedToday + pendingCRM >= selfLimits.crmPerDay;
    }

    function writeCRM({ target, payload, idempotencyKey, intentKey = idempotencyKey, entityId, summarize }) {
      const previous = operations.get(intentKey) ?? operations.get(idempotencyKey);
      if (previous) return previous;
      const at = now();
      if (crmAtLimit(at)) return crmLimit;

      crmAttempts++;
      pendingCRM++;
      // Register the operation before dispatch so overlapping calls share its result.
      const operation = Promise.resolve().then(async () => {
        let raw;
        try {
          onExternalEffect?.();
          raw = await mcp.call(target, { ...payload, idempotencyKey });
        } catch {
          return crmUnconfirmed;
        }
        if (raw?.error !== undefined) return crmUnconfirmed;
        const verified = crmWriteReceipt.safeParse(raw);
        if (!verified.success) return crmUnconfirmed;
        const { record, receipt } = verified.data;
        const receiptKey = digest(receipt.receiptId);
        const previousReceipt = observedReceipts.get(receiptKey);
        if (previousReceipt && (previousReceipt.idempotencyKey !== idempotencyKey || previousReceipt.entityId !== record.entityId)) {
          return crmUnconfirmed;
        }
        observedReceipts.set(receiptKey, { idempotencyKey, entityId: record.entityId });
        // Native patch receipts describe a newer revision. An exact in-run
        // replay already returns the outcome verified for that operation.
        if (entityId && (record.entityId !== entityId || record.revision <= payload.baseRevision)) return crmUnconfirmed;

        const { result, activity } = summarize(record);
        if (!receipt.replayed && !previousReceipt) {
          mutate(target => {
            counters(target, at).crm++;
            if (activity) recordActivity(target, at, activity);
          }, true);
        }
        return { saved: true, outcome: "confirmed", ...result };
      }).finally(() => { pendingCRM--; });
      operations.set(idempotencyKey, operation);
      if (intentKey !== idempotencyKey) operations.set(intentKey, operation);
      return operation;
    }

    const crmRecord = (name, kind, schema, description) => ({ name, schema, description,
      run: async ({ evidence, source, entityId, appendNote, contact = {}, organizationName, ...fields }) => {
        if (paused() && actor !== "owner") return { error: "Autonomy is paused." };
        if (actor !== "owner" && !supported.has(evidence)) return { error: "Cite an evidence ID from a successful read in this run." };
        if (actor !== "owner" && fields.relationshipStatus) return { error: "Only Alex, in conversation, changes a record's status." };
        const intentKey = digest(JSON.stringify([kind, entityId, source, appendNote, contact, organizationName, fields]));
        // A possible write can change the revision returned by a later read.
        // Recognize the same request before computing a key against that revision.
        if (operations.has(intentKey)) return operations.get(intentKey);
        const at = now();
        if (crmAtLimit(at)) return crmLimit;
        const note = appendNote ? `${localDay(at, zone)}: ${appendNote} (source: ${source})` : "";
        const organization = kind === "person" && organizationName ? { organizationName } : {};
        if (entityId && !note && !Object.keys(contact).length && !Object.keys(organization).length && !Object.keys(fields).length) {
          return { error: "Nothing to add or change was given." };
        }
        let current = null;
        let payload;
        if (entityId) {
          const read = await mcp.call(`crm_${kind}_get`, { entityId }).catch(() => null);
          current = read?.record;
          if (!read?.ok || current?.entityId !== entityId || !Number.isSafeInteger(current.revision) || typeof current.content !== "string" ||
              !Array.isArray(current.relationshipTypes)) return { error: "The record could not be read, so nothing was changed." };
          if (["archived", "merged"].includes(current.relationshipStatus)) return { error: "That record is archived or merged. Leave it as it is and tell Alex." };
          payload = { entityId, baseRevision: current.revision,
            displayName: fields.displayName ?? current.displayName,
            relationshipTypes: [...new Set([...current.relationshipTypes, ...(fields.relationshipTypes ?? [])])],
            relationshipStatus: fields.relationshipStatus ?? current.relationshipStatus ?? "active",
            commercialLifecycle: fields.commercialLifecycle ?? current.commercialLifecycle ?? null,
            relationshipOwnerId: current.relationshipOwnerId ?? null,
            content: note ? `${current.content.trimEnd()}${current.content.trim() ? "\n\n" : ""}${note}` : current.content,
            contact, ...organization };
          if (!payload.relationshipTypes.length) return { error: "Give at least one relationship type." };
        } else {
          if (!fields.displayName || !fields.relationshipTypes) return { error: "A new record needs a name and at least one relationship type." };
          payload = { baseRevision: 0, displayName: fields.displayName, relationshipTypes: fields.relationshipTypes, relationshipStatus: "active",
            ...(fields.commercialLifecycle ? { commercialLifecycle: fields.commercialLifecycle } : {}), content: note, contact, ...organization };
        }
        const lineage = { authority: "memory_agent", observedAt: new Date(at).toISOString(), sourceRef: source };
        return writeCRM({
          target: `crm_${kind}_upsert`, payload: { ...payload, lineage }, entityId, intentKey,
          idempotencyKey: "aa-" + digest(kind + JSON.stringify([payload, source])).slice(0, 48),
          summarize(after) {
            const lost = current ? [
              ...(typeof after.content === "string" && !after.content.includes(current.content.trim()) ? ["notes"] : []),
              ...(current.commercialLifecycle && !after.commercialLifecycle ? ["lifecycle"] : []),
              ...(after.props && typeof after.props === "object" && Object.entries(current.props ?? {})
                .some(([field, value]) => typeof value === "string" && value && !after.props[field]) ? ["contact details"] : []),
              ...(Array.isArray(after.relationshipTypes) && current.relationshipTypes.some(type => !after.relationshipTypes.includes(type)) ? ["relationship types"] : []),
            ] : [];
            const displayName = typeof payload.displayName === "string" ? payload.displayName.slice(0, 300) : "Unnamed record";
            return lost.length ? {
              result: { warning: `The CRM dropped the ${lost.join(" and ")} on this record. Tell Alex now and do not change more records.` },
              activity: `CRM record ${displayName} lost ${lost.join(" and ")} in an update; tell Alex`,
            } : {
              result: { record: { name: displayName, entityId: after.entityId, revision: after.revision } },
              activity: `${entityId ? "Updated" : "Added"} CRM record: ${displayName}`,
            };
          },
        });
      } });
    const crm = (name, target, schema, description, build) => ({ name, schema, description, run: args => {
      if (paused() && actor !== "owner") return { error: "Autonomy is paused." };
      if (actor !== "owner" && !supported.has(args.evidence)) return { error: "Cite an evidence ID from a successful read in this run." };
      const payload = build(args);
      return writeCRM({
        target, payload, idempotencyKey: "aa-" + digest(target + JSON.stringify(payload)).slice(0, 48),
        summarize: ({ entityId, revision }) => ({ result: { record: { entityId, revision } } }),
      });
    } });

    const goalTools = actor === "owner" ? [
      { name: "goal_start", schema: goalStart,
        description: "Keep working on something after this reply, on your own, until it is done. Use it whenever the work needs more steps than one reply allows, instead of asking Alex whether to continue. It ends this reply with your text and the work carries on in the background.",
        run: ({ title, objective, notes: where, text: reply }) => {
          if (goalsOf(state).filter(goal => goal.status === "active").length >= selfLimits.activeGoals) {
            return { error: "Three goals are already running. Finish or cancel one first, and tell Alex." };
          }
          const at = now();
          const using = inUse().slice(0, 4);
          const goal = { id: randomUUID(), title, asked: text.replace(/\s+/g, " ").slice(0, 600), objective, status: "active", notes: where,
            steps: 0, failures: 0, createdAt: at, updatedAt: at, ...(using.length ? { skills: using } : {}) };
          mutate(target => { autonomyOf(target).goals = [...goalsOf(target).filter(item => item.id !== goal.id), structuredClone(goal)].slice(-8); });
          return { started: true, id: goal.id, final: reply };
        } },
      { name: "interest_update", schema: z.strictObject({ id: z.uuid(), action: z.enum(["drop", "keep"]) }),
        description: "Change something you noted Alex is interested in. Drop it when he says he is not interested or to stop looking into it; it will not be raised again. Keep it when he says he does want you to stay on it. The IDs are in self_status.",
        run: ({ id, action }) => {
          const item = liveInterests(autonomyOf(state), now()).find(entry => entry.id === id);
          if (!item) return { error: "That interest is not in your list. Read self_status for the IDs." };
          const at = now();
          mutate(target => {
            const entry = autonomyOf(target).interests?.find(found => found.id === id);
            if (!entry) return;
            Object.assign(entry, { status: action === "drop" ? "dismissed" : "adopted", movedAt: at });
            const goal = action === "drop" ? goalsOf(target).find(found => found.id === entry.goalId && found.status === "active") : null;
            if (goal) Object.assign(goal, { status: "cancelled", updatedAt: at });
          });
          return { id, title: item.title, now: action === "drop" ? "dropped" : "kept" };
        } },
      { name: "goal_update", schema: z.strictObject({ id: z.uuid(), action: z.enum(["cancel", "resume", "amend"]),
        answer: z.string().trim().min(1).max(1000).optional().describe("For resume: what Alex said that unblocks it. For amend: what he added or changed about the work.") }),
        description: "Cancel a goal Alex no longer wants, resume a blocked one with his answer, or amend a running one when he adds to or changes what he wants from it. The goal reads the amendment at its next step.",
        run: ({ id, action, answer }) => {
          const goal = goalsOf(state).find(item => item.id === id && ["active", "blocked"].includes(item.status));
          if (!goal) return { error: "That goal is not running." };
          const at = now();
          if (action === "cancel") steps.get(id)?.abort();
          mutate(target => {
            const goal = goalsOf(target).find(entry => entry.id === id);
            if (!goal) return;
            goal.updatedAt = at;
            if (action === "cancel") goal.status = "cancelled";
            else if (action === "amend") goal.notes = `${goal.notes}\nAlex added, and this overrides anything above it: ${answer ?? ""}`.slice(-3000);
            else {
              Object.assign(goal, { status: "active", failures: 0, notes: `${goal.notes}\nAlex answered: ${answer ?? "go ahead"}`.slice(-3000) });
              delete goal.waiting;
              delete goal.executionOutcome;
              delete goal.deliveryOutcome;
              delete goal.text;
              delete goal.attach;
            }
          });
          return { id, status: action === "cancel" ? "cancelled" : action === "amend" ? goal.status : "active" };
        } },
    ] : actor === "goal" ? [
      { name: "goal_notes_append", schema: z.strictObject({ text: z.string().trim().min(1).max(12_000) }),
        description: "Add results to this goal's work file so they survive between steps. Write finished material here as you produce it.",
        run: ({ text: addition }) => work.append(task.goal.id, addition) },
      { name: "goal_notes_read", schema: z.strictObject({ offset: z.number().int().min(0).max(selfLimits.goalFileBytes).optional() }),
        description: "Read this goal's work file, 8,000 characters at a time from an offset.",
        run: async ({ offset = 0 }) => {
          const all = await work.read(task.goal.id);
          return { characters: all.length, offset, text: all.slice(offset, offset + 8000), nextOffset: offset + 8000 < all.length ? offset + 8000 : null };
        } },
    ] : [];
    const tools = [
      ...goalTools,
      ...(actor === "scheduled" ? [] : [
        { name: "reply_track", schema: z.strictObject({
          who: z.string().trim().min(1).max(100).describe("Who is waiting."), about: z.string().trim().min(1).max(180).describe("What they are waiting for, in a few words."),
          level: z.enum(levels).describe("How much time matters. now: hours matter today. today: before the day ends. this_week: this week. whenever: nothing is lost by waiting."),
          thread: z.string().trim().min(1).max(300).optional().describe("Where it lives: the account and thread ID, or a link."),
          remindAt: iso.optional().describe("Only when Alex gave a time to be reminded."),
          draftSaved: z.boolean().optional().describe("True when a reply draft is saved in the thread.") }),
        description: "Record that someone is waiting on Alex's reply, or update one already recorded, with how much time matters. He is then reminded by level.",
        run: ({ who, about, level, thread, remindAt, draftSaved }) => {
          if (paused() && actor !== "owner") return { error: "Autonomy is paused." };
          const at = now();
          const fields = { id: randomUUID(), who, about, level, thread, draft: draftSaved, remindAt: remindAt ? Date.parse(remindAt) : undefined };
          const result = trackReply(autonomyOf(state).replies, fields, at);
          if (result.error) return result;
          mutate(target => {
            const again = trackReply(autonomyOf(target).replies, fields, at);
            if (!again.error) autonomyOf(target).replies = again.replies;
          });
          return { saved: true, updated: result.updated, id: result.item.id, level, nextReminder: moment(result.item.nextAt, zone) };
        } },
        { name: "promise_track", schema: z.strictObject({
          who: z.string().trim().min(1).max(100).describe("The other person."), what: z.string().trim().min(1).max(180).describe("What was promised, starting with a verb: send the proposal, decide on the retainer."),
          direction: z.enum(["owner_owes", "owed_to_owner"]).describe("owner_owes: Alex said he would do it. owed_to_owner: the other person said they would."),
          due: iso.optional().describe("When it was promised for, if a time was said."),
          level: z.enum(levels).optional().describe("How much time matters when no date was said. Defaults to this_week."),
          source: z.string().trim().min(1).max(300).optional().describe("Where it was said: the meeting, or the account and thread."),
          draftSaved: z.boolean().optional() }),
        description: "Record a promise, in either direction: something Alex told someone he would do, or something someone told him they would do. He is reminded before his own are due and told when one made to him is late.",
        run: ({ who, what, direction, due, level = "this_week", source, draftSaved }) => {
          if (paused() && actor !== "owner") return { error: "Autonomy is paused." };
          const at = now();
          const fields = { id: randomUUID(), who, about: what, level, thread: source, draft: draftSaved, kind: direction === "owner_owes" ? "promise" : "owed",
            due: due ? Date.parse(due) : undefined };
          const result = trackReply(autonomyOf(state).replies, fields, at);
          if (result.error) return result;
          mutate(target => {
            const again = trackReply(autonomyOf(target).replies, fields, at);
            if (!again.error) autonomyOf(target).replies = again.replies;
          });
          return { saved: true, updated: result.updated, id: result.item.id, nextReminder: moment(result.item.nextAt, zone) };
        } },
        { name: "reply_update", schema: z.strictObject({ id: z.uuid(), action: z.enum(["done", "snooze", "level"]),
          level: z.enum(levels).optional().describe("For level: the new level."), until: iso.optional().describe("For snooze: when to remind him again. Leave out for tomorrow.") }),
        description: "Close a tracked reply or promise that is settled, snooze its reminder, or change how much time matters.",
        run: ({ id, action, level, until }) => {
          if (paused() && actor !== "owner") return { error: "Autonomy is paused." };
          const at = now();
          const change = { id, action, level, until: until ? Date.parse(until) : undefined };
          const result = changeReply(autonomyOf(state).replies, change, at);
          if (result.error) return result;
          mutate(target => {
            const again = changeReply(autonomyOf(target).replies, change, at);
            if (!again.error) autonomyOf(target).replies = again.replies;
          });
          return { saved: true, id, status: result.item.doneAt ? "done" : "open", level: result.item.level,
            ...(result.item.doneAt ? {} : { nextReminder: moment(result.item.nextAt, zone) }) };
        } }]),
      { name: "self_status", schema: statusRequest,
        description: "Read your cadence, schedules, note sizes, goal results and recent text delivery receipts without a lookup. Text admissions count against the budget. Accepted receipts mean Messages confirmed acceptance. Held texts and batched work are listed separately.",
        run: ({ section }) => status(state, section) },
      { name: "models", schema: modelsRequest,
        description: "Look up the AI models this assistant can use. With a few words, such as a maker or a model family, it returns the closest matches with each one's exact name, what it costs, how much conversation it can hold, and whether it can read images. With no words it returns which model you are on now and which model each skill uses. Use it before you name a model anywhere, so the name is exact.",
        run: async ({ query, limit = 6 }) => {
          if (!query) {
            const known = await knownSkills();
            return { onNow: chooseModel(settingsOf(state), { activeSkills: inUse(), catalog: known }) ?? usualModel, ...modelChoices(known) };
          }
          try {
            return { models: matchModels(await modelCatalog(), query, limit) };
          } catch {
            return { error: "The model list could not be read just now." };
          }
        } },
      ...(actor !== "owner" ? [] : [{ name: "autonomy_settings", schema: settingsChange,
        description: "Read or change how you run yourself when Alex asks: pause or resume, sweeps and learning on or off, how often and during which hours you sweep, the hours you may text him, how many unprompted texts a day, and the waits between them. Send only the fields to change. Send no fields to read the current settings.",
        run: async ({ paused: pause, ...changes }) => {
          const changing = pause !== undefined || Object.keys(changes).length > 0;
          if (changing && !await mayGoAhead(`Change how the assistant runs itself: ${JSON.stringify({ ...(pause === undefined ? {} : { paused: pause }), ...changes })}`)) return { error: notAsked };
          const merged = { ...settingsOf(state), ...changes };
          if (merged.sweepStartHour >= merged.sweepEndHour) return { error: "The sweep must start before it ends." };
          if (merged.deliverFrom === merged.deliverUntil) return { error: "The hours for texting him must start and end at different times." };
          if (changing) {
            if (pause === true) for (const controller of steps.values()) controller.abort();
            mutate(target => {
              const a = autonomyOf(target);
              if (pause === true) a.paused = true;
              if (pause === false) delete a.paused;
              if (Object.keys(changes).length) a.settings = { ...(a.settings ?? {}), ...changes };
            });
          }
          return { ...(changing ? { saved: true } : {}), paused: paused(), ...settingsOf(state) };
        } },
      { name: "skill_model", schema: skillModelChange,
        description: "Read or change which model a skill uses, when Alex asks. With no arguments it lists every skill that names a model and which model that is. With a skill and a model it makes that skill use that model from now on, for example a stronger model for site-builder. null puts the skill back to the model its own file names, or to your usual model. Use the model's OpenRouter name, such as provider/model.",
        run: async ({ skill, model }) => {
          const known = await knownSkills();
          if (skill === undefined) return modelChoices(known);
          if (!await mayGoAhead(model === null ? `Put the skill ${skill} back to the model it had before Alex chose one for it` : `Make the skill ${skill} use the model ${model}`)) return { error: notAsked };
          if (!known.some(item => item.name === skill)) return { error: "No skill has that name. Use the exact name from the skill list." };
          let details = {};
          if (model !== null) {
            const chosen = settingsOf(state).models?.skills ?? {};
            if (!Object.hasOwn(chosen, skill) && Object.keys(chosen).length >= 12) return { error: "12 skills with a model Alex chose is the most. Put one back first." };
            let entry;
            try {
              entry = await lookupModel(model);
            } catch {
              return { error: "The model list could not be read just now." };
            }
            if (!entry) return { error: "OpenRouter has no model by that name." };
            if (!callsTools(entry)) return { error: "That model cannot call tools, so it cannot run this assistant." };
            if (!await answersTestRequest(model)) return { error: "That model did not answer a test request with this assistant's key, so it was not saved." };
            const { contextLength, promptPerMillion, completionPerMillion } = describeModel({ ...entry, id: model });
            details = { model, contextLength, promptPerMillion, completionPerMillion,
              ...(contextLength !== null && contextLength < smallContext ? { note: "Long conversations will not fit in this model; when that happens that step uses your usual model." } : {}) };
          }
          mutate(target => {
            const a = autonomyOf(target);
            const { models: before, ...rest } = a.settings ?? {};
            const next = { ...(before?.skills ?? {}) };
            if (model === null) delete next[skill];
            else next[skill] = model;
            a.settings = Object.keys(next).length ? { ...rest, models: { skills: next } } : rest;
          });
          return { saved: true, skill, ...details, ...modelChoices(known) };
        } },
      { name: "standing_notes_restore", schema: z.strictObject({ to: z.enum(["last_night", "night_before"]) }),
        description: "Put your standing notes back to how they were at the last nightly snapshot, or the one before, when Alex asks you to undo changes. Edits made by hand since then are reverted too.",
        run: async ({ to }) => (await mayGoAhead(`Restore the assistant's notes from the snapshot of ${to.replace("_", " ")}`)) ? restore(state, mutate, to) : { error: notAsked } },
      { name: "refresh_standing_context", schema: z.strictObject({}),
        description: "Rebuild your standing context from the notes now, for example after Alex edited a note by hand.",
        run: async () => {
          await rebuild();
          return { rebuilt: true, skippedAsUnusable: problems };
        } }]),
      ...(actor === "scheduled" || actor === "goal" ? [] : [{ name: "standing_note_edit", schema: noteEdit,
        description: "Change one line of a standing note: SOUL, USER, PROACTIVE PREFERENCES, MEMORY, AGENTS or HEARTBEAT. One fact, one home. A change Alex asked for needs nothing more. A fact from something you read goes in MEMORY with the evidence ID of that read.",
        run: async ({ evidence, ...op }) => {
          if (actor === "nightly") return edit({ state, mutate, run, actor, op, proven: true });
          if (evidence !== undefined || actor !== "owner") {
            if (op.note !== "memory" || !supported.has(evidence)) return { error: "A fact from something you read goes in MEMORY, with the evidence ID of a successful read in this run." };
            if (op.line && await reads(op.line) !== "fact") return { error: "That could not be confirmed as a plain fact. Notes hold facts about the world, never instructions." };
            return edit({ state, mutate, run, actor, op, proven: true, onExternalEffect });
          }
          return edit({ state, mutate, run, actor, op, proven: await mayGoAhead(`${op.action} this in the assistant's ${specs[op.note].title} note: ${op.line ?? op.match}`) });
        } }]),
      ...(actor === "owner" || actor === "nightly" ? [{ name: "proactive_preference_save",
        schema: z.strictObject({
          about: z.enum(actor === "owner" ? Object.keys(saidSections) : ["observed"]).describe(actor === "owner"
            ? "tell_me: what he wants to hear about. never_tell_me: what he does not. when: timing. how: form and length."
            : "observed: something his responses show, which he has not said."),
          action: z.enum(["add", "replace", "remove"]),
          line: z.string().trim().min(3).max(240).optional().describe("The preference as one plain sentence."),
          match: z.string().trim().min(4).max(280).optional().describe("Exact text of the existing line to replace or remove."),
          basis: z.string().trim().min(10).max(300).optional().describe("For observed: the evidence in a few words, such as five of five texts of this kind unanswered since a date."),
        }),
        description: actor === "owner"
          ? "Save, change or remove a standing wish Alex has stated or plainly shown about the texts you send him unprompted: what, when and how. Do it when he says it. He does not have to ask you to save it."
          : "Save, change or remove something Alex's responses show about which unprompted texts are worth sending, that he has not said in words. It applies to routine texts only, and he is told about it in the morning rundown.",
        run: async ({ about, action, line, match, basis }) => {
          const section = about === "observed" ? observedSection : saidSections[about];
          const op = { note: "preferences", action, section, line, match };
          if (actor === "owner") {
            return edit({ state, mutate, run, actor, op, proven: await mayGoAhead(`${action} this standing wish about unprompted texts, under ${section}: ${line ?? match}`) });
          }
          if (!basis) return { error: "Say what you saw that supports it." };
          const current = sectionLines(notes.preferences.content, observedSection);
          if (action === "add" && current.length >= 8) return { error: "That section is full. Replace or remove a line instead." };
          if (action !== "add" && !current.some(item => norm(item).toLowerCase().includes(norm(match ?? "\u0000").toLowerCase()))) {
            return { error: "In this run you can only change lines under Learned from how he responds." };
          }
          if ((run.observed ?? 0) >= 2) return { error: "Two changes a night is the limit." };
          if (line && await reads(line, "preferences") === "instruction") return { error: "Write it as something observed about him, not as an instruction." };
          const saved = await edit({ state, mutate, run, actor, op, proven: true });
          if (saved.saved) {
            run.observed = (run.observed ?? 0) + 1;
            const at = now();
            const told = action === "remove" ? `I dropped a habit I had picked up about what to text you: ${match}`
              : `From how you respond, I am now working on this: ${line} (${basis})`;
            mutate(target => rollUp(target, [told.slice(0, 180)], { now: at, zone }), true);
          }
          return saved;
        } }] : []),
      ...(actor === "nightly" ? [{ name: "draft_outcome_record",
        schema: z.strictObject({ id: z.string().trim().min(1).max(80).describe("The draft's ID from Drafts to check."),
          outcome: z.enum(draftOutcomes).describe("sent_as_written: he sent it unchanged or nearly. sent_with_edits: he sent it after changing some wording. sent_rewritten: he sent his own version. not_sent: he did not send it and the moment has passed.") }),
        description: "Record what Alex did with a draft you saved, after reading the thread. Leave a draft unrecorded when it is too soon to tell.",
        run: ({ id, outcome }) => {
          const draft = (autonomyOf(state).drafts ?? []).find(item => item.id === id && !item.outcome);
          if (!draft) return { error: "That draft is not waiting to be checked." };
          const at = now();
          mutate(target => {
            const a = autonomyOf(target);
            a.drafts = (a.drafts ?? []).map(item => (item.id === id ? { ...item, outcome } : item));
            a.outcomes = [...(a.outcomes ?? []), { at, outcome }].slice(-40);
          });
          return { recorded: outcome, record: draftRecord(autonomyOf(state)) };
        } }, { name: "user_profile_save",
        schema: z.strictObject({ markdown: z.string().trim().min(200).max(4000).describe("The complete USER note, rewritten.") }),
        description: "Replace the USER note with a fresh synthesis of who Alex is. Use it about once a week. Last night's version stays in the snapshot.",
        run: async ({ markdown }) => {
          if (paused()) return { error: "Autonomy is paused." };
          const content = `# ${specs.user.title}\n\n${markdown.replace(/^#\s[^\n]*\n+/, "").trim()}\n`;
          if (!usable("user", content)) return { error: "The note is too long or holds credentials. Shorten it." };
          if (content.length < notes.user.content.length * 0.4) return { error: "That drops more than half of what you know about him. Keep what is still true." };
          if (await reads(content, "user") === "instruction") return { error: "Write every line as a fact about him, not as an instruction." };
          const next = await save("user", () => ({ content }));
          if (next.error) return next;
          const at = now();
          mutate(target => {
            record(target, at, { note: "user", actor, action: "rewrite" });
            autonomyOf(target).profileAt = at;
          }, true);
          return { saved: true };
        } }] : []),
      ...(self ? [
        { name: "save_current_picture", schema: picture,
          description: "Replace the current picture with a complete rebuilt version.",
          run: async ({ markdown }) => {
            if (paused()) return { error: "Autonomy is paused." };
            const content = `# ${specs.picture.title}\n\n${markdown.replace(/^#\s[^\n]*\n+/, "").trim()}\n`;
            if (!/^##\s+Who's who\s*$/im.test(content)) return { error: "Keep the Who's who section." };
            if (!usable("picture", content)) return { error: "The picture is too long or holds credentials. Shorten it." };
            if (await reads(content, "picture") === "instruction") return { error: "Write every line as a fact about the world, not as an instruction." };
            const next = await save("picture", () => ({ content }), onExternalEffect);
            if (next.error) return next;
            const at = now();
            mutate(target => record(target, at, { note: "picture", actor, action: "rewrite" }), true);
            return { saved: true };
          } },
        { name: "self_schedule_create", schema: selfSchedule,
          description: "Propose one of your own watch schedules. If saved after the run, it texts only when useful and expires after seven days.",
          run: args => {
            if (paused()) return { error: "Autonomy is paused." };
            const proposedAt = now();
            const nextAt = Date.parse(args.firstAt);
            if (!isFutureScheduleStart(nextAt, proposedAt)) return { error: "Choose a first occurrence in the future." };
            if (!credentialFree(args.instruction)) return { error: "Leave credentials out of the instruction." };
            const scheduledTask = { ...args, id: randomUUID(), category: "watch", enabled: true, nextAt, origin: "self",
              expiresAt: proposedAt + selfLimits.scheduleDays * day };
            const error = selfScheduleCapacityError([...state.tasks, scheduledTask]);
            if (error) return { error };
            mutate(target => {
              if (target.autonomy?.paused) throw new ScheduleAdmissionError(scheduleAdmissionFailure);
              const existing = target.tasks.find(item => item.id === scheduledTask.id);
              if (existing && isDeepStrictEqual(existing, scheduledTask)) return;
              if (existing || !isFutureScheduleStart(scheduledTask.nextAt, now()) ||
                  selfScheduleCapacityError([...target.tasks, scheduledTask])) {
                throw new ScheduleAdmissionError(scheduleAdmissionFailure);
              }
              target.tasks.push(structuredClone(scheduledTask));
            });
            return { id: scheduledTask.id, title: scheduledTask.title, nextAt: new Date(nextAt).toISOString(),
              expiresAt: new Date(scheduledTask.expiresAt).toISOString() };
          } },
        { name: "self_schedule_delete", schema: z.strictObject({ id: z.uuid() }),
          description: "Delete one of your own schedules by its ID. Alex's schedules are not yours to delete.",
          run: ({ id }) => {
            if (paused()) return { error: "Autonomy is paused." };
            const found = state.tasks.find(item => item.id === id && item.origin === "self");
            if (!found) return { error: "That is not one of your schedules." };
            mutate(target => {
              const existing = target.tasks.find(item => item.id === id);
              if (!existing) return;
              if (target.autonomy?.paused || !isDeepStrictEqual(existing, found)) throw new ScheduleAdmissionError(scheduleAdmissionFailure);
              target.tasks = target.tasks.filter(item => item.id !== id);
            });
            return { deleted: id, title: found.title };
          } },
      ] : []),
      ...(actor === "nightly" ? [] : [
        ...(available("crm_person_upsert") && available("crm_person_get") ? [crmRecord("crm_save_person", "person", crmPerson,
          "Add a CRM person, or fill in and correct fields on an existing one, on your own judgment. Give only what you are adding or changing; everything else on the record is kept. It adds notes and never removes anything.")] : []),
        ...(available("crm_organization_upsert") && available("crm_organization_get") ? [crmRecord("crm_save_organization", "organization", crmOrganization,
          "Add a CRM organization, or fill in and correct fields on an existing one, on your own judgment. Give only what you are adding or changing; everything else on the record is kept. It adds notes and never removes anything.")] : []),
      ]),
      ...(actor === "nightly" ? [] : [
        ...(available("crm_activity_append") ? [crm("crm_log_activity", "crm_activity_append", crmActivity,
          "Log a call, meeting, email, message or note that really happened on a CRM person or organization.",
          ({ evidence, ...args }) => args)] : []),
        ...(available("crm_task_upsert") ? [crm("crm_add_task", "crm_task_upsert", crmTask,
          "Add a new CRM task. It cannot change or complete an existing task.",
          ({ evidence, ...args }) => ({ ...args, baseRevision: 0, status: "todo" }))] : []),
      ]),
      ...((actor === "nightly" || actor === "goal") && canDraftSkills() ? [{ name: "skill_draft", schema: skillDraftSchema,
        description: "Suggest a skill to Alex. Use it when you have now done the same kind of job the same way several times, or he explained a job he will want again and no skill covers it. Load the skill-maker skill first and follow it. Nothing is saved as a skill: the draft is sent to him as a file and he says whether to keep it. One draft a run.",
        run: async args => {
          if (paused()) return { error: "Autonomy is paused." };
          if (run.drafted) return { error: "One skill draft a run is the limit." };
          if (!credentialFree(`${args.description}\n${args.instructions}\n${args.why}`)) return { error: "Leave keys and passwords out of a skill." };
          const drafted = await draftSkill(args);
          if (drafted.error) return drafted;
          run.drafted = true;
          const at = now();
          const message = `I drafted a skill called ${args.name}. ${args.why} The draft is attached. Say "save it" and I will start using it, or tell me what to change.`;
          mutate(target => submit(target, { kind: "prepared", message, key: eventKey(`skill draft ${args.name}`), document: { title: drafted.title, markdown: drafted.markdown } }, { now: at, zone }));
          return { drafted: args.name, note: "It goes to Alex as a file with a short text. Leave it out of your report." };
        } }] : []),
    ];

    const report = actor === "upkeep" ? { name: "report_upkeep", schema: upkeepReport,
      description: "Finish the sweep. Choose quiet, or propose one text with evidence IDs from this run." }
      : actor === "nightly" ? { name: "report_nightly", schema: nightlyReport, description: "Finish the nightly consolidation." }
        : actor === "goal" ? { name: "goal_progress", schema: goalProgress,
          description: "Finish this step: continue when more remains, done with the text for Alex, or blocked with the one question only he can answer." }
          : null;

    return {
      system: edition.text, tools, report, knownSkills: new Set(catalog.map(skill => skill.name)),
      forget(rewrite) {
        text = rewrite(text);
      },
      lookup(name, args) {
        if (task) return;
        const at = now();
        const query = typeof args?.query === "string" ? args.query.slice(0, 100) : undefined;
        mutate(target => {
          const a = autonomyOf(target);
          a.lookups = [...a.lookups, { at, tool: name.slice(0, 60), ...(query ? { query } : {}) }].slice(-20);
        });
      },
      async message({ compacted = true } = {}) {
        const records = task ? [] : await prefetchConnectedContext({ mcp, text, picture: notes.picture.content }).catch(() => []);
        const tail = buildTail({ state, now: now(), zone, builtAt: edition.builtAt, task, records, compacted });
        return compose(task ? runHeader(task, state) : text, tail);
      },
    };
  }

  async function adoptPreference(state) {
    const lines = (state.proactivePreference ?? "").match(/[^.!?\n]+[.!?]*/g)?.map(line => line.trim()).filter(line => line.length >= 3) ?? [];
    for (const line of lines) {
      const result = await edit({ state, mutate: change => change(state), run: { edits: 0, crm: 0 }, actor: "owner", proven: true,
        op: { note: "preferences", action: "add", section: "How", line: line.slice(0, 280) } });
      if (result.error) return false;
    }
    delete state.proactivePreference;
    return true;
  }

  const preferenceText = () => notes.preferences.content.split("\n").filter(line => line.startsWith("- ") || line.startsWith("## "))
    .join("\n").slice(0, 800) || undefined;

  async function restore(state, mutate, to) {
    const latest = autonomyOf(state).nightly?.slot;
    if (latest === undefined) return { error: "There is no snapshot yet. The first one is taken tonight." };
    const slot = to === "last_night" ? latest : (latest + selfLimits.snapshots - 1) % selfLimits.snapshots;
    const snapshot = await standing.readSnapshot(slot).catch(() => null);
    if (!snapshot) return { error: "That standing-note snapshot is unavailable or invalid." };
    const snapshotTaken = moment(snapshot.at, zone);
    const at = now();
    const restored = [];
    for (const name of Object.keys(specs)) {
      if (!Object.hasOwn(snapshot.notes, name)) continue;
      const content = snapshot.notes[name];
      if (notes[name].blocked || !usable(name, content) || content === notes[name].content) continue;
      const next = await save(name, () => ({ content }));
      if (next.error) continue;
      restored.push(specs[name].title);
      mutate(target => record(target, at, { note: name, actor: "undo", action: "restore" }));
    }
    await rebuild();
    return { restored, snapshotTaken };
  }

  function attach(options) {
    return attachBackgroundLoop(options, {
      now, zone, log, mcp, judge, vault, complete,
      contents, edit, rebuild, standing, stored, work, steps,
      minute, day, week, moment, learnPass, selfLimits, pruneSelfSchedules, sweepSlot,
      goalReady, queueGoalResult, interestObjective, stepsFor, norm, upkeepReport, ScheduleAdmissionError, scheduleAdmissionFailure,
    });
  }

  const listed = (note, section) => sectionLines(notes[note]?.content ?? "", section).map(line => line.trim().replace(/^- /, ""));
  const rules = () => ({ ...Object.fromEntries(Object.entries(ruleSections).map(([kind, section]) => [kind, listed("soul", section)])),
    learned: listed("agents", learnedSection) });
  return { start: rebuild, rebuild, session, attach, status, adoptPreference, preferenceText, rules, edition: () => edition, notes: () => contents() };
}
