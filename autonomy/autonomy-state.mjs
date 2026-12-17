import { calendarMoveReceiptSchema, calendarMoveSchema } from "./calendar-delivery.mjs";
import { offerRecordSchema } from "./offers/proactive-offers.mjs";
import { calendarSchema, commitmentRevision, trackedCommitmentSchema } from "./on-time.mjs";
import { z } from "zod";
import { savedVercelTargetSchema } from "../cloud/vercel-production-target.mjs";
import { packetNames } from "../packets/packet-registry.mjs";
import { goalSchema } from "./goals/goal.mjs";
import { modelReferencePattern } from "../models/model-choice.mjs";

const at = z.number().int().nonnegative();
const key = z.string().length(64);
const text = max => z.string().max(max);
const deliveryOutcome = z.enum(["attempted", "accepted", "unknown"]);
const gateMeetings = z.array(z.strictObject({ start: at, end: at })).max(24);
export const calendarCoverageMs = 18 * 60 * 60_000;

export const quietReviewReason = z.enum(["no_open_question", "already_handled", "no_material_change", "not_actionable"]);
const reviewReason = z.enum([...quietReviewReason.options, "source_unavailable", "evidence_missing", "decision_missing",
  "review_failed", "review_timed_out", "interest_inactive", "useful_finding", "new_owner_activity", "window_expired", "queue_full", "already_sent", "next_rundown"]);

export const messageKinds = ["did", "look", "decide", "prepared", "alert", "watch"];

const outboxItem = z.strictObject({
  id: z.uuid(), key, kind: z.enum(messageKinds),
  message: z.string().min(1).max(1200), urgent: z.boolean(),
  createdAt: at, expiresAt: at.optional(),
  interestGoalId: z.uuid().optional(), interestId: z.uuid().optional(),
  scheduleRun: z.strictObject({ id: z.uuid(), at }).optional(),
  reviewSlot: at.optional(),
  commitment: commitmentRevision.optional(),
  calendarMoves: z.array(calendarMoveSchema).min(1).max(5).optional(),
  offerIds: z.array(z.uuid()).min(1).max(2).optional(),
  document: z.strictObject({ title: z.string().min(1).max(100), markdown: z.string().min(1).max(8000) }).optional(),
});

export const modelName = z.string().regex(modelReferencePattern);
export const skillName = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
export const modelsSchema = z.strictObject({
  usual: modelName.optional(),
  skills: z.record(skillName, modelName).refine(chosen => Object.keys(chosen).length <= 12, "At most 12 skills can have their own model.").optional(),
});

