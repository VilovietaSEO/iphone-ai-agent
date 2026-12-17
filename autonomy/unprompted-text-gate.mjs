import { rundownUnderCleanup, workUnderCleanup } from "../privacy/reviewed-work-cleanup.mjs";
import { claimCalendarMoves, pendingCalendarMoves } from "./calendar-delivery.mjs";
import { currentWakeCommitment } from "./wake-context.mjs";
import { offersFor } from "./offers/proactive-offers.mjs";
import { createHash, randomUUID } from "node:crypto";
import { autonomyOf, calendarCoverageMs, canReviewInterest, maxDailyCheckIns, settingsOf } from "./autonomy-state.mjs";
import { wallTime } from "./schedules.mjs";
import { goalNeedsReview } from "./goals/goal.mjs";

const minute = 60_000;
const day = 24 * 60 * minute;

export const gateLimits = {
  dailyBudget: maxDailyCheckIns,
  preparedBudget: 3,
  cooldownMs: 15 * minute,
  spacingMs: 20 * minute,
  replyWindowMs: 30 * minute,
  window: { start: 8 * 60, end: 21 * 60 },
};

export const eventKey = value => createHash("sha256").update(String(value).trim().toLowerCase()).digest("hex");
const local = (now, zone) => new Date(wallTime(now, zone));
export const localDay = (now, zone) => local(now, zone).toISOString().slice(0, 10);

export function reviewReceipt(state, item) {
  return item.reviewSlot === undefined ? undefined
    : state.autonomy?.discretionaryReviews?.find(review => review.slot === item.reviewSlot && review.outcome === "queued");
}

const minutesOf = clock => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
export const deliveryWindow = settings => {
  const { deliverFrom, deliverUntil } = { deliverFrom: "08:00", deliverUntil: "21:00", ...settings };
  return { start: minutesOf(deliverFrom), end: minutesOf(deliverUntil) };
};

const activeMeetings = (meetings, now) => (Array.isArray(meetings) ? meetings : []).filter(item =>
  Number.isSafeInteger(item?.start) && Number.isSafeInteger(item?.end) && item.start >= 0 &&
  item.end > now && item.end > item.start && item.end - item.start <= 12 * 60 * minute)
  .map(({ start, end }) => ({ start, end })).sort((a, b) => a.start - b.start).slice(0, 24);

function calendarCoveredUntil(calendar, now) {
  const syncedAt = calendar?.syncedAt;
  return Number.isSafeInteger(syncedAt) && syncedAt > 0 && syncedAt <= now ? syncedAt + calendarCoverageMs : 0;
}

export function availabilityMeetings(state, now) {
  const { calendar, gate } = state.autonomy ?? {};
  const events = Array.isArray(calendar?.events) ? calendar.events : [];
  const verified = activeMeetings(events.filter(event => event?.meeting === true), now);
  const coveredUntil = calendarCoveredUntil(calendar, now);
  // Complete Calendar coverage can disprove fallback only through the queried horizon.
  const fallback = activeMeetings(gate?.upkeepMeetings ?? gate?.meetings, now)
    .map(item => coveredUntil > now ? { ...item, start: Math.max(item.start, coveredUntil) } : item)
    .filter(item => item.end > item.start);
  const byInterval = new Map([...verified, ...fallback].map(item => [`${item.start}:${item.end}`, item]));
  return [...byInterval.values()].sort((a, b) => a.start - b.start);
}

export function projectGateMeetings(state, now) {
  const { calendar, gate } = autonomyOf(state);
  const meetings = availabilityMeetings(state, now);
  const currentlyCovered = calendarCoveredUntil(calendar, now) > now;
  // Split legacy fallback from the compatibility projection before writing Calendar evidence.
  if (currentlyCovered) gate.upkeepMeetings ??= activeMeetings(gate.meetings, now);
  if (!calendar || currentlyCovered) gate.meetings = meetings.slice(0, 24);
  return meetings;
}

function deliveryClock(gate, now, zone) {
  const dayAt = localDay(now, zone);
  return {
    ...(gate.day === dayAt ? { sent: gate.sent ?? 0, prepared: gate.prepared ?? 0 } :
      { day: dayAt, sent: 0, prepared: 0, lastCheckInAt: 0 }),
    keys: (gate.keys ?? []).filter(item => item.at >= now - 7 * day),
  };
}

function gateOf(state, now, zone) {
  const g = autonomyOf(state).gate;
  Object.assign(g, deliveryClock(g, now, zone));
  g.outbox ??= [];
  g.rollup ??= [];
  g.log ??= [];
  return g;
}

