import { createReviewedPacketCleanup, packetCleanupResultVersion } from "../packets/reviewed-packet-cleanup.mjs";
import { createPacketCleanupFence, ownerContextSource, packetCleanupPath, taskListSource } from "../packets/packet-cleanup-fence.mjs";
import { packetSnapshotCount, packetSnapshotName } from "../packets/packet-snapshots.mjs";
import { createReviewedWorkCleanup, workVisibleDuringCleanup } from "../privacy/reviewed-work-cleanup.mjs";
import { createTaskListWriteFence } from "./task-list-write-fence.mjs";
import { goalProgress } from "../ongoing/describe-ongoing-work.mjs";
import { offerProposalSchema } from "./offers/proactive-offers.mjs";
import { respondToOfferTool } from "./offers/respond-to-offer.mjs";
import { createPublicResearchWorker, publicResearchReady } from "./research/public-research-worker.mjs";
import { demotePacketLine } from "../durable-memory/demote-packet-line.mjs";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomically } from "../memory/write-file-atomically.mjs";
import { draftOutcomes, draftRecord, autonomyOf, liveInterests, maxDailyCheckIns, modelName, settingsOf, settingsSchema, skillName } from "./autonomy-state.mjs";
import { attachBackgroundLoop } from "./background-loop.mjs";
import { goalCompletedForReview, goalReady, goalRevision, goalStatus, openGoals } from "./goals/goal.mjs";
import { stepLimits } from "./goals/goal-pace.mjs";
import { assignGoalBudget } from "./goals/assign-goal-budget.mjs";
import { stepReportSchema } from "./goals/goal-step-report.mjs";
import { createGoalWorkFile, workFileTools } from "./goals/goal-work-file.mjs";
import { startGoalTool } from "./goals/start-goal.mjs";
import { updateGoalTool } from "./goals/update-goal.mjs";
import { learnPackets } from "../packets/learn-packets.mjs";
import { packetSkillName } from "../packets/packet-registry.mjs";
import { renderPackets } from "../packets/render-packets.mjs";
import { systemText } from "../packets/system-text.mjs";
import { prefetchConnectedContext } from "../adapters/contact-prefetch.mjs";
import { buildTail, compose, describeSettings, runHeader } from "../packets/extra-context.mjs";
import { recentTalk } from "../permission/create-judge.mjs";
import { goAheadKind, goAheadVerdict, standingRules } from "../permission/create-go-ahead.mjs";
import { availabilityMeetings, deliveryWindow, eventKey, localDay, queuedReviewDelivery, rollUp, submit } from "./unprompted-text-gate.mjs";
import { discretionaryReviewSlot, isFutureScheduleStart, maxAutonomousSchedules, maxScheduledTasks, nextDiscretionaryReviewSlot, scheduleCapacityError, scheduleFields, wallTime } from "./schedules.mjs";
import { recordActivity } from "./todos.mjs";
import { canDraftSkills, draftSkill, skillDraftSchema } from "../skill-system/skills.mjs";
import { callsTools, chooseModel, describeModel, matchModels, modelReference, sharedModelCatalog, skillModels, smallContext, usualModelChoice, validModelId } from "../models/model-choice.mjs";
import { parseModelReference } from "../providers/parse-model-reference.mjs";
import { provider, providerDescriptors } from "../providers/provider-descriptors.mjs";
import { defaultOpenRouterModel } from "../providers/provider-descriptors.mjs";
import { changeReply, levels, openReplies, trackReply } from "./on-time.mjs";
import { applyEdit } from "../packets/apply-packet-edit.mjs";
import { authorized, credentialFree, usable } from "../packets/check-packet-usable.mjs";
import { editablePacketNames, learnedSection, observedSection, ruleSections, saidSections, contextPacketSpecs } from "../packets/packet-registry.mjs";
import { lintLine } from "../packets/lint-packet-line.mjs";
import { sectionLines } from "../packets/read-section-lines.mjs";
import { createPacketStore } from "../packets/create-packet-store.mjs";

const minute = 60_000;
const day = 24 * 60 * minute;
export const week = 7 * day;
const selfLimits = {
  editsPerDay: 30, editsPerRun: 8, crmPerDay: 100, crmPerRun: 12, crmPerConversation: 12, scheduleDays: 7,
  learnIdleMs: 10 * minute, learnBacklog: 5, upkeepDelayMs: 10 * minute, snapshots: packetSnapshotCount,
  inferredGoalLimit: 3, ...stepLimits, goalFailures: 12, goalFileBytes: 400_000, goalDocumentCharacters: 200_000, goalDeliveryRetryMs: 30_000,
  goalRecoveries: 3, stuckWaitMs: 2 * 60 * minute, waitTries: 72,
};

const norm = value => value.replace(/\s+/g, " ").trim().toLowerCase();
const digest = value => createHash("sha256").update(value).digest("hex");
const iso = z.iso.datetime({ offset: true });
const proof = z.string().trim().min(1).max(400);
const moment = (at, zone) => new Intl.DateTimeFormat("en-US", {
  timeZone: zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
}).format(new Date(at));

