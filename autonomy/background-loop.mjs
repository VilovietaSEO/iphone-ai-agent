import { rundownUnderCleanup, workUnderCleanup } from "../privacy/reviewed-work-cleanup.mjs";
import { calendarMoveRef, claimCalendarMoves, withCalendarMoves } from "./calendar-delivery.mjs";
import { currentWakeCommitment } from "./wake-context.mjs";
import { addOffers, offersFor, readOfferSources, renderOfferText } from "./offers/proactive-offers.mjs";
import { randomUUID } from "node:crypto";
import { createCalendarReader } from "../capabilities/calendar/calendar-window.mjs";
import { autonomyOf, calendarCoverageMs, liveInterests, settingsOf } from "./autonomy-state.mjs";
import {
  calendarAccountKey, calendarSourceKey, changeReply, debriefDue, decodeCalendarRead, dueReminders, dueReplies, looksLikeMeeting,
  meetingPhaseOpen, mergeCalendar, nudgeKey, nudged, openReplies, prepDue, replyLine, taskListNote,
  taskListPath, urgency,
} from "./on-time.mjs";
import { credentialFree } from "../packets/check-packet-usable.mjs";
import {
  assessOfferNotice, deliveryWindow, eventKey, inDeliveryWindow, isDeferredCheckIn, localDay, ownerSpoke, projectGateMeetings, release, reviewReceipt, rollUp,
  setUpkeepMeetings, settleGateDelivery, settleOffers, submit, takeRollup, noticeUnderCleanup, staleReviewNotice, staleReviewSubject, withdrawGateAdmissions,
} from "./unprompted-text-gate.mjs";
import { during } from "../ledger/create-ledger.mjs";
import { openTodos } from "./todos.mjs";
import { recentTalk } from "../permission/create-judge.mjs";
import { discretionaryReviewSlot, wallTime } from "./schedules.mjs";
import { createGoalDelivery } from "./goals/deliver-goal-texts.mjs";
import { goalCompletedForReview, goalOrigin, goalStatus, runningGoals } from "./goals/goal.mjs";
import { createGoalStepRunner } from "./goals/run-goal-step.mjs";
import { packetSkillName } from "../packets/packet-registry.mjs";