const limitsOf = state => {
  const settings = settingsOf(state);
  return { dailyBudget: settings.dailyTexts, preparedBudget: settings.preparedTexts,
    cooldownMs: settings.cooldownMinutes * minute, spacingMs: settings.spacingMinutes * minute };
};

export function inDeliveryWindow(now, zone, window) {
  const date = local(now, zone);
  const at = date.getUTCHours() * 60 + date.getUTCMinutes();
  return window.start < window.end ? at >= window.start && at < window.end : at >= window.start || at < window.end;
}

export const checkInsUsed = gate => (gate.sent ?? 0) + (gate.prepared ?? 0);
const lastCheckIn = gate => gate.lastCheckInAt || gate.lastSentAt || 0;

export function judge(item, g, { now, zone, window = gateLimits.window, limits = gateLimits, meetings = activeMeetings(g.meetings, now) }) {
  if (g.keys.some(told => told.key === item.key)) return { action: "drop", reason: "already told" };
  if (item.expiresAt && item.expiresAt <= now) return { action: "drop", reason: "expired" };
  if (item.kind === "did" && !item.urgent) return { action: "rollup", reason: "routine" };
  if (!inDeliveryWindow(now, zone, window)) return { action: "hold", reason: "outside hours" };
  if (item.urgent) return { action: "send", reason: "urgent" };
  if (checkInsUsed(g) >= limits.dailyBudget || (item.kind === "prepared" && (g.prepared ?? 0) >= limits.preparedBudget)) {
    return { action: "rollup", reason: "daily budget" };
  }
  if (checkInsUsed(g) > 0 && (g.lastOwnerAt ?? 0) <= lastCheckIn(g)) {
    return { action: "hold", reason: "waiting for your reply" };
  }
  if (g.lastOwnerAt && now - g.lastOwnerAt < limits.cooldownMs) return { action: "hold", reason: "just talked" };
  const lastContact = Math.max(g.lastSentAt ?? 0, g.lastCheckInAt ?? 0);
  if (lastContact && now - lastContact < limits.spacingMs) return { action: "hold", reason: "spacing" };
  if (meetings.some(meeting => meeting.start <= now && now < meeting.end)) return { action: "hold", reason: "in a meeting" };
  return { action: "send", reason: "clear" };
}

const oneLine = (value, max) => value.replace(/\s+/g, " ").trim().slice(0, max);

const deferredPrefix = "Recheck for next brief: ";
export const isDeferredCheckIn = line => line.startsWith(deferredPrefix);
const deferredLine = item => oneLine(deferredPrefix + item.message.split("\n\nReply ")[0], 180);

function roll(g, line) {
  const text = oneLine(line, 180);
  if (text && !g.rollup.includes(text)) g.rollup = [...g.rollup, text].slice(-12);
}

export function assessOfferNotice(state, item, { now, zone }) {
  return judge(item, gateOf(state, now, zone), { now, zone, window: deliveryWindow(settingsOf(state)),
    limits: limitsOf(state), meetings: availabilityMeetings(state, now) });
}

export function settleOffers(state, ids, status, reason) {
  for (const offer of offersFor(state, ids)) Object.assign(offer, { status, ...(reason ? { reason } : {}) });
}

export function submit(state, { kind, message, key, urgent = false, expiresAt, document, offerIds, interestGoalId, interestId, scheduleRun, reviewSlot, commitment, calendarMoves }, { now, zone }) {
  const g = gateOf(state, now, zone);
  if (g.keys.some(told => told.key === key)) return false;
  const item = { id: randomUUID(), key, kind, message: message.trim().slice(0, 1200), urgent, createdAt: now,
    ...(interestId ? { interestId } : {}),
    ...(commitment ? { commitment } : {}),
    ...(calendarMoves?.length ? { calendarMoves } : {}),
    ...(expiresAt ? { expiresAt } : {}), ...(interestGoalId ? { interestGoalId } : {}), ...(scheduleRun ? { scheduleRun } : {}), ...(document ? { document } : {}), ...(offerIds ? { offerIds } : {}), ...(reviewSlot === undefined ? {} : { reviewSlot }) };
  const rest = g.outbox.filter(held => held.key !== key);
  while (document && rest.filter(held => held.document).length >= 3) {
    roll(g, rest.splice(rest.findIndex(held => held.document), 1)[0].message);
  }
  while (rest.length >= 12) {
    if (offerIds) return false;
    const index = Math.max(0, rest.findIndex(held => !held.urgent));
    const [removed] = rest.splice(index, 1);
    if (removed.offerIds) settleOffers(state, removed.offerIds, "stale", "The proactive queue was full.");
    else if (removed.reviewSlot !== undefined) {
      const review = reviewReceipt(state, removed);
      if (review) Object.assign(review, { outcome: "skipped", reason: "queue_full" });
    } else roll(g, removed.message);
  }
  g.outbox = [...rest, item];
  return true;
}