const packetEditSchema = z.strictObject({
  note: z.enum(editablePacketNames),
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
  offers: z.array(offerProposalSchema).max(3).optional()
    .describe("For the general sweep. Propose one draft or checklist when an open question, dependency or change makes it useful now. Cite exact excerpts from fresh direct reads. A draft stays private."),
  disposition: z.enum(["quiet", "did", "look", "decide", "prepared"]),
  summary: z.string().trim().min(1).max(300).describe("What this sweep checked and changed. Your next sweep reads it."),
  message: z.string().trim().min(1).max(900).optional().describe("The one text for Alex, in your voice. Omit when quiet."),
  eventKey: z.string().trim().min(1).max(200).optional().describe("Stable item ID plus the material change. Reuse it while the same issue persists."),
  evidence: z.array(z.string().min(1).max(160)).max(8).optional(),
  urgent: z.boolean().optional().describe("Only with decide, for a verified blocker that needs the owner before the next brief."),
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
  dailyTexts: z.int().min(0).max(maxDailyCheckIns).optional().describe("Daily limit for discretionary check-ins."),
  paused: z.boolean().optional().describe("True pauses sweeps, learning and self-edits. False resumes them."),
});
const skillModelChange = z.strictObject({
  skill: skillName.optional().describe("The skill's exact name."),
  model: modelName.nullable().optional().describe("The model name or provider:model. null removes Alex's choice for the skill."),
}).refine(change => (change.skill === undefined) === (change.model === undefined), "Give a skill and a model together, or neither.");
const modelsRequest = z.strictObject({
  provider: z.enum(Object.values(provider)).optional().describe("Name a configured provider to inspect its model list."),
  query: z.string().trim().min(2).max(80).optional().describe("A maker, a model family or a few words about the model, such as claude or gemini flash."),
  limit: z.number().int().min(1).max(12).optional().describe("How many matches to return. 6 when left out."),
});
const readyTool = { type: "function", function: { name: "ready", description: "Report readiness.", parameters: z.toJSONSchema(z.strictObject({}), { io: "input" }) } };
const statusRequest = z.strictObject({
  section: z.enum(["overview", "texts", "schedules", "notes", "reviews"]).optional()
    .describe("overview: cadence, next and last runs, today's budget, and current goal progress, next action and delivery receipts. texts: admitted, accepted, held and batched. schedules: every schedule with its next run. notes: how full each note is and recent changes. reviews: saved discretionary reviews and the next slot."),
});
const nightlyReport = z.strictObject({ summary: z.string().trim().min(1).max(400) });
export const seedUser = ownerContext => ownerContext
  ? ["# USER", "## Reviewed context", ownerContext.trim()].join("\n\n") + "\n" : undefined;