export const settingsSchema = z.strictObject({
  tapbacks: z.boolean().optional(),
  sweeps: z.boolean().optional(),
  learning: z.boolean().optional(),
  dailyTexts: z.number().int().min(0).max(10).optional(),
  preparedTexts: z.number().int().min(0).max(6).optional(),
  cooldownMinutes: z.number().int().min(0).max(120).optional(),
  spacingMinutes: z.number().int().min(5).max(240).optional(),
  sweepEveryHours: z.number().int().min(1).max(8).optional(),
  sweepStartHour: z.number().int().min(5).max(12).optional(),
  sweepEndHour: z.number().int().min(12).max(22).optional(),
  sweepWeekends: z.boolean().optional(),
  deliverFrom: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional().describe("Earliest time you may text him unprompted, as 24-hour HH:MM."),
  deliverUntil: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional().describe("Latest time you may text him unprompted, as 24-hour HH:MM."),  meetingReminderMinutes: z.array(z.number().int().min(2).max(120)).max(3).optional().describe("How many minutes before each meeting to text him a reminder. An empty list turns meeting reminders off."),
  replyReminders: z.boolean().optional().describe("Whether to remind him about replies and promises that are open."),
  meetingPrep: z.boolean().optional().describe("Whether to prepare a brief before each meeting with other people."),
  meetingDebrief: z.boolean().optional().describe("Whether to follow up after each meeting: record what was promised, update the CRM and draft the follow-up."),
  interestFollowUps: z.boolean().optional().describe("Whether to look into something he says he is interested in, once, without being asked."),
  interestsPerDay: z.number().int().min(0).max(5).optional().describe("How many inferred interests you may add in a day."),
  goalCheckInEvery: z.number().int().min(4).max(96).optional().describe("How many steps of background work pass between the short updates you text him about it. 24 when he has not said."),
  goalStepsPerDay: z.number().int().min(4).max(1000).optional().describe("The most steps of background work you may run in one day, across all goals. This is the guard on what long work costs. Raise it when he says to go harder, lower it when he says to slow down."),
  models: modelsSchema.optional(),
  sitePermissions: z.strictObject({
    always: z.array(z.string().regex(/^[a-z0-9][a-z0-9._+-]{0,39}$/)).max(24).optional(),
    projects: z.record(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(48), z.array(z.string().regex(/^[a-z0-9][a-z0-9._+-]{0,39}$/)).max(24))
      .refine(held => Object.keys(held).length <= 60, "At most 60 projects can hold their own site permissions.").optional(),
  }).optional(),
  siteProductionTargets: z.record(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(48), savedVercelTargetSchema)
    .refine(held => Object.keys(held).length <= 60, "At most 60 projects can hold production permission.").optional(),
  sitePrograms: z.array(z.string().regex(/^[a-z0-9][a-z0-9._+-]{0,39}$/)).max(20).optional(),
  siteFolders: z.record(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(48), z.string().regex(/^\//).max(1024))
    .refine(held => Object.keys(held).length <= 30, "At most 30 folders can be named for the site tools.").optional(),
  siteAccounts: z.strictObject({ github: z.string().max(80).optional(), vercel: z.string().max(80).optional() }).optional(),
  agentFolders: z.array(z.strictObject({ computer: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(48), folder: z.string().regex(/^(?:\/|~(?:\/|$))[^\n\r\0]*$/).max(1024),
    access: z.enum(["read", "edit", "full"]) })).max(50).optional(),
  codingChatScopes: z.array(z.strictObject({ computer: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(48),
    agent: z.enum(["codex", "claude"]), endpoint: z.string().max(420), grant: z.string().regex(/^[0-9a-f]{32}$/) })).max(42).optional(),
});

export const maxDailyCheckIns = 2;

export const defaultSettings = {
  tapbacks: true, sweeps: true, learning: true, dailyTexts: maxDailyCheckIns, preparedTexts: 3, cooldownMinutes: 15, spacingMinutes: 20,
  sweepEveryHours: 1, sweepStartHour: 8, sweepEndHour: 17, sweepWeekends: true, deliverFrom: "08:00", deliverUntil: "21:00",
  meetingReminderMinutes: [30, 10], replyReminders: true, meetingPrep: true, meetingDebrief: true,
  interestFollowUps: true, interestsPerDay: 2, goalCheckInEvery: 24, goalStepsPerDay: 144,
};
export const settingsOf = state => {
  const saved = state.autonomy?.settings;
  return { ...defaultSettings, ...saved, dailyTexts: Math.min(saved?.dailyTexts ?? maxDailyCheckIns, maxDailyCheckIns) };
};

export const interestSchema = z.strictObject({
  id: z.uuid(), title: text(80), quote: text(400), at,
  status: z.enum(["inferred", "investigated", "adopted", "dismissed"]),
  goalId: z.uuid().optional(), movedAt: at.optional(),
});
const day = 86_400_000;
export const interestWindows = { inferred: 14 * day, investigated: 14 * day, adopted: 90 * day, dismissed: 30 * day };
export const liveInterests = (a, now) => (a?.interests ?? []).filter(item => now - (item.movedAt ?? item.at) < interestWindows[item.status]);

export const canReviewInterest = (state, id, now) => settingsOf(state).interestFollowUps &&
  liveInterests(state.autonomy, now).some(item => item.id === id && item.status !== "dismissed");

export const draftOutcomes = ["sent_as_written", "sent_with_edits", "sent_rewritten", "not_sent"];
export function draftRecord(a) {
  const recent = (a.outcomes ?? []).slice(-20);
  const count = outcome => recent.filter(item => item.outcome === outcome).length;
  return recent.length ? `Of your last ${recent.length} drafts he has dealt with: ${count("sent_as_written")} sent as you wrote them, ${count("sent_with_edits")} sent with edits, ${
    count("sent_rewritten")} rewritten, ${count("not_sent")} not used.` : null;
}

export const autonomySchema = z.strictObject({
  calendarMoveReceipts: z.array(calendarMoveReceiptSchema).max(96).optional(),
  paused: z.boolean().optional(),
  goals: z.array(goalSchema).optional(),
  interests: z.array(interestSchema).max(24).optional(),
  offers: z.array(offerRecordSchema).max(12).optional(),
  calendar: calendarSchema.optional(),
  calendarMoveReceipts: z.array(z.strictObject({
    event: z.string().regex(/^[a-f0-9]{64}$/u), start: at, end: at, updatedAt: at.optional(), attemptedAt: at,
  })).max(96).optional(),
  replies: z.array(trackedCommitmentSchema).max(50).optional(),
  settings: settingsSchema.optional(),
  learnedThrough: at.optional(),
  profileAt: at.optional(),
  tapbackOffUntil: at.optional(),
  drafts: z.array(z.strictObject({ id: z.string().min(1).max(80), at, account: z.string().max(200), thread: z.string().max(260).optional(),
    to: z.string().max(200).optional(), subject: z.string().max(200).optional(), body: z.string().max(600), by: z.string().max(20),
    outcome: z.enum(draftOutcomes).optional() })).max(12).optional(),
  outcomes: z.array(z.strictObject({ at, outcome: z.enum(draftOutcomes) })).max(40).optional(),
  changes: z.array(z.strictObject({
    at, note: z.enum(packetNames),
    actor: z.enum(["owner", "learn", "upkeep", "nightly", "undo"]),
    action: z.enum(["add", "replace", "remove", "rewrite", "restore"]),
    before: text(280).optional(), after: text(280).optional(),
  })).max(40).optional(),
  lookups: z.array(z.strictObject({ at, tool: text(60), query: text(100).optional() })).max(20).optional(),
  counters: z.strictObject({
    day: z.iso.date(), edits: z.number().int().nonnegative(), crm: z.number().int().nonnegative(),
  }).optional(),
  upkeep: z.strictObject({ lastSlot: at.optional(), lastSummary: text(300).optional() }).optional(),
  discretionaryReviews: z.array(z.strictObject({
    slot: at,
    outcome: z.enum(["started", "quiet", "queued", "incomplete", "interrupted", "skipped"]),
    finishedAt: at.optional(),
    sources: z.array(text(60)).max(8).optional(),
    reason: reviewReason.optional(),
    completedGoal: z.strictObject({ id: z.uuid(), updatedAt: at }).optional(),
    verifiedEvidence: z.strictObject({
      url: z.url().max(350), excerpts: z.array(text(220)).min(1).max(3), privacyRevision: at.optional(),
    }).optional(),
    delivery: z.enum(["attempted", "accepted", "unknown", "batched"]).optional(),
    deliveryAt: at.optional(),
  })).max(12).optional(),
  goalDay: z.strictObject({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), steps: z.number().int().nonnegative() }).optional(),
  nightly: z.strictObject({
    lastDate: z.iso.date().optional(), slot: z.number().int().min(0).max(13).optional(),
    summary: text(400).optional(),
  }).optional(),
  gate: z.strictObject({
    day: z.iso.date().optional(),
    sent: z.number().int().nonnegative().optional(),
    prepared: z.number().int().nonnegative().optional(),
    lastOwnerAt: at.optional(), lastSentAt: at.optional(), lastCheckInAt: at.optional(), rundownDay: z.iso.date().optional(),
    rundownReceipt: z.strictObject({ day: z.iso.date(), at, deliveryOutcome, deliveryAt: at }).optional(),
    keys: z.array(z.strictObject({ key, at })).max(120).optional(),
    outbox: z.array(outboxItem).max(12).optional(),
    rollup: z.array(text(180)).max(12).optional(),
    log: z.array(z.strictObject({
      at, kind: z.enum(messageKinds), summary: text(140), replied: z.boolean().optional(), checkIn: z.boolean().optional(),
      deliveryKey: z.uuid().optional(), deliveryOutcome: deliveryOutcome.optional(), deliveryAt: at.optional(),
      offerIds: z.array(z.uuid()).min(1).max(2).optional(),
      commitment: commitmentRevision.optional(),
      interestGoalId: z.uuid().optional(),
      scheduleRun: z.strictObject({ id: z.uuid(), at }).optional(),
    })).max(30).optional(),
    meetings: gateMeetings.optional(),
    upkeepMeetings: gateMeetings.optional(),
  }).optional(),
});

export const selfTaskFields = {
  origin: z.enum(["owner", "self"]).optional(),
  expiresAt: at.optional(),
  attempts: z.number().int().min(0).max(16).optional(),
  retryingSince: at.optional(),
};

export function autonomyOf(state) {
  const a = state.autonomy ??= {};
  a.changes ??= [];
  a.lookups ??= [];
  a.gate ??= {};
  return a;
}