export function rollUp(state, lines, { now, zone }) {
  const g = gateOf(state, now, zone);
  for (const line of lines) roll(g, line);
}

export const noticeUnderCleanup = (state, item) => workUnderCleanup(state, "notice", item.id)
  || item.offerIds?.some(id => workUnderCleanup(state, "offer", id))
  || workUnderCleanup(state, "goal", item.interestGoalId) || workUnderCleanup(state, "reply", item.commitment?.id)
  || workUnderCleanup(state, "schedule", item.scheduleRun?.id);

export function staleReviewSubject(state, goalId, interestId, at) {
  if (interestId && !canReviewInterest(state, interestId, at)) return "interest_inactive";
  if (goalId && (workUnderCleanup(state, "goal", goalId) ||
      !state.autonomy?.goals?.some(goal => goal.id === goalId && goalNeedsReview(goal)))) return "already_handled";
  return null;
}

export function staleReviewNotice(state, item, { now, observedOwnerAt = 0, pendingOwnerMessages = false }) {
  const lastOwnerAt = Math.max(state.autonomy?.gate?.lastOwnerAt ?? 0, observedOwnerAt, state.history?.at(-1)?.at ?? 0);
  return item.expiresAt <= now ? "window_expired"
    : pendingOwnerMessages || lastOwnerAt > item.createdAt ? "new_owner_activity"
    : item.commitment && !currentWakeCommitment(state, item.commitment) ? "already_handled"
    : staleReviewSubject(state, item.interestGoalId, item.interestId, now);
}

// A read-only explanation for the current queue. It must never admit a text
// or promote a historical review to a delivery receipt.
export function queuedReviewDelivery(state, review, { now, zone }) {
  if (review.outcome !== "queued" || review.delivery) return undefined;
  const gate = state.autonomy?.gate;
  const item = gate?.outbox?.find(notice => notice.reviewSlot === review.slot);
  if (!item) return { status: "missing_queue_record" };
  if (state.autonomy.paused) return { status: "held", reason: "reviews paused" };
  if (noticeUnderCleanup(state, item)) return { status: "held", reason: "review cleanup pending" };
  if (item.calendarMoves?.length && !pendingCalendarMoves(state, item.calendarMoves, now).length) {
    return { status: "awaiting_queue_cleanup", reason: "already_handled" };
  }
  const stale = staleReviewNotice(state, item, { now });
  if (stale) return { status: "awaiting_queue_cleanup", reason: stale };
  const decision = judge(item, { ...gate, ...deliveryClock(gate, now, zone) }, {
    now, zone, window: deliveryWindow(settingsOf(state)), limits: limitsOf(state),
    meetings: availabilityMeetings(state, now),
  });
  if (decision.action === "hold") return { status: "held", reason: decision.reason };
  if (decision.action === "rollup") return { status: "held", reason: "next morning brief" };
  if (decision.action === "drop") return { status: "awaiting_queue_cleanup", reason: decision.reason };
  return { status: "queued" };
}