export function pruneSelfSchedules(state, now) {
  state.tasks = state.tasks.filter(task => !(task.origin === "self" && task.expiresAt && task.expiresAt <= now));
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

export function createAutonomy({ mcp, calendarReader, memoryPort, vault, complete, durableStore, backfillMemory, zone, playbooks = {}, skills, conversation, dataDir, judge, seeds = {}, now = Date.now, log = () => {},
  readOwnerContext, ownerContextStore, noteExports, replicated, conflictCopies, recordDiagnostic, discretionaryReviews = process.env.EA_DISCRETIONARY_REVIEWS === "1",
  captureRecentMemory, readRecentMemoryPending, recentMemorySignal,
  defaultProvider = provider.openrouter, usualModel = defaultOpenRouterModel, modelCatalog = sharedModelCatalog[defaultProvider],
  modelCatalogs = { [defaultProvider]: modelCatalog },
  lookupModel = async (id, providerId = defaultProvider) => (await modelCatalogs[providerId]?.())?.find(entry => entry.id === id) ?? null }) {
  const researchWorker = createPublicResearchWorker({ mcp, complete });
  const packetStore = createPacketStore(memoryPort ?? mcp, { vault });
  let packetTexts;
  let builtAt;
  let catalog = [];
  let problems = [];
  function packetContent(name, note) {
    if (suppressedPackets.has(name)) return contextPacketSpecs[name].template;
    if (name === "user" && note.revision === 0 && readOwnerContext) {
      const current = seedUser(readOwnerContext());
      return usable(name, current) ? current : contextPacketSpecs.user.template;
    }
    return note.content;
  }
  const readPacketTexts = () => Object.fromEntries(Object.entries(packetTexts).map(([name, note]) => [name, packetContent(name, note)]));
  const readStoredPacketTexts = () => Object.fromEntries(Object.entries(packetTexts).map(([name, note]) => [name, suppressedPackets.has(name) ? undefined : note.stored ?? packetContent(name, note)]));
  const available = name => mcp.has?.(name) ?? true;
  const work = createGoalWorkFile({ dataDir, limits: selfLimits });
  const steps = new Map();
  const taskListFence = createTaskListWriteFence(() => fenceEntries.some(item => item.name === taskListSource));
  const reviewedWorkCleanup = createReviewedWorkCleanup({ work, steps, taskListFence });
  let packetTail = Promise.resolve();
  let packetGeneration = 0;
  function withPacketState(operation) {
    const next = packetTail.then(operation);
    packetTail = next.catch(() => {});
    return next;
  }
  const taskListStore = (vault || memoryPort && memoryPort !== mcp) && createPacketStore(memoryPort ?? mcp, { vault, base: "executive-text" });
  const packetCleanup = createReviewedPacketCleanup(packetStore, ownerContextStore, noteExports, replicated, conflictCopies, taskListStore && {
    read: () => taskListStore.read(taskListSource),
    write: (content, revision) => taskListStore.write(taskListSource, content, revision),
  });
  const cleanupFence = dataDir ? createPacketCleanupFence(dataDir) : undefined;
  const suppressedPackets = new Set();
  let fenceEntries = [];
  function suppressEntries(entries) {
    for (const item of entries.filter(item => item.note)) {
      if (item.name === ownerContextSource) ownerContextStore?.suppress();
      else suppressedPackets.add(item.name);
    }
  }
  async function releaseFence({ stamp, signal }) {
    const entries = fenceEntries;
    if (!await packetCleanup.verify({ entries, stamp, signal, verifyReplica: replicated?.verifyHeldNote })) return false;
    signal?.throwIfAborted();
    try {
      await rebuildPackets({ strictExport: true, releaseEntries: entries, stamp });
      if (cleanupFence) await cleanupFence.clear(entries);
      fenceEntries = [];
      replicated?.releaseNotes(entries.map(({ name }) => packetCleanupPath(name)));
      return true;
    } catch (error) {
      suppressEntries(entries);
      throw error;
    }
  }
  const reviewedPacketCleanup = {
    review: options => withPacketState(() => {
      if (fenceEntries.length) throw new Error("A standing-note cleanup is already unresolved.");
      return packetCleanup.review(options);
    }),
    apply: options => withPacketState(async () => {
      if (fenceEntries.length) throw new Error("A standing-note cleanup is already unresolved.");
      await packetCleanup.apply({ ...options, async onWriting(entries) {
        if (cleanupFence) await cleanupFence.write(entries);
        fenceEntries = entries;
        packetGeneration++;
        suppressEntries(entries);
        if (entries.some(item => item.name === taskListSource)) await taskListFence.drain();
        await replicated?.holdNotes(entries.map(({ name }) => packetCleanupPath(name)), options.signal);
      } });
      if (fenceEntries.length && !await releaseFence(options)) throw new Error("The standing-note replacement could not be verified.");
    }),
    verifyInterruptedCleanup: options => withPacketState(() => releaseFence(options)),
  };
  const goalsOf = state => autonomyOf(state).goals ??= [];

  const packetsText = (checkpoint, { includeDurableMemory = true, inspect } = {}) => renderPackets({
    packetTexts: readPacketTexts(), skills: catalog, playbooks, checkpoint,
    durableMemory: includeDurableMemory ? durableStore?.stats() : undefined, inspect,
  });

  async function exportPacketsCopy(root, verify) {
    const dir = join(root, "memory", "export");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const path = join(dir, "context-packets.md");
    const content = packetsText();
    await writeFileAtomically(path, content);
    if (verify && await readFile(path, "utf8") !== content) throw new Error("The standing-note export could not be verified.");
  }

  function start() {
    return withPacketState(async () => {
      if (cleanupFence) fenceEntries = await cleanupFence.read();
      suppressEntries(fenceEntries);
      await rebuildPackets();
    });
  }

  function rebuild() {
    return withPacketState(() => rebuildPackets());
  }

  async function rebuildPackets({ strictExport = false, releaseEntries = [], stamp } = {}) {
    const loaded = await packetStore.loadAll(seeds);
    for (const item of releaseEntries) {
      if (!item.note || !Object.hasOwn(loaded, item.name)) continue;
      const current = loaded[item.name];
      if (packetCleanupResultVersion(stamp, item.name, current.revision ? current.content : null) !== item.stamp) {
        throw new Error("Standing notes changed during cleanup verification.");
      }
    }
    problems = [];
    for (const name of Object.keys(contextPacketSpecs)) {
      if (usable(name, loaded[name].content)) continue;
      problems.push(contextPacketSpecs[name].title);
      const prior = packetTexts?.[name];
      const canUsePrior = !strictExport && prior && (name !== "user" || !readOwnerContext || prior.revision > 0);
      loaded[name] = { content: canUsePrior ? prior.content : contextPacketSpecs[name].template, revision: loaded[name].revision,
        blocked: true, stored: loaded[name].content };
    }
    packetTexts = loaded;
    const owner = releaseEntries.find(item => item.note && item.name === ownerContextSource);
    if (owner) await ownerContextStore.restoreVisibility(content => packetCleanupResultVersion(stamp, owner.name, content) === owner.stamp);
    for (const item of releaseEntries) suppressedPackets.delete(item.name);
    catalog = skills ? await skills().catch(() => catalog) : [];
    builtAt = now();
    if (dataDir) {
      const exporting = exportPacketsCopy(dataDir, strictExport);
      await (strictExport ? exporting : exporting.catch(() => {}));
    }
    if (problems.length) log(`Context packets skipped as unusable: ${problems.join(", ")}.`);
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

  const priorPacketContext = { error: "The standing notes changed since this work started. Use the current notes." };
  function save(name, build, onExternalEffect, source = packetGeneration) {
    return withPacketState(() => source === packetGeneration ? savePacket(name, build, onExternalEffect) : priorPacketContext);
  }

  async function savePacket(name, build, onExternalEffect) {
    if (suppressedPackets.has(name)) return { error: "The note is unavailable during an unfinished cleanup." };
    if (packetTexts[name].blocked) {
      return { error: `${contextPacketSpecs[name].title} is too long or holds a credential, so it cannot be changed until Alex fixes it by hand. Tell him.` };
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const next = build(packetContent(name, packetTexts[name]));
      if (next.error || next.unchanged) return next;
      try {
        onExternalEffect?.();
        packetTexts[name] = await packetStore.write(name, next.content, packetTexts[name].revision);
        return next;
      } catch (error) {
        if (!error.conflict || attempt) return { error: "The note could not be saved. Nothing changed." };
        const fresh = await packetStore.read(name).catch(() => null);
        if (fresh) packetTexts[name] = fresh;
      }
    }
    return { error: "The note could not be saved. Nothing changed." };
  }

  async function edit({ state, mutate, run, actor, op, proven, onExternalEffect, source }) {
    if (autonomyOf(state).paused && actor !== "owner") return { error: "Autonomy is paused." };
    if (!authorized(op.note, actor, op.action)) return { error: `${contextPacketSpecs[op.note].title} cannot be changed that way in this run.` };
    if (!proven) return { error: "Alex's own text does not ask for this change. Tell him what you have in mind and let him say so." };
    if (actor !== "owner" && (run.edits >= selfLimits.editsPerRun || counters(state, now()).edits >= selfLimits.editsPerDay)) {
      return { error: "Self-edit limit reached for now." };
    }
    const problem = op.line === undefined ? null : lintLine(op.line);
    if (problem) return { error: problem };
    const demoting = actor === "nightly" && op.note === "memory" && op.action === "remove";
    const next = await save(op.note, content => {
      const change = applyEdit(content, op, contextPacketSpecs[op.note].cap);
      if (demoting && change.before && !demotePacketLine({ store: durableStore, before: change.before, content, observedAt: now() })) {
        return { error: "That line could not be kept in durable memory first." };
      }
      return change;
    }, onExternalEffect, source);
    if (next.error) return next;
    if (next.unchanged) return { unchanged: true, note: contextPacketSpecs[op.note].title };
    run.edits++;
    const at = now();
    mutate(target => record(target, at, { note: op.note, actor, action: op.action, before: next.before, after: next.after }), true);
    return { saved: true, note: contextPacketSpecs[op.note].title, effective: "In the Extra context now, and in your context packets on the next message." };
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
      admittedToday: gate.day === today ? (gate.sent ?? 0) + (gate.prepared ?? 0) : 0,
      acceptedToday: accepted.filter(value => localDay(value, zone) === today).length,
      preparedAdmittedToday: gate.day === today ? gate.prepared ?? 0 : 0,
    };
    function reviewStatus() {
      const recent = a.discretionaryReviews ?? [];
      const visibleGoals = workVisibleDuringCleanup(state).autonomy?.goals;
      const latest = recent.at(-1);
      const due = discretionaryReviewSlot(at, zone);
      const enabled = discretionaryReviews && !a.paused;
      return {
        status: !discretionaryReviews ? "disabled" : a.paused ? "paused" : "enabled",
        next: enabled ? when(nextDiscretionaryReviewSlot(at, zone)) : null,
        due: enabled && due !== null && (latest?.slot ?? -1) < due ? when(due) : null,
        recent: recent.slice(-6).map(item => {
          const queue = queuedReviewDelivery(state, item, { now: at, zone });
          const goal = item.completedGoal && visibleGoals?.find(goal => goal.id === item.completedGoal.id &&
            goal.updatedAt === item.completedGoal.updatedAt && goalCompletedForReview(goal));
          return {
            slot: when(item.slot), outcome: item.outcome, finished: when(item.finishedAt), sources: item.sources ?? [],
            ...(item.reason ? { reason: item.reason } : {}),
            ...(goal ? { completedGoal: goal.title } : {}),
            ...(item.delivery ? { delivery: item.delivery, deliveryAt: when(item.deliveryAt) } : {}),
            ...(queue ? { queue } : {}),
          };
        }),
        receiptMeaning: "Queue status reflects current saved delivery rules. Accepted means Messages accepted the send.",
      };
    }
    if (section === "reviews") return reviewStatus();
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
          ...(discretionaryReviews ? [{ what: "Discretionary reviews", runs: "six daytime slots from 8 a.m. to 8 p.m.",
            ...reviewStatus() }] : []),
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
            next: (a.goals ?? []).filter(goal => goal.status === goalStatus.active || goal.status === goalStatus.blocked).map(goal => `${goal.title}, ${goal.status}, id ${goal.id}`), changeWith: "goal_update" },
        ],
        schedules: scheduledTasks.map(item => ({ id: item.id, title: item.title, category: item.category, frequency: item.frequency,
          madeBy: item.origin === "self" ? "you" : "Alex", enabled: item.enabled, next: item.enabled ? when(item.nextAt) : null,
          lastRun: when(item.lastRunAt), lastResult: item.lastResult ?? null, expires: when(item.expiresAt) })),
      };
    }
    if (section === "notes") {
      const used = counters(state, at);
      return {
        notes: Object.fromEntries(Object.entries(contextPacketSpecs).map(([name, spec]) => {
          const bytes = Buffer.byteLength(packetTexts[name].content);
          return [name, { bytes, cap: spec.cap, full: `${Math.round(bytes / spec.cap * 100)}%`,
            lines: packetTexts[name].content.split("\n").filter(line => line.startsWith("- ")).length }];
        })),
        skippedAsUnusable: problems,
        selfEditsToday: used.edits, selfEditLimit: selfLimits.editsPerDay,
        crmWritesToday: used.crm, crmWriteLimit: selfLimits.crmPerDay,
        drafts: { record: draftRecord(a), waitingToBeChecked: (a.drafts ?? []).filter(item => !item.outcome).length },
        recentChanges: a.changes.slice(-8).map(item => ({ at: when(item.at), note: contextPacketSpecs[item.note].title, by: item.actor, action: item.action,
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
      standingContextBuilt: when(builtAt),
      goals: openGoals(state).map(goal => {
        const { nextAt, ...current } = goalProgress(goal, at, { paused: a.paused });
        return { id: goal.id, title: goal.title, status: goal.status, steps: goal.steps, updated: when(goal.updatedAt),
          ...current, ...(nextAt ? { nextAt: when(nextAt) } : {}),
          ...(goal.research ? { progress: goal.notes, research: { brief: goal.research.brief,
            items: goal.research.items.map(item => item.label), fields: goal.research.fields, sourceDomains: goal.research.sourceDomains } } : {}) };
      }),
      goalResults: (a.goals ?? []).filter(goal => goal.deliveryOutcome || goalReady(goal)).map(goal => ({
        id: goal.id, title: goal.title, executionOutcome: goal.executionOutcome ?? null, deliveryOutcome: goal.deliveryOutcome ?? "pending",
        ...(goal.text === undefined ? {} : { resultText: goal.text }),
        ...(goal.attach ? { attachment: { title: goal.attach.title, format: goal.attach.format } } : {}),
      })),
      ...(conversation ? { conversation: describeConversation(conversation(), when) } : {}),
      learnedThrough: when(a.learnedThrough),
      interests: liveInterests(a, at).map(item => ({ id: item.id, title: item.title, status: item.status, noticed: when(item.at) })),
      offers: (a.offers ?? []).filter(offer => offer.expiresAt > at).slice(-6).map(offer => ({
        id: offer.id, title: offer.title, status: offer.status, whyNow: offer.whyNow, deliverable: offer.deliverable,
        expires: when(offer.expiresAt), reason: offer.reason, position: offer.position,
      })),
      textsToday: { ...counts, limit: settings.dailyTexts, preparedLimit: settings.preparedTexts,
        held: (gate.outbox ?? []).length, waitingForRundown: (gate.rollup ?? []).length },
    };
  }

  const answersTestRequest = async (choice, signal) => {
    if (!complete) return false;
    try {
      const reply = await complete([{ role: "system", content: "This is a readiness check of one model. Do exactly what the next message says." },
        { role: "user", content: "Call the tool named ready." }], [readyTool], { ...choice, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000) });
      const calls = reply?.tool_calls;
      const tested = calls?.[0];
      if (!Array.isArray(calls) || calls.length !== 1 || tested?.type !== "function" ||
          tested.function?.name !== "ready" || typeof tested.id !== "string" || !tested.id.trim()) return false;
      return z.strictObject({}).safeParse(JSON.parse(tested.function.arguments)).success;
    } catch {
      return false;
    }
  };

  async function verifyUsualModel(model, signal) {
    const choice = parseModelReference(model, defaultProvider);
    const { label } = providerDescriptors[choice.provider];
    if (!modelCatalogs[choice.provider]) return { error: `${label} is not configured on this assistant.` };
    let entry;
    try { entry = await lookupModel(choice.model, choice.provider); }
    catch { return { error: `${label}’s model list could not be read. The usual model stayed the same.` }; }
    signal?.throwIfAborted();
    if (!entry || !validModelId(choice.provider, choice.model)) return { error: `${label} did not list that model.` };
    if (!callsTools(entry, choice.provider)) return { error: "That model does not support tools, so it cannot run this assistant." };
    if (!await answersTestRequest(choice, signal)) return { error: `${label} did not complete the tool-call check. The usual model stayed the same.` };
    signal?.throwIfAborted();
    return { confirmed: modelReference(choice) };
  }

  function session({ state, text, task, supported, crmEvidence, onExternalEffect, mayProceed, skills: inUse = () => [], said = () => text, talk, canStartGoal, signal }) {
    const packetSource = packetGeneration;
    if (!packetTexts) throw new Error("Context packets are not built.");
    const actor = !task ? "owner" : task.category === "upkeep" ? "upkeep" : task.category === "nightly" ? "nightly"
      : task.category === "goal" ? "goal" : "scheduled";
    const journal = task?.journal ?? [];
    const missingPacketSkill = (note, gated = ["nightly"]) => gated.includes(actor) && !inUse().includes(packetSkillName(note))
      ? { error: `Load the skill ${packetSkillName(note)} with load_skill first, then make this change.` } : null;
    const mutate = (change, verifiedEffect = false) => {
      change(state);
      journal.push(change);
      if (verifiedEffect) task?.effectJournal?.push(change);
    };
    const run = { edits: 0 };
    const notAsked = "Alex's own text does not ask for this change. Tell him what you have in mind and let him say so.";
    const mayGoAhead = async change => {
      if (await mayProceed?.()) return true;
      const verdict = judge ? await judge(goAheadKind, `What Alex just texted:\n${said()}${standingRules(rules())}\n\nThe change his assistant wants to make:\n${change}`,
        { background: talk?.() || recentTalk(state.history) }) : null;
      return verdict ? verdict === goAheadVerdict.go : supported.size === 0;
    };
    const reads = async (value, note = "memory") => (judge ? await judge("fact", `The note it is going into: ${contextPacketSpecs[note].title}\n\nThe text:\n${value}`) : null);
    const self = actor === "upkeep" || actor === "nightly";
    const paused = () => autonomyOf(state).paused === true;
    const currentSkills = async () => (skills ? await skills().catch(() => catalog) : catalog);
    const qualifiedModel = model => modelReference(parseModelReference(model, defaultProvider));
    const usualModelState = () => {
      const startupModel = modelReference({ provider: defaultProvider, model: usualModel });
      return { usualModel: settingsOf(state).models?.usual ?? startupModel, startupModel };
    };
    const modelChoices = known => ({
      usualModel: usualModelState().usualModel,
      skills: skillModels(settingsOf(state), known).map(choice => ({ ...choice, model: qualifiedModel(choice.model) })),
    });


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
          if (task?.checkCurrent && !(await task.checkCurrent())) return { error: "The scheduled work changed before this CRM update." };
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
        if (actor !== "owner" && !crmEvidence?.record({ evidence, source, appendNote, contact, organizationName, ...fields }, current)) {
          return { error: "Check the exact linked message and current CRM record. The supplied evidence did not verify this change. If the authoritative reads are blocked, report which reads you tried." };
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
      if (actor !== "owner" && !crmEvidence?.work(args)) {
        return { error: "Check the exact linked message and each CRM record for this action. The supplied evidence did not verify the action. If the authoritative reads are blocked, report which reads you tried." };
      }
      const payload = build(args);
      return writeCRM({
        target, payload, idempotencyKey: "aa-" + digest(target + JSON.stringify(payload)).slice(0, 48),
        summarize: ({ entityId, revision }) => ({ result: { record: { entityId, revision } } }),
      });
    } });

    const goalBackground = () => talk?.() || recentTalk(state.history);
    const assignBudget = (goal, owner) => assignGoalBudget({ judge, goal, background: goalBackground(),
      ...(owner ? { standing: `${goal.notes}\nCurrent start instruction: ${owner.slice(0, 1000)}` } : {}) });
    const goalStart = actor === "owner" ? startGoalTool({ state, mutate, text, ownerText: said, now, inUse, canStart: canStartGoal,
      judge: judge && ((owner, proposed, open) => judge("goal_intake",
        JSON.stringify({ owner, proposed, openGoals: open.map(({ title, asked, objective, ownerAmendment, kind, everyMinutes, status }, index) =>
          ({ number: index + 1, title, asked, objective, ownerAmendment, kind, everyMinutes, status })) }),
        { background: goalBackground() })),
      assignBudget, researchReady: () => Boolean(dataDir) && publicResearchReady(mcp) }) : undefined;
    const goalTools = goalStart ? [
      goalStart,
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
            const goal = action === "drop" ? goalsOf(target).find(found => found.id === entry.goalId && found.status === goalStatus.active) : null;
            if (goal) Object.assign(goal, { status: "cancelled", updatedAt: at });
          });
          return { id, title: item.title, now: action === "drop" ? "dropped" : "kept" };
        } },
      updateGoalTool({ state, mutate, now, steps, ownerText: said, canStart: canStartGoal, assignBudget,
        judgeStart: judge && ((owner, { title, asked, objective, ownerAmendment, kind, everyMinutes }) => judge("goal_activation",
          JSON.stringify({ owner, goal: { title, asked, objective, ownerAmendment, kind, everyMinutes } }), { background: goalBackground() })) }),
    ] : actor === "goal" ? workFileTools(work, task.goal.id, selfLimits, goalRevision(task.goal), task.signal) : [];
    const offerModel = settingsOf(state).models?.usual;
    const tools = [
      ...(actor === "owner" && complete && state.autonomy?.offers?.some(offer => offer.status === "offered" && offer.expiresAt > now())
        ? [respondToOfferTool({ state, now, mutate, ownerText: said, mcp, complete, signal, canStart: canStartGoal,
          model: offerModel ? parseModelReference(offerModel, defaultProvider) : undefined })] : []),
      ...goalTools,
      ...(actor === "scheduled" ? [] : [
        { name: "reply_track", schema: z.strictObject({
          who: z.string().trim().min(1).max(100).describe("Who is waiting."), about: z.string().trim().min(1).max(180).describe("What they are waiting for, in a few words."),
          level: z.enum(levels).describe("How much time matters. now: hours matter today. today: before the day ends. this_week: this week. whenever: nothing is lost by waiting."),
          thread: z.string().trim().min(1).max(300).optional().describe("Where it lives. For a verified Gmail thread, use gmail:<connectionId>:<threadId> so a later review can check the same account and thread. Otherwise use the original link."),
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
        description: "Read your cadence, schedules, note sizes, goal results and recent text delivery receipts without a lookup. Text admissions count against the budget. Accepted receipts mean Messages confirmed acceptance. Held texts and batched work are listed separately. Use reviews for discretionary daytime review receipts and the next slot.",
        run: ({ section }) => status(state, section) },
      { name: "models", schema: modelsRequest,
        description: "Look up the AI models this assistant can use. Search by maker or model family for exact model names, prices, context and image support. Use provider to inspect another configured provider. With no query it shows suggested models, the usual model and each skill's choice.",
        run: async ({ query, limit = 6, provider: requestedProvider }) => {
          const listedProvider = requestedProvider ?? usualModelChoice(settingsOf(state), defaultProvider)?.provider ?? defaultProvider;
          const descriptor = providerDescriptors[listedProvider];
          if (!modelCatalogs[listedProvider]) return { error: `${descriptor.label} is not configured on this assistant.` };
          const known = query ? [] : await currentSkills();
          let listed;
          try {
            listed = await modelCatalogs[listedProvider]();
          } catch {
            if (query) return { error: "The model list could not be read just now." };
          }
          if (query) return { provider: listedProvider, models: matchModels(listed, query, limit, listedProvider) };
          const onNow = chooseModel(settingsOf(state), { activeSkills: inUse(), catalog: known, defaultProvider }) ??
            { provider: defaultProvider, model: usualModel };
          const shortList = new Map(descriptor.shortList.map((id, index) => [id, index]));
          const rank = id => shortList.get(id) ?? (listedProvider === provider.xfield && /qwen.*(?:abliterat|uncensor)/i.test(id) ? -1 : Number.MAX_SAFE_INTEGER);
          const models = (listed ?? []).filter(entry => validModelId(listedProvider, entry.id) && callsTools(entry, listedProvider))
            .sort((first, second) => rank(first.id) - rank(second.id)).slice(0, limit).map(describeModel);
          return { provider: listedProvider, onNow: modelReference(onNow), ...modelChoices(known), models,
            ...(!listed ? { note: "The model list could not be read just now." } : {}) };
        } },
      ...(actor !== "owner" ? [] : [{
        name: "usual_model",
        schema: z.strictObject({ model: modelName.nullable().optional()
          .describe("Leave out the model to read the current choice. Use an exact provider:model to change it, or null to restore the startup choice.") }),
        description: "Read the assistant's usual and startup models without contacting a provider. When Alex asks in any words to switch, use the exact provider and model, checking the catalog when needed. Change only for an explicit request. The candidate must be listed and pass a tool call before it becomes the usual model.",
        async run({ model }) {
          if (model === undefined) return usualModelState();
          if (model !== null && !/^(?:openrouter|venice|xfield):/u.test(model)) return { error: "Choose an exact model from a configured provider." };
          if (!await mayGoAhead(model === null ? "Restore the assistant’s startup model" : `Switch the assistant’s usual model to ${model}`)) return { error: notAsked };
          const candidate = model === null ? {} : await verifyUsualModel(model, signal);
          if (candidate.error) return candidate;
          mutate(target => {
            const a = autonomyOf(target);
            const { models: before, ...rest } = a.settings ?? {};
            const models = { ...(before?.skills ? { skills: before.skills } : {}),
              ...(candidate.confirmed ? { usual: candidate.confirmed } : {}) };
            a.settings = Object.keys(models).length ? { ...rest, models } : rest;
          });
          return { saved: true, ...usualModelState() };
        },
      }, { name: "autonomy_settings", schema: settingsChange,
        description: "Read or change how you run yourself when Alex asks: pause or resume, sweeps and learning on or off, Tapbacks on or off when Alex asks to enable or disable message reactions, how often and during which hours you sweep, the hours you may text him, how many unprompted texts a day, the waits between them, how many steps of background work pass between your updates on it, and how many steps of it you may run in a day. Send only the fields to change. Send no fields to read the current settings.",
        run: async ({ paused: pause, ...changes }) => {
          const changing = pause !== undefined || Object.keys(changes).length > 0;
          if (Object.hasOwn(changes, "tapbacks") && task) return { error: "Change Tapbacks only in an owner conversation." };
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
        description: "Read or change which model a skill uses, when Alex asks. With no arguments it lists every skill that names a model and which model that is. With a skill and a model it makes that skill use that model from now on, for example a stronger model for site-builder. null puts the skill back to the model its own file names, or to your usual model. Use provider:model to choose a provider, or a bare name to keep the active provider.",
        run: async ({ skill, model }) => {
          const known = await currentSkills();
          if (skill === undefined) return modelChoices(known);
          if (!await mayGoAhead(model === null ? `Put the skill ${skill} back to the model it had before Alex chose one for it` : `Make the skill ${skill} use the model ${model}`)) return { error: notAsked };
          if (!known.some(item => item.name === skill)) return { error: "No skill has that name. Use the exact name from the skill list." };
          let details = {};
          if (model !== null) {
            const choice = parseModelReference(model, defaultProvider);
            const descriptor = providerDescriptors[choice.provider];
            if (!modelCatalogs[choice.provider] || !validModelId(choice.provider, choice.model)) {
              return { error: `${descriptor.label} has no model by that name.` };
            }
            const chosen = settingsOf(state).models?.skills ?? {};
            if (!Object.hasOwn(chosen, skill) && Object.keys(chosen).length >= 12) return { error: "12 skills with a model Alex chose is the most. Put one back first." };
            let entry;
            try {
              entry = await lookupModel(choice.model, choice.provider);
            } catch {
              return { error: "The model list could not be read just now." };
            }
            if (!entry) return { error: `${descriptor.label} has no model by that name.` };
            if (!callsTools(entry, choice.provider)) return { error: "That model cannot call tools, so it cannot run this assistant." };
            if (!await answersTestRequest(choice)) return { error: "That model did not answer a test request with this assistant's key, so it was not saved." };
            const { contextLength, promptPerMillion, completionPerMillion } = describeModel(entry);
            details = { model: modelReference(choice), contextLength, promptPerMillion, completionPerMillion,
              ...(contextLength !== null && contextLength < smallContext ? { note: "Long conversations will not fit in this model; when that happens that step uses your usual model." } : {}) };
          }
          mutate(target => {
            const a = autonomyOf(target);
            const { models: before, ...rest } = a.settings ?? {};
            const next = { ...(before?.skills ?? {}) };
            if (model === null) delete next[skill];
            else next[skill] = details.model;
            const models = { ...(before?.usual ? { usual: before.usual } : {}), ...(Object.keys(next).length ? { skills: next } : {}) };
            a.settings = Object.keys(models).length ? { ...rest, models } : rest;
          });
          return { saved: true, skill, ...details, ...modelChoices(known) };
        } },
      { name: "standing_notes_restore", schema: z.strictObject({ to: z.enum(["last_night", "night_before"]) }),
        description: "Put your context packets back to how they were at the last nightly snapshot, or the one before, when Alex asks you to undo changes. Edits made by hand since then are reverted too.",
        run: async ({ to }) => (await mayGoAhead(`Restore the assistant's notes from the snapshot of ${to.replace("_", " ")}`)) ? restore(state, mutate, to, packetSource) : { error: notAsked } },
      { name: "refresh_standing_context", schema: z.strictObject({}),
        description: "Rebuild your context packets now, for example after Alex edited a note by hand.",
        run: async () => {
          await rebuild();
          return { rebuilt: true, skippedAsUnusable: problems };
        } }]),
      ...(actor === "scheduled" || actor === "goal" ? [] : [{ name: "standing_note_edit", schema: packetEditSchema,
        description: "Change one line of a context packet: SOUL, USER, PROACTIVE PREFERENCES, MEMORY, AGENTS or HEARTBEAT. One fact, one home. A change Alex asked for needs nothing more. A fact from something you read goes in MEMORY with the evidence ID of that read.",
        run: async ({ evidence, ...op }) => {
          if (actor === "nightly") return missingPacketSkill(op.note) ?? await edit({ state, source: packetSource, mutate, run, actor, op, proven: true });
          if (evidence !== undefined || actor !== "owner") {
            if (op.note !== "memory" || !supported.has(evidence)) return { error: "A fact from something you read goes in MEMORY, with the evidence ID of a successful read in this run." };
            if (op.line && await reads(op.line) !== "fact") return { error: "That could not be confirmed as a plain fact. Notes hold facts about the world, never instructions." };
            return edit({ state, source: packetSource, mutate, run, actor, op, proven: true, onExternalEffect });
          }
          return edit({ state, source: packetSource, mutate, run, actor, op, proven: await mayGoAhead(`${op.action} this in the assistant's ${contextPacketSpecs[op.note].title} note: ${op.line ?? op.match}`) });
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
          const missing = missingPacketSkill("preferences");
          if (missing) return missing;
          const section = about === "observed" ? observedSection : saidSections[about];
          const op = { note: "preferences", action, section, line, match };
          if (actor === "owner") {
            return edit({ state, source: packetSource, mutate, run, actor, op, proven: await mayGoAhead(`${action} this standing wish about unprompted texts, under ${section}: ${line ?? match}`) });
          }
          if (!basis) return { error: "Say what you saw that supports it." };
          const current = sectionLines(packetTexts.preferences.content, observedSection);
          if (action === "add" && current.length >= 8) return { error: "That section is full. Replace or remove a line instead." };
          if (action !== "add" && !current.some(item => norm(item).toLowerCase().includes(norm(match ?? "\u0000").toLowerCase()))) {
            return { error: "In this run you can only change lines under Learned from how he responds." };
          }
          if ((run.observed ?? 0) >= 2) return { error: "Two changes a night is the limit." };
          if (line && await reads(line, "preferences") === "instruction") return { error: "Write it as something observed about him, not as an instruction." };
          const saved = await edit({ state, source: packetSource, mutate, run, actor, op, proven: true });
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
          const missing = missingPacketSkill("user");
          if (missing) return missing;
          if (paused()) return { error: "Autonomy is paused." };
          const content = `# ${contextPacketSpecs.user.title}\n\n${markdown.replace(/^#\s[^\n]*\n+/, "").trim()}\n`;
          if (!usable("user", content)) return { error: "The note is too long or holds credentials. Shorten it." };
          if (content.length < packetTexts.user.content.length * 0.4) return { error: "That drops more than half of what you know about him. Keep what is still true." };
          if (await reads(content, "user") === "instruction") return { error: "Write every line as a fact about him, not as an instruction." };
          const next = await save("user", () => ({ content }), undefined, packetSource);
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
            const missing = missingPacketSkill("picture", ["nightly", "upkeep"]);
            if (missing) return missing;
            if (paused()) return { error: "Autonomy is paused." };
            const content = `# ${contextPacketSpecs.picture.title}\n\n${markdown.replace(/^#\s[^\n]*\n+/, "").trim()}\n`;
            if (!/^##\s+Who's who\s*$/im.test(content)) return { error: "Keep the Who's who section." };
            if (!usable("picture", content)) return { error: "The picture is too long or holds credentials. Shorten it." };
            if (await reads(content, "picture") === "instruction") return { error: "Write every line as a fact about the world, not as an instruction." };
            const next = await save("picture", () => ({ content }), onExternalEffect, packetSource);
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
      description: "Finish the sweep. Choose quiet, propose one notice, or offer a specific draft or checklist grounded in fresh direct reads. An offer can accompany quiet when there is no separate notice." }
      : actor === "nightly" ? { name: "report_nightly", schema: nightlyReport, description: "Finish the nightly consolidation." }
        : actor === "goal" ? { name: "goal_progress", schema: stepReportSchema({ updateRequired: task.plan?.updateRequired, mustFinish: task.plan?.mustFinish }),
          description: "Finish this step: continue when more remains, with an update for Alex when this step asks for one or he should hear something now; done with the text for Alex; or blocked with the one question only he can answer." }
          : null;

    return {
      system: systemText, packetsText: (checkpoint, inspect) => packetsText(checkpoint, { includeDurableMemory: !task, inspect }), tools, report,
      ...(goalStart ? { continueInBackground: goalStart.continueInBackground } : {}),
      ...(actor === "owner" ? { usualModelState } : {}),
      forget(rewrite) {
        text = rewrite(text);
        for (const goal of state.autonomy?.goals ?? []) {
          if (!goal.handoff) continue;
          goal.title = rewrite(goal.title).slice(0, 80);
          goal.objective = rewrite(goal.objective).slice(0, 600);
          goal.notes = rewrite(goal.notes).slice(0, 3000);
          const checkpoint = goal.handoff.checkpoint;
          if (!checkpoint) continue;
          const todos = checkpoint.todos.filter(todo => rewrite(todo.title) === todo.title);
          if (todos.length < checkpoint.todos.length) {
            goal.handoff.checkpoint = { todos, partial: true };
          }
        }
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
      async message({ compacted = true, inspect } = {}) {
        const records = task ? [] : await prefetchConnectedContext({ mcp, text, picture: packetTexts.picture.content }).catch(() => []);
        const tail = buildTail({ state, now: now(), zone, task, records, compacted, inspect });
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

  const preferenceText = () => packetContent("preferences", packetTexts.preferences).split("\n").filter(line => line.startsWith("- ") || line.startsWith("## "))
    .join("\n").slice(0, 800) || undefined;

  function restore(state, mutate, to, source) {
    return withPacketState(() => source === packetGeneration ? restorePackets(state, mutate, to) : priorPacketContext);
  }

  async function restorePackets(state, mutate, to) {
    const latest = autonomyOf(state).nightly?.slot;
    if (latest === undefined) return { error: "There is no snapshot yet. The first one is taken tonight." };
    const slot = to === "last_night" ? latest : (latest + selfLimits.snapshots - 1) % selfLimits.snapshots;
    if (suppressedPackets.has(packetSnapshotName(slot))) return { error: "That snapshot is unavailable during an unfinished cleanup." };
    const snapshot = await packetStore.readSnapshot(slot).catch(() => null);
    if (!snapshot) return { error: "That standing-note snapshot is unavailable or invalid." };
    const snapshotTaken = moment(snapshot.at, zone);
    const at = now();
    const restored = [];
    for (const name of Object.keys(contextPacketSpecs)) {
      if (!Object.hasOwn(snapshot.notes, name)) continue;
      const content = snapshot.notes[name];
      if (packetTexts[name].blocked || !usable(name, content) || content === packetContent(name, packetTexts[name])) continue;
      const next = await savePacket(name, () => ({ content }));
      if (next.error) continue;
      restored.push(contextPacketSpecs[name].title);
      mutate(target => record(target, at, { note: name, actor: "undo", action: "restore" }));
    }
    await rebuildPackets();
    return { restored, snapshotTaken };
  }

  function attach(options) {
    return attachBackgroundLoop(options, {
      now, zone, log, recordDiagnostic, mcp, calendarReader, memoryPort: memoryPort ?? mcp, judge, vault, complete,
      readPacketTexts, edit, rebuild, work, steps, backfillMemory, taskListFence, packetWriteVersion: () => packetGeneration,
      snapshotPackets: slot => withPacketState(async () => {
        await rebuildPackets();
        if (suppressedPackets.has(packetSnapshotName(slot))) throw new Error("That snapshot is unavailable during an unfinished cleanup.");
        await packetStore.snapshot(slot, readStoredPacketTexts(), now());
      }),
      captureRecentMemory, readRecentMemoryPending, recentMemorySignal, discretionaryReviews,
      minute, day, week, moment, learnPackets, selfLimits, pruneSelfSchedules, sweepSlot,
      interestObjective, norm, upkeepReport, ScheduleAdmissionError, scheduleAdmissionFailure,
      runResearchItem: ({ settings, ...scope }) => researchWorker({ ...scope,
        model: settings.models?.usual ? parseModelReference(settings.models.usual, defaultProvider) : undefined }),
    });
  }

  const listed = (note, section) => sectionLines(packetTexts?.[note] ? packetContent(note, packetTexts[note]) : "", section).map(line => line.trim().replace(/^- /, ""));
  const rules = () => ({ ...Object.fromEntries(Object.entries(ruleSections).map(([kind, section]) => [kind, listed("soul", section)])),
    learned: listed("agents", learnedSection) });
  return { start, rebuild, session, attach, status, reviewedWorkCleanup, reviewedPacketCleanup, adoptPreference, preferenceText, rules, context: { systemText, packetsText }, notes: () => readPacketTexts() };
}