export function attachBackgroundLoop({ store, serial, assistant, deliver, mail = true, hasPendingOwnerMessages = () => false,
  latestOwnerMessageAt = () => undefined, trackBackground = job => job, reviewSignal }, {
  now, zone, log, recordDiagnostic = () => {}, mcp, calendarReader, memoryPort, judge, vault, complete,
  readPacketTexts, edit, rebuild, snapshotPackets, work, steps, backfillMemory, taskListFence, packetWriteVersion,
  captureRecentMemory, readRecentMemoryPending, recentMemorySignal, discretionaryReviews,
  minute, day, week, moment, learnPackets, selfLimits, pruneSelfSchedules, sweepSlot,
  interestObjective, norm, upkeepReport, ScheduleAdmissionError, scheduleAdmissionFailure, runResearchItem,
}) {
  let cached;
  let busy = false;
  let reviewWork;
  let reviewRetryAt = 0;
  let learnRetryAt = 0;
  let recentMemoryWork;
  let recentMemoryRetryAt = 0;
  let recentMemoryPending = false;
  const attempted = {};
  const gate = () => ({ now: now(), zone, window: deliveryWindow(settingsOf(cached ?? {})) });
  const goalSteps = createGoalStepRunner({ store, work, steps, assistant, settle, judge, mcp, log, recordDiagnostic, now, zone, limits: selfLimits, runResearchItem });
  const goalResults = createGoalDelivery({ store, serial, work, gate, zone, now, log, limits: selfLimits, saveCached, dispatchText, saveDeliverySettlement, hasPendingOwnerMessages });
  const clock = value => new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(new Date(value));
  let calendar = null;
  const calendarForReader = snapshot => calendarReader !== null && snapshot?.binding === calendarReader?.binding ? snapshot ?? null : null;
  let reminding = false;
  let nudging = false;
  let syncRetryAt = 0;
  const told = new Set();
  const listNote = { at: 0, body: null, revision: undefined };

  const persistCalendar = change => serial(async () => {
    const { state, revision } = await store.load();
    const next = change(structuredClone(state.autonomy?.calendar), settingsOf(state), state);
    if (!next) return false;
    autonomyOf(state).calendar = next;
    projectGateMeetings(state, now());
    const saved = await store.save(state, revision);
    cached = structuredClone(saved.state);
    calendar = structuredClone(calendarForReader(cached.autonomy.calendar));
    return saved;
  });

  function retryCalendar() {
    syncRetryAt = now() + 3 * minute;
  }

  async function syncCalendar(at) {
    const calendarWindow = await calendarReader({
      from: new Date(at).toISOString(), to: new Date(at + calendarCoverageMs).toISOString(),
    }, { signal: reviewSignal });
    if (calendarWindow.failure === "not-connected") {
      retryCalendar();
      return;
    }
    const found = [];
    const completeAccounts = new Set();
    const completeSources = new Set();
    const incompleteAccounts = new Set(calendarWindow.limitedAccounts);
    let read = 0;
    for (const source of calendarWindow.sources) {
      if (source.coverage === "unavailable") {
        incompleteAccounts.add(source.connectionId);
        continue;
      }
      const { coverage, events } = decodeCalendarRead({ events: source.rows }, source.connectionId, at, source.identityId);
      read++;
      if (coverage === "complete" && source.coverage === "complete") {
        completeAccounts.add(source.connectionId);
        completeSources.add(calendarSourceKey(source.connectionId, source.identityId));
      } else incompleteAccounts.add(source.connectionId);
      found.push(...events);
    }
    const fullyCovered = !calendarWindow.failure && !calendarWindow.partial && incompleteAccounts.size === 0;
    if (!fullyCovered) {
      log(read ? "Calendar coverage was partial." : calendarWindow.failure === "unavailable"
        ? "The calendar could not be read." : "Calendar coverage was unavailable.");
      if (!read) {
        retryCalendar();
        return;
      }
    }
    const coverage = { fullyCovered, completeSources,
      completeAccounts: new Set([...completeAccounts].filter(id => !incompleteAccounts.has(id)).map(calendarAccountKey)),
    };
    const merged = mergeCalendar(calendar, found, at, coverage);
    const keys = new Set(found.map(event => event.key));
    for (const event of merged.events) {
      if (event.meeting !== undefined || !keys.has(event.key)) continue;
      const verdict = judge ? await judge("is_meeting", `Title: ${event.title}\nStarts ${moment(event.start, zone)}, lasts ${Math.round((event.end - event.start) / minute)} minutes\n${
        event.who?.length ? `Other people invited: ${event.who.join(", ")}` : "Nobody else is invited"}\n${event.where ? `Place or link: ${event.where}` : "No place or link"}`) : null;
      event.meeting = verdict ? verdict === "meeting" : looksLikeMeeting(event);
    }
    const meetings = new Map(merged.events.map(event => [event.key, event.meeting]));
    // Carry forward the classification while the serialized merge takes receipts from storage.
    const classified = found.map(event => ({ ...event, meeting: meetings.get(event.key) }));
    try {
      await persistCalendar(previous => ({
        ...mergeCalendar(calendarForReader(previous), classified, at, coverage),
        ...(calendarReader.binding ? { binding: calendarReader.binding } : {}),
      }));
      if (fullyCovered) syncRetryAt = 0;
      else retryCalendar();
    } catch {
      retryCalendar();
      log("The calendar could not be saved.");
    }
  }

  const reminderLeads = settings => [...settings.meetingReminderMinutes].sort((a, b) => b - a);

  function isReminderDue(event, lead, settings, claimed = false) {
    if (!event) return false;
    if (claimed && !event.reminderAttempts?.some(attempt => attempt.lead === lead && attempt.outcome === "attempted")) return false;
    const candidate = claimed ? { ...event, reminderAttempts: event.reminderAttempts?.filter(attempt => attempt.lead !== lead) } : event;
    return dueReminders([candidate], reminderLeads(settings), now()).some(due => due.lead === lead);
  }

  function settleReminder(key, lead, outcome) {
    return persistCalendar(current => {
      const event = current?.events.find(item => item.key === key);
      if (!event?.reminderAttempts?.some(attempt => attempt.lead === lead && attempt.outcome === "attempted")) return;
      const remaining = event.reminderAttempts.filter(attempt => attempt.lead !== lead);
      if (outcome === "unknown") remaining.push({ lead, outcome });
      if (remaining.length) event.reminderAttempts = remaining;
      else delete event.reminderAttempts;
      if (outcome === "accepted") event.reminded = [...(event.reminded ?? []), lead].slice(-4);
      return current;
    });
  }

  async function remind(at, leads) {
    for (const { event, lead } of dueReminders(calendar?.events ?? [], leads, at)) {
      const key = `${event.key}:${lead}`;
      if (told.has(key)) continue;
      const away = Math.max(1, Math.round((event.start - at) / minute));
      const waiting = openReplies(cached.autonomy?.replies).filter(item => event.who?.some(person => person.toLowerCase().includes(item.who.toLowerCase().split(" ")[0])));
      const facts = [`“${event.title}” starts at ${clock(event.start)}, ${away} minutes from now.`,
        ...(event.who?.length ? [`With ${event.who.join(", ")}.`] : []), ...(event.where ? [`Where: ${event.where}`] : []),
        ...waiting.map(item => `${item.who} is also waiting on his reply about ${item.about}.`)];
      const fallback = [`${event.title} at ${clock(event.start)}, in ${away} minutes.`, ...(event.where ? [event.where] : [])].join("\n");
      const text = assistant.say ? await assistant.say(cached, { facts, guide: lead >= 20
        ? "This is his heads-up before a meeting. One or two short lines: what it is, who with, when. If the facts hold something worth knowing going in, say it in a few words. If there is a link, put it alone on the last line."
        : "This is the last nudge before a meeting. One short line, then the link alone on its own line if there is one." }, fallback) : fallback;
      const claimed = await persistCalendar((current, settings) => {
        const latest = current?.events.find(item => item.key === event.key);
        if (!isReminderDue(latest, lead, settings)) return;
        if (latest.reminderAttempts?.length >= 4) {
          log(`Meeting reminder claim limit reached for the ${lead}-minute lead.`);
          return;
        }
        latest.reminderAttempts = [...(latest.reminderAttempts ?? []), { lead, outcome: "attempted" }];
        return current;
      }).catch(() => {
        log(`Meeting reminder claim unconfirmed for the ${lead}-minute lead.`);
        return false;
      });
      if (!claimed) continue;
      told.add(key);

      const latest = calendar.events.find(item => item.key === event.key);
      if (!isReminderDue(latest, lead, settingsOf(cached), true)) {
        const cleared = await settleReminder(event.key, lead).catch(() => false);
        if (cleared) told.delete(key);
        else log(`Undispatched meeting reminder claim could not be cleared for the ${lead}-minute lead.`);
        continue;
      }
      let outcome = "unknown";
      try {
        if (await deliver(text) === "accepted") outcome = "accepted";
      } catch {
        // A thrown transport callback can follow an externally accepted dispatch.
      }
      const settled = await settleReminder(event.key, lead, outcome).catch(() => false);
      if (!settled) log(`Meeting reminder settlement unconfirmed for the ${lead}-minute lead.`);
      else if (outcome === "accepted") log(`Meeting reminder sent ${lead} minutes ahead.`);
      else log(`Meeting reminder acceptance unknown for the ${lead}-minute lead.`);
    }
  }

  function nudgeReplies(at) {
    if (nudging || !dueReplies(cached.autonomy?.replies, at).length) return;
    nudging = true;
    void serial(async () => {
      const { state, revision } = await store.load();
      const a = autonomyOf(state);
      const context = gate();
      const quiet = [];
      for (const item of dueReplies(a.replies, context.now).filter(item => !workUnderCleanup(state, "reply", item.id)).slice(0, 4)) {
        const line = replyLine(item, context.now, zone);
        const level = urgency(item, context.now);
        if (level === "now" || level === "today") {
          const when = item.due ? [`It was promised for ${moment(item.due, zone)}.${item.due <= context.now ? " That time has passed." : ""}`] : [];
          const count = item.nudges ? `He has been reminded ${item.nudges} time${item.nudges === 1 ? "" : "s"} already.` : "This is the first reminder.";
          const draft = item.draft ? "A draft is saved in the thread, ready for him to send or edit." : "No draft is saved yet.";
          const situation = item.kind === "promise" ? { facts: [`He told ${item.who} he would ${item.about}.`, ...when, draft, count],
            guide: "Remind him of what he promised and when it is due, in one or two short lines. Say what it would take to clear it. Do not scold." }
            : item.kind === "owed" ? { facts: [`${item.who} said they would ${item.about}.`, ...when, "As far as your list shows, it has not arrived."],
              guide: "Tell him this has not arrived, in one or two short lines, and offer to draft a nudge to them. Allow that it may have come in without you seeing it." }
              : { facts: [`${item.who} is waiting on his reply about ${item.about}.`, `They have been waiting since ${moment(item.since, zone)}.`, draft, count],
                guide: "Remind him that this person is waiting, in one or two short lines. Say what it would take to clear it. Do not scold, and do not repeat the wording of an earlier reminder." };
          const fallback = item.kind ? `${line}.` : `Still waiting on you: ${line}.`;
          const message = assistant.say ? await assistant.say(state, situation, fallback) : fallback;
          submit(state, { kind: level === "now" ? "decide" : "look", message, key: nudgeKey(item), urgent: level === "now" && item.kind !== "owed" }, context);
        } else {
          quiet.push(item.kind ? line : `Waiting on your reply: ${line}`);
        }
        a.replies = a.replies.map(entry => (entry.id === item.id ? nudged(item, context.now) : entry));
      }
      if (quiet.length) rollUp(state, quiet, context);
      const saved = await saveCached(state, revision);
      await flush(saved.state, saved.revision);
    }).catch(() => log("A reply reminder could not be saved.")).finally(() => { nudging = false; });
  }

  async function mirror(at) {
    if ((!vault && memoryPort === mcp) || at - listNote.at < 2 * minute) return;
    const render = state => {
      const a = state.autonomy ?? {};
      const parts = { replies: (a.replies ?? []).filter(item => !item.doneAt || item.doneAt >= at - 7 * day), todos: openTodos(state),
        goals: (a.goals ?? []).filter(goal => goal.status === goalStatus.active || goal.status === goalStatus.blocked).map(({ title, status }) => ({ title, status })),
        meetings: (a.calendar?.events ?? []).filter(event => event.meeting && event.end > at) };
      return taskListNote({ ...parts, now: at, zone });
    };
    await taskListFence.write(() => store.load(), async (state, fresh) => {
      const content = render(state);
      const body = content.split("\n").slice(4).join("\n");
      if (body === listNote.body) return;
      listNote.at = at;
      const put = revision => memoryPort.call("memory_put", { vault, path: taskListPath, content,
        ...(revision ? { baseRevision: revision } : { title: "Alex's task list", props: { embed: false } }) }).catch(() => null);
      let result = await put(listNote.revision);
      if (!result?.ok) {
        const existing = await memoryPort.call("memory_get", { vault, path: taskListPath }).catch(() => null);
        const current = await fresh();
        if (current && existing?.note?.revision && render(current) === content) result = await put(existing.note.revision);
      }
      if (result?.ok && await fresh()) Object.assign(listNote, { body, revision: result.note?.revision });
    });
  }

  async function focused(kind, event) {
    const label = kind === "prep" ? "Meeting preparation" : "Meeting follow-up";
    const field = kind === "prep" ? "prepped" : "debriefed";
    const setting = kind === "prep" ? "meetingPrep" : "meetingDebrief";
    const due = kind === "prep" ? prepDue : debriefDue;
    const claim = await persistCalendar((current, settings, state) => {
      const latest = current?.events.find(item => item.key === event.key);
      if (!latest || state.autonomy?.paused || !settings[setting] || !due([latest], now())) return;
      latest[kind] = { status: "running", attempts: (latest[kind]?.attempts ?? 0) + 1 };
      return current;
    }).catch(() => {
      log(`${label} claim unconfirmed.`);
      return false;
    });
    if (!claim) return;
    const claimed = claim.state.autonomy?.calendar?.events.find(item => item.key === event.key);
    if (claimed?.[kind]?.status !== "running") {
      log(`${label} claim missing from saved state.`);
      return;
    }
    const attempts = claimed[kind].attempts;
    let externalEffect = false;
    const focusRun = { category: "upkeep", title: kind === "prep" ? `Prepare for ${claimed.title}` : `Follow up on ${claimed.title}`,
      instruction: kind === "prep" ? "Prepare Alex for a meeting" : "Follow up after a meeting", focus: { kind, event: structuredClone(claimed) },
      nextAt: now(), rounds: 30, timeoutMs: 480_000, journal: [], effectJournal: [], onExternalEffect: () => { externalEffect = true; } };
    let result;
    if (meetingPhaseOpen(claimed, kind, now())) {
      try {
        const reported = upkeepReport.safeParse(await assistant.run(structuredClone(claim.state), focusRun));
        if (reported.success) result = reported.data;
      } catch {
        // Keep any verified effect receipts recorded before the run failed.
      }
    }
    let status;
    let savedPhase;
    try {
      const currentEvent = latest => latest.autonomy?.calendar?.events.find(item => item.key === event.key);
      const ownsClaim = current => current?.[kind]?.status === "running" && current[kind].attempts === attempts;
      const settled = await settle(latest => result && ownsClaim(currentEvent(latest)) ? focusRun.journal : focusRun.effectJournal, latest => {
        const current = currentEvent(latest);
        if (!ownsClaim(current)) return;
        const at = now();
        status = result ? "completed" : externalEffect ? "unknown"
          : attempts < 2 && meetingPhaseOpen(current, kind, at) ? "retryable" : "failed";
        current[kind] = { status, attempts };
        if (!result) return;
        current[field] = true;
        const context = { now: at, zone };
        if (result.handled?.length) rollUp(latest, result.handled.filter(credentialFree), context);
        if (result.disposition !== "quiet" && credentialFree(result.message)) {
          submit(latest, { kind: result.disposition, message: result.message, key: eventKey(`${kind}:${event.key}`), urgent: false,
            expiresAt: kind === "prep" ? current.start : undefined, document: result.disposition === "prepared" ? result.document : undefined }, context);
        }
      }, {
        onSaved(saved) {
          calendar = structuredClone(calendarForReader(saved.autonomy?.calendar));
          savedPhase = calendar?.events.find(item => item.key === event.key)?.[kind];
        },
        scheduleFailure: {
          effectJournal: focusRun.effectJournal,
          record(latest) {
            const current = currentEvent(latest);
            status = externalEffect ? "unknown" : "failed";
            current[kind] = { status, attempts };
          },
        },
      });
      if (!settled) {
        log(`${label} ${status}. ${scheduleAdmissionFailure}`);
        return;
      }
    } catch {
      log(savedPhase?.status === status && savedPhase?.attempts === attempts
        ? `${label} ${status}. Gate delivery unconfirmed.` : `${label} settlement unconfirmed.`);
      return;
    }
    log(savedPhase?.status === status && savedPhase?.attempts === attempts ? `${label} ${status}.` : `${label} settlement unconfirmed.`);
  }

  async function onTime() {
    if (reminding || !cached) return;
    reminding = true;
    try {
      const at = now();
      const settings = settingsOf(cached);
      const leads = reminderLeads(settings);
      if (calendarReader === undefined) calendarReader = createCalendarReader({ mcp });
      // Missing or changed readers must not invalidate the last saved calendar until a new read succeeds.
      calendar = structuredClone(calendarForReader(cached.autonomy?.calendar));
      const watching = leads.length || ((settings.meetingPrep || settings.meetingDebrief) && !cached.autonomy?.paused);
      if (watching && calendarReader && at >= syncRetryAt &&
          (syncRetryAt || !calendar || at - calendar.syncedAt >= 10 * minute)) {
        await syncCalendar(at).catch(() => {
          retryCalendar();
          log("The calendar could not be read.");
        });
      }
      if (calendar && leads.length && inDeliveryWindow(at, zone, deliveryWindow(settings))) await remind(at, leads);
      if (settings.replyReminders && !cached.autonomy?.paused) nudgeReplies(at);
      await mirror(at);
    } finally {
      reminding = false;
    }
  }

  async function saveCached(state, revision) {
    const saved = await store.save(state, revision);
    cached = structuredClone(saved.state);
    return saved;
  }

  async function dispatchText(route, message, attachment, chatId) {
    try {
      if (await deliver(message, attachment, { reportUnknown: false, ...(chatId ? { chatId } : {}) }) === "accepted") return "accepted";
    } catch {
      // An exception can follow an externally accepted dispatch.
    }
    log(`${route} transport acceptance unknown. The text will not be resent automatically.`);
    return "unknown";
  }

  async function saveDeliverySettlement(state, revision, label) {
    try {
      return (await saveCached(state, revision)).revision;
    } catch {
      log(`${label} delivery settlement unconfirmed.`);
      return revision;
    }
  }

  function skipStaleReview(state, item) {
    if (item.reviewSlot === undefined) return false;
    const reason = staleReviewNotice(state, item, { now: now(),
      observedOwnerAt: latestOwnerMessageAt() ?? 0, pendingOwnerMessages: hasPendingOwnerMessages() });
    if (!reason) return false;
    if (item.offerIds) settleOffers(state, item.offerIds, "stale", "The review changed before the text went out.");
    const receipt = reviewReceipt(state, item);
    if (receipt) {
      Object.assign(receipt, { outcome: "skipped", reason });
      delete receipt.delivery;
      delete receipt.deliveryAt;
    }
    return true;
  }

  async function flush(source, revision) {
    const state = structuredClone(source);
    const before = JSON.stringify(state.autonomy?.gate ?? null);
    const observedOwnerAt = latestOwnerMessageAt();
    if (observedOwnerAt !== undefined && observedOwnerAt > (state.autonomy?.gate?.lastOwnerAt ?? -1)) {
      ownerSpoke(state, { now: now(), zone, at: observedOwnerAt });
    }
    const checkedOffers = new Set();
    for (const item of [...(state.autonomy?.gate?.outbox ?? [])]) {
      if (noticeUnderCleanup(state, item)) continue;
      if (skipStaleReview(state, item)) {
        state.autonomy.gate.outbox = state.autonomy.gate.outbox.filter(held => held.id !== item.id);
        continue;
      }
      if (item.offerIds) {
        if (hasPendingOwnerMessages() || assessOfferNotice(state, item, { now: now(), zone }).action !== "send") continue;
        const grouped = offersFor(state, item.offerIds);
        const signal = AbortSignal.timeout(6500);
        const valid = [];
        const since = (state.history ?? []).filter(pair => (pair.at ?? 0) > item.createdAt);
        if (since.length) {
          const verdict = await judge?.("still_worth_sending",
            `The prepared offer:\n${item.message}\n\nWhat Alex has said since:\n${recentTalk(since)}`);
          if (verdict !== "send") {
            settleOffers(state, item.offerIds, "stale", "New conversation made the offer moot or uncertain.");
            state.autonomy.gate.outbox = state.autonomy.gate.outbox.filter(held => held.id !== item.id);
            continue;
          }
        }
        const readings = await Promise.all(grouped.map(async offer => {
          if (offer.status !== "queued" || offer.expiresAt <= now()) return;
          return await readOfferSources(mcp, offer, signal) ? offer : undefined;
        }));
        for (const candidate of readings) if (candidate) valid.push(candidate);
        if (hasPendingOwnerMessages()) continue;
        settleOffers(state, grouped.filter(offer => offer.status === "queued" && !valid.includes(offer)).map(offer => offer.id),
          "stale", "The supporting work changed or could not be rechecked.");
        if (!valid.length) {
          state.autonomy.gate.outbox = state.autonomy.gate.outbox.filter(held => held.id !== item.id);
          continue;
        }
        item.offerIds = valid.map(offer => offer.id);
        item.message = renderOfferText(valid);
        checkedOffers.add(item.id);
        continue;
      }
      const since = (state.history ?? []).filter(pair => (pair.at ?? 0) > item.createdAt);
      if (!judge || !since.length) continue;
      const verdict = await judge("still_worth_sending", `The held text, prepared ${moment(item.createdAt, zone)}:\n${item.message}\n\nWhat was said since it was prepared:\n${
        recentTalk(since)}`, { background: recentTalk((state.history ?? []).filter(pair => (pair.at ?? 0) <= item.createdAt), 12_000) });
      if (verdict !== "skip") continue;
      state.autonomy.gate.outbox = state.autonomy.gate.outbox.filter(held => held.id !== item.id);
      log("A held text was dropped because the conversation since made it moot.");
    }
    const admittedAt = now();
    const previousGate = { ...state.autonomy?.gate };
    const previousCalendarMoves = state.autonomy?.calendarMoveReceipts;
    const due = release(state, { now: admittedAt, zone,
      canReleaseOffer: item => !hasPendingOwnerMessages() && checkedOffers.has(item.id) });
    if (JSON.stringify(state.autonomy.gate) === before) return revision;
    const saved = await saveCached(state, revision);
    const settled = structuredClone(saved.state);
    const admitted = settled.autonomy?.gate;
    const withdrawn = new Set();
    let changed = false;
    for (const item of due) {
      if (!admitted?.keys?.some(entry => entry.key === item.key) ||
          !admitted.log?.some(entry => entry.deliveryKey === item.id && entry.deliveryOutcome === "attempted")) {
        log("Gated text delivery claim missing from saved state.");
        continue;
      }
      const offers = item.offerIds ? offersFor(settled, item.offerIds) : undefined;
      if (offers && (hasPendingOwnerMessages() || offers.length !== item.offerIds.length ||
          offers.some(offer => offer.status !== "queued" || offer.expiresAt <= now()))) {
        settleOffers(settled, item.offerIds, "stale", "Owner context changed or the offer expired before dispatch.");
        withdrawn.add(item.id);
        changed = true;
        continue;
      }
      if (skipStaleReview(settled, item)) {
        withdrawn.add(item.id);
        changed = true;
        continue;
      }
      const outcome = await dispatchText("Gated text", item.message, item.document ? { ...item.document, format: "pdf" } : undefined);
      const deliveredAt = now();
      settleGateDelivery(settled, item.id, outcome, deliveredAt);
      const review = reviewReceipt(settled, item);
      if (review) Object.assign(review, { delivery: outcome, deliveryAt: deliveredAt });
      if (offers) {
        settleOffers(settled, item.offerIds, outcome === "accepted" ? "offered" : "stale",
          outcome === "accepted" ? undefined : "Messages did not confirm this offer.");
        if (outcome === "accepted") offers.forEach((offer, index) => Object.assign(offer, {
          offeredAt: now(), groupId: item.id, position: index + 1,
        }));
      }
      changed = true;
    }
    withdrawGateAdmissions(admitted, { due, withdrawn, admittedAt, previous: previousGate });
    if (due.some(item => item.calendarMoves?.length && withdrawn.has(item.id))) {
      settled.autonomy.calendarMoveReceipts = previousCalendarMoves;
      for (const item of due) if (!withdrawn.has(item.id)) claimCalendarMoves(settled, item.calendarMoves, admittedAt);
    }
    return changed ? saveDeliverySettlement(settled, saved.revision, "Gated text") : saved.revision;
  }

  function fallbackDue(state, at) {
    const a = state.autonomy;
    const gate = a?.gate;
    if (mail || a?.paused || rundownUnderCleanup(state) || !gate?.rollup?.some(line => !isDeferredCheckIn(line)) || state.tasks?.some(task => task.enabled && task.category === "briefing")) return false;
    const local = new Date(wallTime(at, zone));
    const day = local.toISOString().slice(0, 10);
    return local.getUTCHours() >= 8 && gate.rundownDay !== day && gate.rundownReceipt?.day !== day;
  }

  async function fallbackRundown() {
    await serial(async () => {
      const { state, revision } = await store.load();
      if (!fallbackDue(state, now())) return;
      const lines = state.autonomy.gate.rollup.filter(line => !isDeferredCheckIn(line));
      const listed = lines.map(line => "• " + line).join("\n");
      const body = assistant.say ? await assistant.say(state, { facts: lines,
        guide: "This is his rundown of what you handled since the last one. Keep every item on its own line and add nothing." }, listed) : listed;
      const at = now();
      if (!fallbackDue(state, at)) return;
      const day = localDay(at, zone);
      takeRollup(state, { now: at, zone });
      Object.assign(state.autonomy.gate, { rundownDay: day, rundownReceipt: { day, at, deliveryOutcome: "attempted", deliveryAt: at } });
      const saved = await saveCached(state, revision);
      const settled = structuredClone(saved.state);
      const claim = settled.autonomy?.gate?.rundownReceipt;
      if (claim?.day !== day || claim.deliveryOutcome !== "attempted" || settled.autonomy.gate.rundownDay !== day) {
        log("Fallback rundown delivery claim missing from saved state.");
        return;
      }
      const outcome = await dispatchText("Fallback rundown", body);
      Object.assign(claim, { deliveryOutcome: outcome, deliveryAt: now() });
      await saveDeliverySettlement(settled, saved.revision, "Fallback rundown");
    });
  }

  async function settle(journal, finish, { onSaved, scheduleFailure, source } = {}) {
    return serial(async () => {
      const latest = await store.load();
      if (source && latest.state.forgetSourceRevision !== source.forgetSourceRevision) return undefined;
      const changes = typeof journal === "function" ? journal(latest.state) : journal;
      const draft = scheduleFailure ? structuredClone(latest.state) : latest.state;
      try {
        for (const change of changes) change(draft);
      } catch (error) {
        if (!scheduleFailure || !(error instanceof ScheduleAdmissionError)) throw error;
        // Local proposals can roll back. Record proof of provider effects
        // that already happened, and persist the run's failure cooldown.
        for (const effect of scheduleFailure.effectJournal) effect(latest.state);
        scheduleFailure.record(latest.state);
        const saved = await saveCached(latest.state, latest.revision);
        onSaved?.(saved.state);
        return false;
      }
      finish(draft);
      const saved = await saveCached(draft, latest.revision);
      onSaved?.(saved.state);
      await flush(saved.state, saved.revision);
      return true;
    });
  }

  let learning;
  const learn = () => learning ??= learnOnce().finally(() => { learning = undefined; });

  async function learnOnce() {
    const { state } = await store.load();
    if (state.autonomy?.paused || !settingsOf(state).learning) return;
    const since = state.autonomy?.learnedThrough ?? 0;
    const exchanges = state.history.filter(pair => (pair.at ?? 0) > since);
    if (!exchanges.length) return;
    const packetSource = packetWriteVersion();
    const known = liveInterests(state.autonomy, now());
    const { items, interests: noticed, motions, failed } = await during("learning", () => learnPackets({ complete, exchanges, packetTexts: readPacketTexts(), interests: known }));
    const scratch = structuredClone(state);
    const journal = [];
    const run = { edits: 0, crm: 0 };
    for (const op of items) {
      await edit({ state: scratch, run, actor: "learn", op, proven: true, source: packetSource, mutate: change => {
        change(scratch);
        journal.push(change);
      } });
    }
    const through = exchanges.at(-1).at;
    let learnedInterests = 0;
    await settle(journal, latest => {
      const a = autonomyOf(latest);
      if (!failed) a.learnedThrough = Math.max(a.learnedThrough ?? 0, through);
      const at = now();
      const settings = settingsOf(latest);
      a.interests = liveInterests(a, at);
      a.goals ??= [];
      for (const motion of motions) {
        const item = a.interests.find(entry => entry.id === motion.id);
        if (!item || item.status === "dismissed") continue;
        Object.assign(item, { status: motion.kind === "followed_up" ? "adopted" : "dismissed", movedAt: at });
        if (motion.kind !== "not_interested") continue;
        const goal = a.goals.find(entry => entry.id === item.goalId && entry.status === goalStatus.active);
        if (goal) Object.assign(goal, { status: "cancelled", updatedAt: at });
      }
      if (!settings.interestFollowUps || a.paused) return;
      const today = localDay(at, zone);
      let remaining = settings.interestsPerDay - a.interests.filter(entry => localDay(entry.at, zone) === today).length;
      for (const found of noticed) {
        if (remaining <= 0 || a.interests.length >= 24) break;
        const same = entry => norm(entry.title) === norm(found.title) || norm(entry.quote) === norm(found.quote);
        if (a.interests.some(same)) continue;
        const interest = { id: randomUUID(), title: found.title, quote: found.quote, at, status: "inferred" };
        if (!discretionaryReviews) {
          if (a.goals.filter(goal => goal.status === goalStatus.active && goal.origin === goalOrigin.inferred).length >= selfLimits.inferredGoalLimit) break;
          const goal = { id: randomUUID(), title: found.title, asked: found.quote, objective: interestObjective(found.quote), status: goalStatus.active,
            notes: "Not started.", steps: 0, failures: 0, createdAt: at, updatedAt: at, skills: ["interest-follow-up"], origin: goalOrigin.inferred };
          a.goals.push(goal);
          interest.goalId = goal.id;
        }
        a.interests.push(interest);
        remaining--;
        learnedInterests++;
      }
    }, { source: state });
    if (journal.length) log(`Learning pass saved ${journal.length} ${journal.length === 1 ? "line" : "lines"}.`);
    if (learnedInterests) log(`Saved ${learnedInterests} ${learnedInterests === 1 ? "interest" : "interests"} for ${discretionaryReviews ? "a daytime review" : "follow-up"}.`);
  }

  async function upkeep(slot) {
    const { state } = await store.load();
    if ((state.autonomy?.upkeep?.lastSlot ?? -1) >= slot.due) return;
    const upkeepRun = { category: "upkeep", title: "Upkeep sweep", instruction: "Upkeep sweep", nextAt: slot.due,
      lastRunAt: state.autonomy?.upkeep?.lastSlot, skills: [packetSkillName("picture")], rounds: 30, timeoutMs: 480_000, journal: [], effectJournal: [] };
    const result = await assistant.run(structuredClone(state), upkeepRun).catch(() => ({}));
    const at = now();
    const settled = await settle(upkeepRun.journal, latest => {
      const a = autonomyOf(latest);
      a.upkeep = { lastSlot: slot.due, lastSummary: (result.summary ?? "The sweep did not finish.").slice(0, 300) };
      const context = { now: at, zone };
      if (Array.isArray(result.meetings)) {
        const parseTime = value => typeof value === "string" ? Date.parse(value) : NaN;
        setUpkeepMeetings(latest, result.meetings.map(item => ({ start: parseTime(item?.start), end: parseTime(item?.end) })), context);
      }
      if (result.handled?.length) rollUp(latest, result.handled.filter(credentialFree), context);
      if (Array.isArray(result.offers) && result.offers.length && !a.paused) {
        const offers = addOffers(latest, result.offers, at);
        if (offers.length) {
          const offerIds = offers.map(offer => offer.id);
          const queued = submit(latest, { kind: "look", message: renderOfferText(offers), key: eventKey(offerIds.join(":")),
            expiresAt: Math.max(...offers.map(offer => offer.expiresAt)), offerIds }, context);
          if (!queued) settleOffers(latest, offerIds, "stale", "The proactive queue was full.");
        }
      }
      if (result.disposition && result.disposition !== "quiet" && result.message && credentialFree(result.message)) {
        submit(latest, { kind: result.disposition, message: result.message, key: eventKey(result.eventKey),
          urgent: result.disposition === "decide" && result.urgent === true, expiresAt: result.expiresAt ? Date.parse(result.expiresAt) : undefined,
          document: result.disposition === "prepared" ? result.document : undefined }, context);
      }
    }, { source: state, scheduleFailure: {
      effectJournal: upkeepRun.effectJournal,
      record(latest) {
        const a = autonomyOf(latest);
        if ((a.upkeep?.lastSlot ?? -1) < slot.due) a.upkeep = { lastSlot: slot.due, lastSummary: scheduleAdmissionFailure };
      },
    } });
    if (!settled) {
      log(`Upkeep sweep: ${scheduleAdmissionFailure}`);
      return;
    }
    log(`Upkeep sweep ${new Date(slot.due).toISOString()}: ${result.disposition ?? "unfinished"}.`);
  }

  async function runReview(slot) {
    const expiresAt = slot + 60 * minute;
    const claimed = await serial(async () => {
      const { state, revision } = await store.load();
      const a = autonomyOf(state);
      const reviews = a.discretionaryReviews ?? [];
      if ((reviews.at(-1)?.slot ?? -1) >= slot) {
        cached = structuredClone(state);
        return;
      }
      if (reviewSignal?.aborted || now() >= expiresAt || a.paused) return;
      a.discretionaryReviews = [...reviews.map(item => item.outcome === "started"
        ? { ...item, outcome: "interrupted", finishedAt: now() } : item), { slot, outcome: "started" }].slice(-12);
      return saveCached(state, revision);
    });
    if (!claimed) return;
    const starting = claimed.state;
    const ownerAtStart = Math.max(latestOwnerMessageAt() ?? 0, starting.autonomy?.gate?.lastOwnerAt ?? 0);
    const result = await assistant.run(structuredClone(starting), {
      category: "upkeep", title: "Discretionary daytime review", instruction: "Look for one useful finding.",
      nextAt: slot, discretionaryReview: true, rounds: 12, timeoutMs: 120_000, signal: reviewSignal,
    }).catch(error => ({ disposition: "unavailable",
      reason: ["TimeoutError", "AbortError"].includes(error?.name) ? "review_timed_out" : "review_failed" }));
    await serial(async () => {
      const { state, revision } = await store.load();
      const a = autonomyOf(state);
      const receipt = a.discretionaryReviews?.find(item => item.slot === slot && item.outcome === "started");
      if (!receipt) return;
      const at = now();
      receipt.finishedAt = at;
      if (reviewSignal?.aborted || a.paused || state.forgetSourceRevision !== starting.forgetSourceRevision) {
        receipt.outcome = "interrupted";
      } else {
        receipt.sources = (result?.sources ?? []).slice(0, 8);
        receipt.outcome = result?.disposition === "quiet" ? "quiet" : "incomplete";
        receipt.reason = result?.reason ?? "decision_missing";
        if (result?.completedGoal) {
          const cited = result.completedGoal;
          const stillCompleted = a.goals?.some(goal =>
            goal.id === cited.id && goal.updatedAt === cited.updatedAt && goalCompletedForReview(goal));
          if (stillCompleted && !workUnderCleanup(state, "goal", cited.id)) receipt.completedGoal = cited;
          else Object.assign(receipt, { outcome: "incomplete", reason: "evidence_missing" });
        }
        const followUp = result?.followUp;
        const ownerMovedOn = (state.history ?? []).some(pair => pair.at > slot && pair.at > (starting.history.at(-1)?.at ?? 0)) ||
          (latestOwnerMessageAt() ?? 0) > ownerAtStart || hasPendingOwnerMessages();
        const current = followUp && currentWakeCommitment(state, followUp);
        if (current && !ownerMovedOn && at < expiresAt && result.disposition === "quiet" && result.reason === "already_handled") {
          a.replies = changeReply(a.replies, { id: followUp.id, action: "done" }, at).replies;
        }
        const message = withCalendarMoves(result?.message, result?.calendarMoves ?? [], zone);
        const calendarKey = result?.calendarMoves?.[0] && calendarMoveRef(result.calendarMoves[0]);
        if (["look", "decide"].includes(result?.disposition) && message && (result.eventKey || calendarKey) && credentialFree(message)) {
          const staleSubject = staleReviewSubject(state, result.goalId, result.interestId, at);
          receipt.outcome = "skipped";
          if (at >= expiresAt) receipt.reason = "window_expired";
          else if (ownerMovedOn) receipt.reason = "new_owner_activity";
          else if (followUp && !current) receipt.reason = "already_handled";
          else if (staleSubject) receipt.reason = staleSubject;
          else if ((a.gate?.outbox?.length ?? 0) >= 12) receipt.reason = "queue_full";
          else {
            if (result.verifiedEvidence) receipt.verifiedEvidence = {
              ...result.verifiedEvidence, privacyRevision: state.forgetSourceRevision,
            };
            const key = calendarKey ?? eventKey(followUp ? `commitment:${followUp.id}:${followUp.fingerprint}` : result.eventKey);
            const alreadyQueued = a.gate?.outbox?.some(item => item.key === key);
            const commitment = current && { id: current.id, updatedAt: current.updatedAt };
            const [offer] = result.draftOffer && !a.gate?.keys?.some(item => item.key === key) && !alreadyQueued
              ? addOffers(state, [{ ...result.draftOffer, ...(commitment ? { commitment } : {}) }], at) : [];
            const queued = !alreadyQueued && submit(state, { kind: result.disposition, key,
              message: offer ? renderOfferText([offer]) : message, calendarMoves: result.calendarMoves,
              expiresAt: offer ? Math.min(expiresAt, offer.expiresAt) : expiresAt,
              reviewSlot: slot, interestGoalId: result.goalId, interestId: result.interestId,
              ...(offer ? { offerIds: [offer.id] } : {}),
              ...(commitment ? { commitment } : {}),
            }, { now: at, zone });
            if (queued) {
              receipt.outcome = "queued";
              receipt.reason = "useful_finding";
            } else {
              receipt.reason = "already_sent";
              if (offer) settleOffers(state, [offer.id], "stale", "This change was already queued or sent.");
            }
          }
        }
      }
      await saveCached(state, revision);
      log(`Discretionary review ${new Date(slot).toISOString()}: ${receipt.outcome}${receipt.reason ? ` (${receipt.reason})` : ""}.`);
    });
  }

  function startReview(at) {
    if (!discretionaryReviews || reviewWork || reviewSignal?.aborted || at < reviewRetryAt) return;
    const slot = discretionaryReviewSlot(at, zone);
    if (slot === null || (cached.autonomy?.discretionaryReviews?.at(-1)?.slot ?? -1) >= slot) return;
    reviewWork = trackBackground(runReview(slot).catch(() => {
      // A rejected storage call may have committed. The next attempt checks
      // the durable claim before it runs the model.
      reviewRetryAt = now() + minute;
      recordDiagnostic("autonomy_pass_failed");
      log("Discretionary review did not finish.");
    }).finally(() => { reviewWork = undefined; }));
  }

  async function nightly(date) {
    const { state } = await store.load();
    if (state.autonomy?.nightly?.lastDate === date) return;
    const slot = ((state.autonomy?.nightly?.slot ?? -1) + 1) % selfLimits.snapshots;
    await snapshotPackets(slot);
    const nightlyRun = { category: "nightly", title: "Nightly consolidation", instruction: "Nightly consolidation", nextAt: now(),
      rounds: 40, timeoutMs: 600_000, journal: [], effectJournal: [], skills: ["self-upkeep"], profileDue: now() - (state.autonomy?.profileAt ?? 0) >= week };
    const result = await assistant.run(structuredClone(state), nightlyRun).catch(() => ({}));
    await rebuild();
    const settled = await settle(nightlyRun.journal, latest => {
      const a = autonomyOf(latest);
      a.nightly = { lastDate: date, slot, summary: (result.summary ?? "The consolidation did not finish.").slice(0, 400) };
      a.lookups = [];
      pruneSelfSchedules(latest, now());
    }, { source: state, scheduleFailure: {
      effectJournal: nightlyRun.effectJournal,
      record(latest) {
        const a = autonomyOf(latest);
        if (!a.nightly?.lastDate || a.nightly.lastDate < date) a.nightly = { lastDate: date, slot, summary: scheduleAdmissionFailure };
      },
    } });
    if (!settled) {
      log(`Nightly consolidation: ${scheduleAdmissionFailure}`);
      return;
    }
    log(`Nightly consolidation ${date}: context packets rebuilt.`);
    await backfillMemory?.().catch(() => log("Durable memory backfill could not finish."));
  }

  function learnDue(state, at) {
    const since = state.autonomy?.learnedThrough ?? 0;
    const pending = state.history.filter(pair => (pair.at ?? 0) > since);
    return settingsOf(state).learning && pending.length > 0 && (pending.length >= selfLimits.learnBacklog || at - pending.at(-1).at >= selfLimits.learnIdleMs);
  }

  function startRecentMemory(at) {
    if (!captureRecentMemory || !readRecentMemoryPending || recentMemoryWork || at < recentMemoryRetryAt) return;
    const enabled = () => !recentMemorySignal?.aborted && !cached.autonomy?.paused && settingsOf(cached).learning;
    if (!enabled()) return;

    const defer = () => {
      if (recentMemorySignal?.aborted) return;
      recentMemoryRetryAt = now() + 10 * minute;
      log("Recent durable memory synthesis deferred.");
    };
    // The durable-memory owner tracks active capture and fences it on close.
    recentMemoryWork = Promise.resolve().then(async () => {
      if (!enabled()) return;
      if (!recentMemoryPending) {
        const pending = await readRecentMemoryPending(selfLimits.learnBacklog);
        if (!pending.length || (pending.length < selfLimits.learnBacklog && at - pending.at(-1).at < selfLimits.learnIdleMs)) return;
      }
      if (!enabled()) return;
      recentMemoryPending = true;
      const { status } = await captureRecentMemory();
      if (status === "failed") defer();
      else recentMemoryPending = status === "more";
    }).catch(defer).finally(() => { recentMemoryWork = undefined; });
  }

  function nightlyDue(state, at) {
    const hour = new Date(wallTime(at, zone)).getUTCHours();
    const today = localDay(at, zone);
    return hour >= 4 && hour < 7 && state.autonomy?.nightly?.lastDate !== today ? today : null;
  }

  return {
    flush, learn,
    observe(state) {
      pruneSelfSchedules(state, now());
      cached = structuredClone(state);
    },
    ownerSpoke: (state, at) => ownerSpoke(state, { now: now(), zone, at }),
    propose: (state, item) => submit(state, item, { now: now(), zone }),
    rundown(state, body) {
      const lines = takeRollup(state, { now: now(), zone, reviewed: true });
      return lines.length ? `${body}\nHandled since the last rundown:\n${lines.map(line => "• " + line).join("\n")}` : body;
    },
    async tick() {
      if (busy) return null;
      busy = true;
      try {
        if (!cached?.autonomy?.paused && cached?.autonomy?.goals?.some(goal => goalResults.due(goal, now()))) {
          await goalResults.deliver().catch(() => log("A finished goal could not be delivered."));
        }
        const rundownDue = cached && fallbackDue(cached, now());
        await onTime().catch(() => log("The reminders could not be checked."));
        if (!cached) return null;
        const at = now();
        const a = cached.autonomy ?? {};
        if (a.paused) return null;
        startReview(at);
        startRecentMemory(at);
        if (a.gate?.outbox?.length) {
          await serial(async () => {
            const { state, revision } = await store.load();
            cached = structuredClone(state);
            await flush(state, revision);
          });
        }
        if (rundownDue) await fallbackRundown();
        if (learnDue(cached, at) && at >= learnRetryAt) {
          await learn().catch(() => {
            learnRetryAt = now() + 10 * minute;
            log("Learning pass deferred.");
          });
        }
        const night = nightlyDue(cached, at);
        const due = sweepSlot(at, zone, settingsOf(cached));
        const sweepDue = due !== null && at >= due + selfLimits.upkeepDelayMs && attempted.upkeep !== due && (a.upkeep?.lastSlot ?? -1) < due;
        const running = goalSteps.dayIsSpent(cached, at) ? undefined
          : runningGoals(cached).filter(goal => !goalSteps.waiting(goal, at)).sort((x, y) => x.updatedAt - y.updatedAt)[0];
        if (night && attempted.nightly !== night) {
          attempted.nightly = night;
          await nightly(night).catch(() => {
            recordDiagnostic("autonomy_pass_failed");
            log("Nightly consolidation did not finish.");
          });
        } else if (sweepDue) {
          attempted.upkeep = due;
          await upkeep({ due }).catch(() => {
            recordDiagnostic("autonomy_pass_failed");
            log("Upkeep sweep did not finish.");
          });
        } else if (settingsOf(cached).meetingPrep && prepDue(calendar?.events ?? [], at)) {
          await focused("prep", prepDue(calendar.events, at)).catch(() => log("Meeting preparation did not finish."));
        } else if (settingsOf(cached).meetingDebrief && debriefDue(calendar?.events ?? [], at)) {
          await focused("debrief", debriefDue(calendar.events, at)).catch(() => log("Meeting follow-up did not finish."));
        } else if (running) {
          await goalSteps.runStep(running.id).catch(() => {
            recordDiagnostic("goal_step_failed");
            log("A goal step did not finish.");
          });
        }
        if (running?.handoff?.browser && cached.autonomy?.goals?.some(goal =>
          goal.id === running.id && goal.status === goalStatus.active && goal.update)) return now() + 500;
        const active = goalSteps.dayIsSpent(cached, now()) ? [] : runningGoals(cached);
        if (active.some(goal => !goalSteps.waiting(goal, now()))) return now() + 500;
        if (cached.autonomy?.goals?.some(goalResults.pending)) return now() + selfLimits.goalDeliveryRetryMs;
        if (active.length) return active.reduce((earliest, goal) => Math.min(earliest, goalSteps.nextAt(goal)), Infinity);
      } finally {
        busy = false;
      }
      return null;
    },
  };
}