export function release(state, { now, zone, window, canReleaseOffer = () => false }) {
  const g = gateOf(state, now, zone);
  const meetings = projectGateMeetings(state, now);
  const send = [];
  const kept = [];
  let routineSent = false;
  for (const item of [...g.outbox].sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.createdAt - b.createdAt)) {
    if (noticeUnderCleanup(state, item)) {
      kept.push(item);
      continue;
    }
    if (item.calendarMoves?.length && !pendingCalendarMoves(state, item.calendarMoves, now).length) {
      const prior = reviewReceipt(state, item);
      if (prior) Object.assign(prior, { outcome: "skipped", reason: "already_handled" });
      continue;
    }
    const { action, reason } = judge(item, g, { now, zone, window: window ?? deliveryWindow(settingsOf(state)), limits: limitsOf(state), meetings });
    const review = reviewReceipt(state, item);
    if (action === "drop") {
      if (review) Object.assign(review, { outcome: "skipped", reason: reason === "expired" ? "window_expired" : "already_sent" });
      if (item.offerIds) settleOffers(state, item.offerIds, "stale", reason);
      continue;
    }
    if (action === "rollup") {
      roll(g, item.kind === "did" ? item.message : deferredLine(item));
      if (review) Object.assign(review, { outcome: "skipped", reason: "next_rundown" });
      if (item.offerIds) settleOffers(state, item.offerIds, "stale", "The morning brief can recheck this change.");
    } else if (action === "hold" || (!item.urgent && routineSent) || (item.offerIds && !canReleaseOffer(item))) {
      if (action === "hold" && reason === "waiting for your reply") roll(g, deferredLine(item));
      kept.push(item);
    } else {
      g.rollup = g.rollup.filter(line => line !== deferredLine(item));
      if (item.calendarMoves?.length) claimCalendarMoves(state, item.calendarMoves, now);
      send.push(item);
      if (review) Object.assign(review, { delivery: "attempted", deliveryAt: now });
      if (!item.urgent) routineSent = true;
      g.keys = [...g.keys, { key: item.key, at: now }].slice(-120);
      if (!item.urgent) {
        g.lastCheckInAt = now;
        if (item.kind === "prepared") g.prepared = (g.prepared ?? 0) + 1;
        else g.sent = (g.sent ?? 0) + 1;
      }
      g.lastSentAt = now;
      g.log = [...g.log, { at: now, kind: item.kind, summary: oneLine(item.message, 140),
        deliveryKey: item.id, deliveryOutcome: "attempted", deliveryAt: now, ...(!item.urgent ? { checkIn: true } : {}),
        ...(item.offerIds ? { offerIds: item.offerIds } : {}),
        ...(item.interestGoalId ? { interestGoalId: item.interestGoalId } : {}),
        ...(item.commitment ? { commitment: item.commitment } : {}), ...(item.scheduleRun ? { scheduleRun: item.scheduleRun } : {}) }].slice(-30);
    }
  }
  g.outbox = kept;
  return send;
}

export function settleGateDelivery(state, deliveryKey, outcome, at) {
  const gate = state.autonomy?.gate;
  const claim = gate?.log?.find(entry => entry.deliveryKey === deliveryKey);
  if (claim?.deliveryOutcome !== "attempted" || (outcome !== "accepted" && outcome !== "unknown")) return false;
  Object.assign(claim, { deliveryOutcome: outcome, deliveryAt: at });
  if (claim.checkIn) gate.lastCheckInAt = Math.max(gate.lastCheckInAt ?? 0, at);
  return true;
}

export function withdrawGateAdmissions(gate, { due, withdrawn, admittedAt, previous }) {
  if (!withdrawn.size) return;
  const canceled = due.filter(item => withdrawn.has(item.id));
  const kept = due.filter(item => !withdrawn.has(item.id));
  const keptIds = new Set(kept.map(item => item.id));
  const keptKeys = new Set(kept.map(item => item.key));

  const routine = canceled.filter(item => item.kind !== "prepared" && !item.urgent).length;
  const prepared = canceled.filter(item => item.kind === "prepared" && !item.urgent).length;
  if (routine) gate.sent -= routine;
  if (prepared) gate.prepared -= prepared;
  if (!kept.length) gate.lastSentAt = previous.lastSentAt;
  if (!kept.some(item => !item.urgent)) gate.lastCheckInAt = previous.lastCheckInAt ?? 0;

  // Reclaim room taken by the withdrawn reservations in the bounded history.
  gate.keys = [...(previous.keys ?? []).filter(item => item.at >= admittedAt - 7 * day),
    ...gate.keys.filter(item => keptKeys.has(item.key))].slice(-120);
  gate.log = [...(previous.log ?? []), ...gate.log.filter(item => keptIds.has(item.deliveryKey))].slice(-30);
}

export function ownerSpoke(state, { now, zone, at = now }) {
  const g = gateOf(state, now, zone);
  g.lastOwnerAt = Math.max(g.lastOwnerAt ?? 0, at);
  g.log = g.log.map(entry => now - entry.at <= gateLimits.replyWindowMs ? { ...entry, replied: true } : entry);
}

export function takeRollup(state, { now, zone, reviewed = false }) {
  const g = gateOf(state, now, zone);
  if (rundownUnderCleanup(state)) return [];
  const lines = g.rollup.filter(line => !isDeferredCheckIn(line));
  g.rollup = reviewed ? [] : g.rollup.filter(isDeferredCheckIn);
  return lines;
}

export function setUpkeepMeetings(state, meetings, { now }) {
  autonomyOf(state).gate.upkeepMeetings = activeMeetings(meetings, now);
}
