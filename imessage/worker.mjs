import { workUnderCleanup } from "../privacy/reviewed-work-cleanup.mjs";
import { forgetCommand, forgetPreviewReply } from "../privacy/forget-plan.mjs";
import { credentialEntry } from "./credential-intake.mjs";
import { replyStyle } from "./reply-style.mjs";
import { effectText } from "./message-effect.mjs";
import { mergeOwnerTurn } from "./merge-owner-turn.mjs";
import { checkedSources } from "../autonomy/checked-sources.mjs";
import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";
import { startTurnCheckIns } from "./turn-check-ins.mjs";
import { naturalPermissionIntent, permissionCommand } from "../permission/permission-router.mjs";
import { goalStatus } from "../autonomy/goals/goal.mjs";
import { explainProviderFailure } from "../providers/explain-provider-failure.mjs";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { recentTalk } from "../permission/create-judge.mjs";
import { approvalStatus, ownerApprovalCommand, ownerApprovalMode } from "../permission/owner-approval.mjs";
import { maxSettledOwnerRows, nextOccurrence, scheduleTools, stateSchema } from "../autonomy/schedules.mjs";
import { boundHistory, checkpointPlan, historyPair, mergeCheckpoint, rewriteOwnerWords } from "../history/compaction.mjs";
import { recoverCheckpoint } from "../history/checkpoint-contract.mjs";
import { recordActivity, todoTools } from "../autonomy/todos.mjs";
import { eventKey } from "../autonomy/unprompted-text-gate.mjs";
import { ongoingForSummary } from "../ongoing/describe-ongoing-work.mjs";

const gmailConnectRequest = /^(?:please\s+)?(?:connect|link|authorize|set up) (?:my |another )?gmail[.!?]*$/i;
const gmailLinkRequest = /^(?:(?:send|text) me (?:the )?)?gmail (?:sign[- ]in|oauth|connect)(?: link)?[.!?]*$/i;
const gmailStatusRequest = /^check (?:my )?gmail connection[.!?]*$/i;
const preferenceCommand = /^proactive preferences:\s*(.+)$/is;
const standingNoticeFeedback = /^(?:going forward|from now on|as a standing preference)[, ]+((?:only |never |don't |do not )?(?:text|notify|alert|tell) me\b.+)$/is;
const preferenceStatus = /^(?:show|list) (?:my )?proactive preferences[.!?]*$/i;
const publishRequest = /^publish (github pages|vercel) ([a-z][a-z0-9]*(?:-[a-z0-9]+)*)[.!]?$/i;
const stopRequest = /^(?:please\s+)?stop[.!]?$/i;

const bubble = 650;

function pieces(paragraph) {
  if (paragraph.length <= bubble) return [paragraph];
  const parts = [];
  let current = "";
  const add = (unit, joiner) => {
    if (current && (current + joiner + unit).length > bubble) {
      parts.push(current);
      current = "";
    }
    current = current ? current + joiner + unit : unit;
  };
  for (const sentence of paragraph.split(/(?<=[.!?]["”’)]*)\s+(?=\S)/)) {
    if (sentence.length <= bubble) add(sentence, " ");
    else for (const word of sentence.split(/\s+/)) for (const chunk of word.match(new RegExp(`.{1,${bubble}}`, "gs"))) add(chunk, " ");
  }
  if (current) parts.push(current);
  return parts;
}

export function bubbles(body) {
  const texts = [];
  const paragraphs = body.split(/\n\s*\n/).map(item => item.trim()).filter(Boolean)
    .filter((item, index, all) => index === 0 || item.replace(/\s+/g, " ") !== all[index - 1].replace(/\s+/g, " "));
  for (const part of paragraphs.flatMap(pieces)) {
    if (texts.length && (texts.at(-1) + "\n\n" + part).length <= bubble) texts[texts.length - 1] += "\n\n" + part;
    else texts.push(part);
  }
  return texts;
}

function closingQuestion(markdown) {
  const last = markdown.trim().split(/\n\s*\n/u).at(-1)?.trim();
  return last && last.length <= 500 && last.endsWith("?") && !last.startsWith("#") && durableTextIsSafe(last) ? last : undefined;
}

export function formatDelivery(body) {
  if (body?.messageEffect) return [{ text: effectText(body.messageEffect)?.text ?? "" }];
  if (typeof body !== "string") {
    const followUp = body.followUp?.trim() ?? (body.format === "markdown" && body.markdown?.length > 24_000 ? closingQuestion(body.markdown) : undefined);
    return [{ text: body.caption?.trim() || `${body.title} is attached.`, attachment: body },
      ...(followUp && durableTextIsSafe(followUp) ? [{ text: followUp }] : [])];
  }
  const texts = bubbles(body);
  if (texts.length <= 3) return texts.map(text => ({ text }));
  const question = closingQuestion(body);
  const followUp = question && !texts[0].includes(question) ? [{ text: question }] : [];
  return [{ text: `${texts[0]}\n\nThe full version is attached.`, attachment: {
    title: "iPhone AI Agent", markdown: body, format: "pdf",
  } }, ...followUp];
}

export function progressLine(names) {
  const seen = checkedSources(names).slice(0, 2);
  return seen.length ? `Checking ${seen.join(" and ")}.` : null;
}

function failureText({ timedOut, status, reason, done, providerId, detail }) {
  const after = done ? ` after checking ${done}` : "";
  if (timedOut) return `I ran out of time on that${after}. I stopped there, so tell me if you want me to keep going.`;
  if (status) return explainProviderFailure({ providerId: providerId ?? "openrouter", status, detail });
  if (reason === "steps") return `I ran out of steps${after} before I could finish. Ask me to continue and I’ll pick it up.`;
  if (reason === "length") return `I ran out of room before I could finish that${after}. Ask me again, or for one piece of it at a time.`;
  if (reason === "reply") return `My model sent back something I couldn’t use${after}. Ask me again.`;
  return `Something broke on my side${after}. Ask me again, or ask what I got through.`;
}

const scheduleRetry = { quickTries: 2, quickMs: 10 * 60_000, hourlyMs: 60 * 60_000, windowMs: 10 * 60 * 60_000 };

function ownerRowSettled({ cursor, settledOwnerRows }, rowid) {
  return rowid <= (cursor ?? 0) || (settledOwnerRows?.includes(rowid) ?? false);
}

function settleOwnerRows(state, pending, rows, highestOfferedOwnerRow) {
  const settled = new Set([...(state.settledOwnerRows ?? []), ...rows]);
  let nextPending = Infinity;
  for (const rowid of pending) {
    if (!settled.has(rowid) && rowid > (state.cursor ?? 0)) nextPending = Math.min(nextPending, rowid);
  }
  let cursor = state.cursor;
  for (const rowid of settled) {
    if (rowid <= highestOfferedOwnerRow && rowid < nextPending && rowid > (cursor ?? 0)) cursor = rowid;
  }
  const settledOwnerRows = [...settled].filter(rowid => rowid > (cursor ?? 0)).sort((a, b) => a - b);
  return { cursor, settledOwnerRows };
}

export function createWorker({ store, assistant, send, sendEffect, now = Date.now, log = () => {}, recordFailure = () => {}, connectGmail, countGmail, zone, summarize, publishSite, autonomy, agents, react, presence, preservesDesktop = () => false, transcript, checkpoint, judge, initialOwnerSettlement, captureOwnerTurn, forgetPlan, permissionRouter, harnessContinuation, writeCheckIn, credentialIntake, progressAfterMs = 25_000, parallelRequests = false }) {
  if (harnessContinuation && !permissionRouter?.supports(harnessContinuation.adapter.name)) {
    throw new TypeError("The Messages continuation requires its registered adapter.");
  }
  parallelRequests ||= Boolean(harnessContinuation);
  let tail = Promise.resolve();
  let serialVersion = 0;
  let serialRunning = false;
  let scheduledRun;
  const ownerTurns = new Map();
  const skillNotices = new Map();
  const work = new Set();
  const deadline = new AbortController();
  const captureShutdown = new AbortController();
  let closing = false;
  let shutdownPromise;
  let shutdownFailed = false;
  let compacting;
  let retryCompactionAt = 0;
  let tapbackFailures = 0;
  let tapbackPreference = true;
  let effectsPreference = false;
  let tapbacksOffUntil = 0;
  let presenceCleanup;
  let condensing;
  let running;
  const pendingOwnerRows = new Set();
  let latestOwnerArrival;
  const pendingApprovalRevocations = new Set();
  let highestOfferedOwnerRow = 0;
  let approvalFocus;
  let forgetPreviewFocus;
  const pendingForgetChanges = new Map();
  let forgetSourceRevision;
  let messageDelivery = 0;
  let activePresence;
  let ownerSettlement;
  let settlementLoad;
  let settlementFailure;

  const sharesActiveTurn = (turn, chatId) => !harnessContinuation || turn.harnessOrigin?.chatId === chatId;

  function track(job) {
    work.add(job);
    void job.then(
      () => { work.delete(job); },
      () => {
        work.delete(job);
        if (closing && !deadline.signal.aborted) shutdownFailed = true;
      },
    );
    return job;
  }

  function shutdown({ timeoutMs = 15_000, waitFor = [] } = {}) {
    if (shutdownPromise) return shutdownPromise;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) {
      throw new RangeError("Worker shutdown requires a finite timeout.");
    }
    closing = true;
    captureShutdown.abort();
    let timer;
    const expired = new Promise(resolve => {
      timer = setTimeout(() => {
        resolve({ disposition: "timeout" });
        deadline.abort();
        for (const turn of ownerTurns.values()) turn.controller.abort(deadline.signal.reason);
      }, timeoutMs);
    });
    const drained = (async () => {
      for (const job of waitFor) track(job);
      // Compaction and in-flight callbacks can enqueue additional serial work.
      while (work.size && !deadline.signal.aborted) await Promise.allSettled([...work]);
      return { disposition: shutdownFailed || settlementFailure ? "failed" : "drained" };
    })();
    shutdownPromise = Promise.race([expired, drained]).finally(() => clearTimeout(timer));
    return shutdownPromise;
  }

  function rememberOwnerSettlement({ cursor, settledOwnerRows, autonomy, forgetSourceRevision: sourceRevision }) {
    forgetSourceRevision = sourceRevision;
    tapbackPreference = autonomy?.settings?.tapbacks !== false;
    effectsPreference = autonomy?.settings?.messageEffects === true;
    tapbacksOffUntil = autonomy?.tapbackOffUntil ?? 0;
    highestOfferedOwnerRow = Math.max(highestOfferedOwnerRow, cursor ?? 0);
    ownerSettlement = { cursor, settledOwnerRows: [...(settledOwnerRows ?? [])] };
    for (const rowid of pendingForgetChanges.keys()) {
      if (ownerRowSettled(ownerSettlement, rowid)) pendingForgetChanges.delete(rowid);
    }
  }
  if (initialOwnerSettlement) rememberOwnerSettlement(initialOwnerSettlement);

  async function commitOwnerState(state, revision, rows) {
    deadline.signal.throwIfAborted();
    try {
      if (rows) {
        if (latestOwnerArrival !== undefined) loop?.ownerSpoke(state, latestOwnerArrival);
        const { cursor, settledOwnerRows } = settleOwnerRows(state, pendingOwnerRows, rows, highestOfferedOwnerRow);
        if (settledOwnerRows.length > maxSettledOwnerRows) throw new Error("Owner row settlement exceeds its receipt limit.");
        state.cursor = cursor;
        if (settledOwnerRows.length) state.settledOwnerRows = settledOwnerRows;
        else delete state.settledOwnerRows;
      }
      const saved = await store.save(state, revision);
      if (saved.state.forgetSourceRevision !== forgetSourceRevision) {
        for (const turn of ownerTurns.values()) turn.checkIns.close();
      }
      rememberOwnerSettlement(saved.state);
      for (const rowid of rows ?? []) pendingOwnerRows.delete(rowid);
      harnessContinuation?.permissionChanged(saved.state);
      return saved;
    } catch (error) {
      settlementFailure = error;
      recordFailure("state_claim_unknown");
      throw error;
    }
  }

  function compactTranscript() {
    if (closing || !transcript || !checkpoint || condensing || !transcript.due()) return condensing;
    condensing = track((async () => {
      const plan = transcript.plan();
      if (!plan) return;
      if (loop) await loop.learn().catch(() => log("Learning pass deferred."));
      deadline.signal.throwIfAborted();
      let markdown;
      let recovered = false;
      try {
        markdown = await checkpoint(plan, { ongoing: ongoingForSummary((await store.load()).state, now(), zone) });
      } catch {
        markdown = recoverCheckpoint(plan);
        recovered = true;
      }
      const saved = await serial(() => transcript.commit(plan, markdown, { recovered }));
      if (saved) log(`Conversation compacted through turn ${plan.through}${recovered ? " with a reduced-detail checkpoint" : ""}: about ${transcript.estimate()} tokens now.`);
    })().catch(() => {
      if (closing && !deadline.signal.aborted) shutdownFailed = true;
      log("Conversation compaction did not finish.");
    }).finally(() => { condensing = undefined; }));
    return condensing;
  }

  function compactHistory() {
    if (closing || !summarize || compacting || now() < retryCompactionAt) return compacting;
    compacting = track((async () => {
      if (loop) await loop.learn().catch(() => log("Learning pass deferred."));
      const { state } = await store.load();
      const plan = checkpointPlan(state, now());
      if (!plan) return;
      deadline.signal.throwIfAborted();
      const entries = await summarize(plan);
      await serial(async () => {
        const { state: latest, revision } = await store.load();
        if (mergeCheckpoint(latest, plan, entries, now())) {
          await store.save(latest, revision);
          log("Conversation checkpoint saved.");
        }
      });
    })().catch(() => {
      if (closing && !deadline.signal.aborted) shutdownFailed = true;
      retryCompactionAt = now() + 60_000;
      log("Conversation compaction deferred.");
    }).finally(() => { compacting = undefined; }));
    return compacting;
  }

  function serial(operation) {
    const job = tail.then(async () => {
      deadline.signal.throwIfAborted();
      if (settlementFailure) throw settlementFailure;
      serialRunning = true;
      const version = ++serialVersion;
      try { return await operation(version); } finally { serialRunning = false; }
    });
    tail = job.catch(() => {});
    return track(job);
  }

  // Trusted host callers verify and claim the exact action before using this
  // seam. A queue's synchronous admission check runs again before the write.
  function serializeOwnerState({ expectedRevision, name, args, canProceed }) {
    return serial(async () => {
      const { state, revision } = await store.load();
      if (closing) return { status: "blocked", revision };
      if (revision !== expectedRevision) return { status: "stale", revision };
      const taskTool = [...scheduleTools(state, now), ...todoTools(state, now, true)].find(tool => tool.name === name);
      const parsed = taskTool?.schema.safeParse(args);
      if (!parsed?.success) return { status: "blocked", revision };
      try {
        if (canProceed !== undefined && canProceed() !== true) return { status: "blocked", revision };
      } catch {
        return { status: "blocked", revision };
      }
      const result = taskTool.run(parsed.data);
      if (result.error) return { status: "blocked", revision, result };
      if (name === "todo_list" || name === "scheduled_task_list") return { status: "confirmed", revision, result };
      const saved = await commitOwnerState(state, revision);
      loop?.observe(saved.state);
      return { status: "confirmed", revision: saved.revision, result };
    });
  }

  async function deliver(body, attachment, { reportUnknown = true, chatId, previewCode, promptCode, promptRow = highestOfferedOwnerRow, effect, effectRow } = {}) {
    if (deadline.signal.aborted) return "unknown";
    try {
      const text = replyStyle(body ?? "");
      if (!text && !attachment) return "suppressed";
      // A later outbound message removes focus, even if its delivery is uncertain.
      const delivery = ++messageDelivery;
      approvalFocus = undefined;
      forgetPreviewFocus = undefined;
      if (effect && !attachment && !promptCode && !previewCode && effectRow === highestOfferedOwnerRow && typeof sendEffect === "function") {
        const outcome = await sendEffect({ chatId, rowid: effectRow, text, effect, signal: deadline.signal });
        if (outcome === "accepted") return "effect-accepted";
        if (outcome !== "not-sent") throw new Error("Native Messages effect acceptance unknown.");
      }
      if (chatId === undefined) await send(text, attachment);
      else await send(text, attachment, { chatId });
      if (messageDelivery === delivery && highestOfferedOwnerRow === promptRow) {
        if (previewCode) forgetPreviewFocus = { code: previewCode, chatId, ownerRow: promptRow };
        if (promptCode) approvalFocus = { code: promptCode, chatId, ownerRow: promptRow };
      }
      return "accepted";
    } catch {
      recordFailure("messages_send_unknown");
      if (reportUnknown) log("Messages did not confirm acceptance. The text will not be resent automatically.");
      return "unknown";
    }
  }

  async function deliverAnswer(body, parts = formatDelivery(body), chatId, permissionPrompt, effectOptions, canSend = () => true) {
    const accepted = [];
    for (const part of parts) {
      if (!canSend()) break;
      const receipt = await deliver(part.text, part.attachment, {
        chatId, ...(accepted.length === parts.length - 1 ? permissionPrompt : {}),
        ...(parts.length === 1 ? effectOptions : {}),
      });
      if (receipt !== "accepted" && receipt !== "effect-accepted") break;
      // The attachment formatter can change the caption when it falls back to Markdown.
      const text = part.attachment ? `[Messages accepted the attachment “${part.attachment.title}”.]` : replyStyle(part.text);
      accepted.push(receipt === "effect-accepted" ? `${text}\n[Messages accepted the ${effectOptions.effect} effect.]` : text);
    }
    const acceptedParts = accepted.length;
    const totalParts = parts.length;
    const outcome = !acceptedParts ? "unknown" : acceptedParts === totalParts ? "accepted" : "partial";
    return { receipt: { outcome, totalParts, acceptedParts }, acceptedText: accepted.join("\n\n") };
  }

  function deliveryAnnotation({ outcome, acceptedParts, totalParts }) {
    if (outcome === "accepted") return "";
    if (!totalParts) return "[No reply parts were dispatched.]";
    const unsent = totalParts - acceptedParts - 1;
    return `[Messages receipt ${outcome}: ${acceptedParts} of ${totalParts} parts accepted. The next receipt is unknown. ${unsent} later parts were never attempted.]`;
  }

  function withAnnotation(text, annotation) {
    return [text, annotation].filter(Boolean).join("\n\n");
  }

  const speak = (state, situation, fallback) => assistant.say ? assistant.say(state, situation, fallback) : fallback;
  const exact = "Keep every name, number, time and quoted phrase exact.";

  const transcriptWriteFailed = () => {
    recordFailure("transcript_write_failed");
    log("The conversation transcript could not be written.");
  };
  const remember = (user, assistant) => transcript?.append({ user, assistant }).catch(transcriptWriteFailed);
  const onItsOwn = text => remember(`[Runtime note: Alex did not text. You sent the next message on your own at ${new Date(now()).toISOString()}.]`, text);
  async function deliverUnprompted(text, attachment, options) {
    const receipt = await deliver(text, attachment, options);
    if (receipt === "accepted" && text) await onItsOwn(attachment ? `${text}\n[You attached the file “${attachment.title}”.]` : text);
    return receipt;
  }

  const loop = autonomy?.attach({ store, serial, assistant, deliver: deliverUnprompted, mail: false, hasPendingOwnerMessages: () => pendingOwnerRows.size > 0,
    latestOwnerMessageAt: () => latestOwnerArrival, trackBackground: track, reviewSignal: captureShutdown.signal });

  let agentNotices;
  function notifyFinishedAgents() {
    if (!agents || pendingOwnerRows.size || closing) return;
    if (agentNotices) return agentNotices;
    agentNotices = track((async () => {
      const { state } = await store.load();
      if (!pendingOwnerRows.size && !closing) await tellAgentRuns(state);
    })().catch(() => log("The agent completion notices could not be checked."))
      .finally(() => { agentNotices = undefined; }));
    return agentNotices;
  }

  async function tellAgentRuns(state) {
    const ended = agents ? await agents.finished().catch(() => {
      log("The ended agent runs could not be read.");
      return [];
    }) : [];
    for (const run of ended) {
      let body;
      let parts;
      try {
        body = await speak(state, { facts: run.facts, guide: run.guide }, run.fallback);
        parts = formatDelivery(body);
      } catch {
        log("An agent completion text could not be prepared. It is still pending.");
        continue;
      }
      if (closing || deadline.signal.aborted || pendingOwnerRows.size) return;
      if (!parts.length || !await agents.claimNotice(run.id).catch(() => {
        log("The agent completion text claim could not be saved.");
        return false;
      })) continue;
      const { receipt } = await deliverAnswer(body, parts);
      await agents.settleNotice(run.id, receipt).catch(() => {
        log("The agent completion text receipt could not be saved.");
      });
      deadline.signal.throwIfAborted();
      if (receipt.outcome === "accepted" && typeof body === "string") await onItsOwn(body);
      log(`Agent run ${run.id} ${run.state}: text to the owner ${receipt.outcome}.`);
    }
  }

  function noticePresence(rowid) {
    if (!presence || presenceCleanup || closing) return;
    if (activePresence) return activePresence.rowid === rowid ? activePresence.noticed : undefined;
    const entry = { rowid };
    activePresence = entry;
    entry.noticed = track(Promise.resolve().then(() =>
      presence.noticeOwnerText(() => activePresence === entry && !closing)).catch(() => false));
    return entry.noticed;
  }

  function clearPresence(rowid, reaction) {
    if (activePresence?.rowid !== rowid) return;
    const { noticed } = activePresence;
    activePresence = undefined;
    presenceCleanup = track(noticed.then(async () => {
      await reaction;
      await presence.stopTyping();
    }).catch(() => {}).finally(() => { presenceCleanup = undefined; }));
    return presenceCleanup;
  }

  function publishHarnessApproval({ actor, name, args, signal }, origin) {
    return track((async () => {
      const current = () => !closing && !deadline.signal.aborted && !signal?.aborted &&
        !origin.signal.aborted && name === harnessContinuation.adapter.name && actor.kind === "messages" &&
        actor.chatId === origin.chatId && ownerTurns.get(origin.sourceRow)?.harnessOrigin === origin &&
        !pendingApprovalRevocations.size;
      if (!current()) return { status: "blocked" };
      const proposal = await permissionRouter.prepare(name, args, { signal });
      if (!proposal) return { status: "blocked" };
      const pending = await serial(async () => {
        const { state, revision } = await store.load();
        if (!current() || state.forgetSourceRevision !== origin.privacyRevision) return;
        const routed = permissionRouter.route(state, proposal, actor.chatId, origin.privacyRevision, "ask");
        if (routed.pending !== true) return;
        const request = state.permissionRouting.requests.find(item => item.status === "pending" &&
          item.chatId === actor.chatId && item.adapter === name && item.binding === proposal.binding);
        if (!request) return;
        const saved = await commitOwnerState(state, revision);
        loop?.observe(saved.state);
        return { code: request.code, text: routed.text };
      });
      if (!pending) return { status: "blocked" };
      const release = async () => {
        await serial(async () => {
          const { state, revision } = await store.load();
          const request = state.permissionRouting?.requests.find(item => item.code === pending.code &&
            item.chatId === actor.chatId && item.adapter === name && item.binding === proposal.binding);
          if (request?.status !== "pending") return;
          permissionRouter.command(state, { action: "decline", code: pending.code }, actor.chatId);
          const saved = await commitOwnerState(state, revision);
          loop?.observe(saved.state);
        });
      };
      const remove = () => {
        void release().catch(() => log("The stopped code approval could not be cleared."));
      };
      signal?.addEventListener("abort", remove, { once: true });
      const outcome = current() ? await deliver(pending.text, undefined, {
        chatId: actor.chatId, promptCode: pending.code, promptRow: highestOfferedOwnerRow,
      }) : "suppressed";
      if (outcome === "accepted" && current()) return { status: "pending" };
      signal?.removeEventListener("abort", remove);
      await release();
      return { status: "blocked" };
    })());
  }
  harnessContinuation?.attachPublisher(publishHarnessApproval);

  function dispatchPermission(request) {
    return track((async () => {
      const canProceed = async () => {
        const { state } = await store.load();
        return !closing && !pendingApprovalRevocations.size && !pendingForgetChanges.size && permissionRouter.canDispatch(state, request);
      };
      const canRetain = async () => {
        const { state } = await store.load();
        return !closing && !pendingApprovalRevocations.size && !pendingForgetChanges.size && permissionRouter.canRetainSession(state, request);
      };
      const result = await canProceed()
        ? await permissionRouter.execute(request, deadline.signal, canProceed, canRetain)
        : { status: "blocked", text: "The approval expired or was superseded before dispatch. Nothing ran." };
      const saved = await serial(async () => {
        const { state, revision } = await store.load();
        if (!permissionRouter.settle(state, request, result.status)) return false;
        const receipt = await store.save(state, revision);
        harnessContinuation?.permissionChanged(receipt.state);
        loop?.observe(receipt.state);
        return true;
      }).catch(() => false);
      if (saved && result.ownerReply) {
        const final = await result.ownerReply;
        if (final?.outcome === "accepted" && final.fromRun) return;
        if (final && final.outcome !== "accepted" && final.totalParts > 0) return;
      }
      if (result.privateOwnerText) {
        const current = saved && await store.load().then(({ state }) =>
          !closing && !pendingApprovalRevocations.size && !pendingForgetChanges.size &&
          (state.permissionRouting?.revision ?? 0) === request.permissionRevision &&
          state.forgetSourceRevision === request.privacyRevision, () => false);
        const outcome = current ? await deliver(result.privateOwnerText, undefined, { chatId: request.chatId }) : "unknown";
        if (outcome === "accepted") await onItsOwn(result.text);
        else if (!result.discardPrivateOwnerOutput()) {
          recordFailure("private_owner_output_revocation_unconfirmed");
          log("Could not revoke a privately delivered link after its delivery was unconfirmed.");
        }
        if (saved) return;
      }
      const text = saved ? result.text : "I couldn’t save the approved action’s result. Check the source before trying again.";
      const response = await deliver(text, undefined, { chatId: request.chatId });
      if (response === "accepted") await onItsOwn(text);
    })().catch(() => log("Permission action settlement became unavailable.")));
  }

  async function receive(rowid, text, origin, timing, checkIns, visualPresence, permission, forgetting) {
    const readVersion = serialRunning ? null : serialVersion;
    const { state: workerState, revision } = await store.load();
    const readSerialVersion = !serialRunning && readVersion === serialVersion ? readVersion : null;
    timing.stateLoaded = performance.now();
    deadline.signal.throwIfAborted();
    if (ownerRowSettled(workerState, rowid)) {
      pendingOwnerRows.delete(rowid);
      return;
    }
    if (forgetting) {
      await forgetPlan({ command: forgetting, state: workerState, revision, rowid, chatId: origin.chatId,
        commit: async (...args) => {
          const saved = await commitOwnerState(...args);
          loop?.observe(saved.state);
          return saved;
        },
        load: () => store.load(),
        send: (body, options) => deliver(body, undefined, { ...options, chatId: origin.chatId, promptRow: rowid }),
        signal: deadline.signal,
        revoked: () => [...pendingForgetChanges].some(([newerRow, chatId]) => newerRow > rowid && chatId === origin.chatId) });
      return;
    }
    const approval = ownerApprovalCommand(text);
    if (approval) {
      if (approval.mode === "proceed") workerState.approvalMode = approval.mode;
      if (approval.mode === "ask") {
        delete workerState.approvalMode;
        permissionRouter?.revokeStanding(workerState);
      }
      await commitOwnerState(workerState, revision, [rowid]);
      pendingApprovalRevocations.delete(rowid);
      await deliver(approvalStatus(ownerApprovalMode(workerState)));
      return;
    }
    if (permission) {
      const proposal = permission.action === "check" &&
        await permissionRouter.prepare(permission.adapter, {}, { signal: deadline.signal });
      const result = permission.action === "check"
        ? proposal
          ? permissionRouter.route(workerState, proposal, origin.chatId, workerState.forgetSourceRevision, "ask")
          : { text: "The local permission check is unavailable." }
        : permissionRouter.command(workerState, permission, origin.chatId);
      const saved = await commitOwnerState(workerState, revision, [rowid]);
      pendingApprovalRevocations.delete(rowid);
      loop?.observe(saved.state);
      if (result.dispatch) void dispatchPermission(result.dispatch);
      else await deliver(result.text, undefined, { chatId: origin.chatId, promptCode: result.promptCode, promptRow: rowid });
      return;
    }
    const publish = publishSite && publishRequest.exec(text.trim());
    if (publish) {
      const [, host, slug] = publish;
      await commitOwnerState(workerState, revision, [rowid]);
      void track((async () => {
        deadline.signal.throwIfAborted();
        try {
          const result = await publishSite(host.toLowerCase() === "vercel" ? "vercel" : "github-pages", slug.toLowerCase());
          await deliver(result);
        } catch {
          await deliver("I couldn’t start that publish. Check the provider and exact staged site name.");
        }
      })());
      return;
    }
    const preference = (preferenceCommand.exec(text.trim())?.[1] ??
      standingNoticeFeedback.exec(text.trim())?.[1])?.trim();
    if (!autonomy && (preference || preferenceStatus.test(text.trim()))) {
      const clearing = /^clear$/i.test(preference ?? "");
      const safe = preference && preference.length <= 800 &&
        historyPair(now(), preference, "").user === preference;
      if (clearing) delete workerState.proactivePreference;
      else if (safe) workerState.proactivePreference = preference;
      await commitOwnerState(workerState, revision, [rowid]);
      const outcome = clearing ? "Cleared your proactive preferences." : safe ? "Saved. I’ll use that when deciding what to text you."
        : preference ? "Keep it under 800 characters and leave out credentials."
          : workerState.proactivePreference ?? "I use the morning rundown and only text later when something needs your attention.";
      await deliver(await speak(workerState, { asked: text, facts: [clearing ? "His saved proactive preference was cleared."
        : safe ? `His proactive preference was saved as: ${preference}` : preference ? "The preference was not saved: it was over 800 characters or held credentials."
          : `His saved proactive preference is: ${workerState.proactivePreference ?? "none, so the default applies: a morning rundown, and later texts only when something needs him."}`],
      guide: exact }, outcome));
      return;
    }
    if (countGmail && gmailStatusRequest.test(text.trim())) {
      await commitOwnerState(workerState, revision, [rowid]);
      let message;
      try {
        const result = await countGmail();
        const { count, omittedConnections } = typeof result === "number" ? { count: result, omittedConnections: 0 } : result;
        if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(omittedConnections) || omittedConnections < 0) {
          throw new Error("Gmail connection count is unavailable.");
        }
        message = count === 1 ? "I see one saved Gmail connection with mail access."
          : count > 1 ? `I see ${count} saved Gmail connections with mail access.`
            : omittedConnections > 0 ? "I couldn’t verify any saved Gmail connection with mail access."
              : "I don’t see a saved Gmail connection with mail access. Text “Connect Gmail” to get a sign-in link.";
        if (omittedConnections > 0) {
          message += ` The connection list was incomplete. I couldn’t verify ${omittedConnections} account${omittedConnections === 1 ? "" : "s"}.`;
        }
      } catch {
        message = "I couldn’t check the Gmail connection right now.";
      }
      await deliver(await speak(workerState, { asked: text, facts: [message], guide: exact }, message));
      return;
    }
    if (connectGmail && (gmailConnectRequest.test(text.trim()) || gmailLinkRequest.test(text.trim()))) {
      await commitOwnerState(workerState, revision, [rowid]);
      let lead;
      let link;
      try {
        link = await connectGmail();
        lead = "Tap to approve Gmail access. Once you're done, text “Check Gmail connection.”";
      } catch {
        log("Gmail authorization link was unavailable.");
        link = "https://mcpscraper.dev/dashboard/integrations/google-mail";
        lead = "Start Gmail setup here and approve access in your browser.";
      }
      const written = await speak(workerState, { asked: text, facts: [lead],
        guide: "The runtime adds the link on its own line right after your text. Do not write a link or mention a URL." }, lead);
      await deliver(`${written}

${link}`);
      return;
    }
    loop?.ownerSpoke(workerState, latestOwnerArrival);
    if (autonomy && workerState.proactivePreference) await autonomy.adoptPreference(workerState).catch(() => log("The saved preference could not be moved into the preferences note."));
    await transcript?.seed(workerState.history).catch(() => log("The conversation transcript could not be seeded."));
    deadline.signal.throwIfAborted();
    const originalWorkerState = parallelRequests ? structuredClone(workerState) : workerState;
    let proposedWorkerState = structuredClone(workerState);
    let answer;
    let answered = false;
    const steps = [];
    let gesture;
    let reactionDispatched = false;
    const noticed = visualPresence ? noticePresence(rowid) : undefined;
    const tapbacksRest = (workerState.autonomy?.tapbackOffUntil ?? 0) > now();
    const tap = visualPresence && react && workerState.autonomy?.settings?.tapbacks !== false && !tapbacksRest && tapbackFailures < 1 && Number.isSafeInteger(origin.chatId) ? reaction => {
      if (deadline.signal.aborted) return Promise.resolve(false);
      if (gesture) return gesture.reaction === reaction ? gesture.sent : Promise.resolve(false);
      gesture = { reaction, sent: track((async () => {
        await noticed;
        if (answered || checkIns.acknowledged || closing || presenceCleanup || !tapbackPreference || rowid < highestOfferedOwnerRow) return false;
        checkIns.suppressOpening();
        // imsg reacts to the latest or selected message. Text delivery waits once this starts.
        reactionDispatched = true;
        let sent = false;
        try {
          sent = await react(origin.chatId, reaction, rowid);
        } catch {
          // The failed submission has no reaction receipt.
        }
        if (sent === "unavailable") return false;
        tapbackFailures = sent ? 0 : tapbackFailures + 1;
        if (!sent) {
          recordFailure("tapback_unconfirmed");
          log("A tapback did not go through. Tapbacks are off for a day.");
        }
        if (sent) checkIns.acceptedReaction(reaction);
        return sent;
      })()) };
      return gesture.sent;
    } : undefined;
    const onProgress = names => { steps.push(...names); checkIns.onProgress(names); };
    const turn = running = { rowid, working: true, done: Promise.withResolvers(), controller: new AbortController(), checkIns, inbox: [], taken: [], stops: [], pendingSteering: new Set(),
      text, steps, checkedSteps: [], talk: recentTalk(workerState.history) };
    const originChat = Number.isSafeInteger(origin.chatId) && origin.chatId > 0 ? origin.chatId : undefined;
    const messageEffectTransport = Boolean(originChat && typeof sendEffect === "function");
    const messageEffects = visualPresence && messageEffectTransport && workerState.autonomy?.settings?.messageEffects === true;
    if (harnessContinuation && originChat) {
      turn.harnessWaits = 0;
      turn.harnessReply = Promise.withResolvers();
      turn.harnessOrigin = Object.freeze({
        chatId: originChat, sourceRow: rowid, privacyRevision: workerState.forgetSourceRevision,
        signal: turn.controller.signal, reply: turn.harnessReply.promise,
        changeWaiting: async delta => {
          turn.harnessWaits += delta;
          if (delta > 0) {
            turn.harnessUsed = true;
            checkIns.close();
            await checkIns.settled();
          }
        },
      });
    }
    ownerTurns.set(rowid, turn);
    turn.controller.signal.addEventListener("abort", () => turn.pendingSteering.clear(), { once: true });
    turn.controller.signal.addEventListener("abort", () => checkIns.close(), { once: true });
    const originalGoals = workerState.autonomy?.goals ?? [];
    const originalGoalIds = new Set(originalGoals.map(goal => goal.id));
    let continuation;
    const canStartGoal = () => !closing && !deadline.signal.aborted && !turn.controller.signal.aborted &&
      turn.inbox.length === 0 && turn.pendingSteering.size === 0;
    const canContinue = () => canStartGoal() && turn.taken.length === 0;
    const discardStagedGoals = () => {
      const proposedGoals = proposedWorkerState.autonomy?.goals;
      if (!proposedGoals) return;
      const kept = proposedGoals.filter(goal => originalGoalIds.has(goal.id));
      const retained = new Map(kept.map(goal => [goal.id, goal]));
      // An uncommitted admission may have displaced terminal work or started a saved goal.
      proposedWorkerState.autonomy.goals = originalGoals.map(goal => {
        const candidate = retained.get(goal.id);
        return goal.status === goalStatus.saved && candidate?.status === goalStatus.active ? goal : candidate ?? goal;
      });
    };
    const steer = () => {
      const items = turn.inbox.splice(0);
      turn.taken.push(...items);
      return items.map(item => item.text);
    };
    const forget = rewrite => {
      text = turn.text = rewrite(text);
      turn.talk = rewrite(turn.talk);
      for (const item of [...turn.inbox, ...turn.taken, ...turn.stops]) item.text = rewrite(item.text);
      rewriteOwnerWords(workerState, rewrite);
    };
    timing.modelStarted = performance.now();
    try {
      answer = await assistant.reply(proposedWorkerState, text, { onProgress, messageEffects, messageEffectTransport,
        deliveredMessages: checkIns.delivered,
        skillsLoaded: (names, revisions) => {
          let announced = skillNotices.get(originChat);
          if (!announced) {
            announced = new Map();
            skillNotices.set(originChat, announced);
          }
          return checkIns.skillsLoaded(names, revisions, announced);
        },
        onChecked: names => { turn.checkedSteps.push(...names); checkIns.onChecked(names); },
        activeRequests: () => [...ownerTurns.values()].filter(other => other !== turn && !other.controller.signal.aborted &&
          sharesActiveTurn(other, originChat))
          .slice(-4).map(other => ({ request: other.text.slice(0, 240), checked: checkedSources(other.checkedSteps) })),
        react: tap, acknowledge: checkIns.acknowledge, onUsage: tokens => transcript?.observe(tokens),
        sourceRow: rowid, permissionChat: originChat, harnessTurn: turn.harnessOrigin,
        readPermissionState: async () => (await store.load()).state,
        canContinue, canStartGoal, steer, forget, signal: turn.controller.signal });
      turn.controller.signal.throwIfAborted();
      turn.harnessAnswered = true;
      if (answer?.continuation) continuation = answer;
    } catch (error) {
      deadline.signal.throwIfAborted();
      discardStagedGoals();
      if (proposedWorkerState.autonomy) workerState.autonomy = proposedWorkerState.autonomy;
      proposedWorkerState = workerState;
      if (turn.stops.length) {
        const checked = progressLine(steps)?.slice(9, -1);
        log("Assistant turn stopped by Alex.");
        answer = await speak(workerState, { asked: text, facts: ["Alex told you to stop while you were still working on this.",
          checked ? `You had checked ${checked}.` : "You had not finished anything yet.", "You have stopped."],
        guide: "Confirm in a few words that you stopped. Say what you had got through only if it is useful to him." },
        checked ? `Stopped. I’d only got as far as checking ${checked}.` : "Stopped.");
        recordActivity(proposedWorkerState, now(), `Stopped by Alex${checked ? ` after checking ${checked}` : ""}, on: ${text.replace(/\s+/g, " ").slice(0, 70)}`);
      } else {
        const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
        const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599 ? error.status : null;
        recordFailure(timedOut ? "reply_timeout" : status ? "reply_provider" : "reply_failed", status);
        if (status === 400 || status === 413) transcript?.observe(Number.MAX_SAFE_INTEGER);
        const checked = progressLine(steps)?.slice(9, -1);
        log(timedOut ? "Assistant reply timed out." : status ? `Assistant model returned HTTP ${status}.`
          : `Assistant turn did not finish (${error?.reason ?? error?.name ?? "error"}).`);
        const fixed = failureText({ timedOut, status, reason: error?.reason, done: checked, providerId: error?.providerId, detail: error?.detail });
        answer = status ? fixed : await speak(workerState, { asked: text, facts: [
          `Your reply to this text failed: ${timedOut ? "it ran out of time" : error?.reason === "steps" ? "it ran out of steps" : error?.reason === "length" ? "the answer ran past what you can write in one go" : "something broke on your side"}.`,
          checked ? `Before that you had checked ${checked}.` : "You had not checked anything yet.",
          "You have stopped. Nothing more happens unless he asks."],
        guide: "Tell him plainly what went wrong and what you got through, then the next step in a few words." }, fixed);
        recordActivity(proposedWorkerState, now(), `Reply failed (${timedOut ? "timed out" : status ? "model error " + status : error?.reason ?? "internal error"})` +
          `${checked ? ` after checking ${checked}` : ""}, on: ${text.replace(/\s+/g, " ").slice(0, 70)}`);
      }
    } finally {
      timing.modelFinished = performance.now();
      checkIns.close();
      if (!continuation && running === turn) running = [...ownerTurns.values()].findLast(other => other !== turn && other.working);
      turn.working = Boolean(continuation);
      answered = true;
    }
    if (typeof answer === "string" && bubbles(answer).length > 3 && assistant.shape) {
      const shaped = await assistant.shape(workerState, text, answer);
      if (typeof shaped === "string" ? bubbles(shaped).length <= 3 : shaped?.markdown) answer = shaped;
    }
    if (reactionDispatched) await gesture.sent;
    if (continuation && !canContinue()) {
      discardStagedGoals();
      continuation = undefined;
      answer = turn.stops.length ? "Stopped." : "I couldn’t save this as a background goal.";
      if (turn.stops.length) recordActivity(proposedWorkerState, now(), "Stopped by Alex before saving a background goal.");
    }
    // Once we submit this revision, later messages are independent of this turn.
    if (running === turn) running = [...ownerTurns.values()].findLast(other => other !== turn && other.working);
    turn.working = false;
    const absorbed = [...turn.taken, ...turn.stops];
    const said = [text, ...absorbed.map(item => item.text)].join("\n");
    let archivedUser = said;
    let tapbackText = answer.tapback ? `[You answered with a ${answer.tapback} tapback and no text.]` : "";
    const pending = "[Messages receipt pending. Acceptance is unknown until recorded.]";
    const receivedAt = timing.receivedAt;
    const pair = historyPair(receivedAt, said.length <= 2000 ? said : said.slice(0, 1940) + "\n[The rest of this text is in the transcript.]",
      tapbackText || pending);
    if (tapbackFailures && proposedWorkerState.autonomy) {
      proposedWorkerState.autonomy.tapbackOffUntil = receivedAt + 86_400_000;
      tapbackFailures = 0;
    }
    // Commit schedule edits and claim the text together before touching Messages.
    const rows = [rowid, ...absorbed.map(item => item.rowid)];
    let permissionDispatch;
    let permissionPrompt;
    let permissionChat = turn.harnessOrigin?.chatId;
    async function claim(version) {
      let state = proposedWorkerState;
      let expected = revision;
      if (parallelRequests && (readSerialVersion === null || version !== readSerialVersion + 1)) {
        const latest = await store.load();
        expected = latest.revision;
        const privacyChanged = originalWorkerState.forgetSourceRevision !== latest.state.forgetSourceRevision;
        const merged = mergeOwnerTurn(originalWorkerState, proposedWorkerState, latest.state);
        const valid = stateSchema.safeParse(merged.state);
        state = privacyChanged || !valid.success ? latest.state : valid.data;
        if (privacyChanged || merged.conflict || !valid.success) {
          continuation = undefined;
          answer = privacyChanged ? "A Forget request changed the information I was using. I stopped this reply."
            : "Another request changed the same saved information while I was working. I kept the current version.";
          if (privacyChanged) archivedUser = "[Request preceded a Forget cleanup.]";
          tapbackText = "";
          Object.assign(pair, historyPair(receivedAt, privacyChanged ? archivedUser : pair.user, pending));
        }
      }
      if (answer?.standingGrantLimitChange && permissionRouter) {
        permissionChat = origin.chatId;
        answer = permissionRouter.setStandingGrantLimit(state, origin.chatId, answer.standingGrantLimitChange.limit);
      }
      if (answer?.permissionRevocation && permissionRouter) {
        const { id, label } = answer.permissionRevocation;
        permissionChat = origin.chatId;
        answer = permissionRouter.revokeGrant(state, origin.chatId, id, label);
      }
      if (answer?.permissionReview && permissionRouter) {
        const mode = pendingApprovalRevocations.size ? "ask" : ownerApprovalMode(state);
        const result = permissionRouter.route(state, answer.permissionReview, origin.chatId, originalWorkerState.forgetSourceRevision, mode);
        permissionDispatch = result.dispatch;
        if (result.promptCode) permissionPrompt = { promptCode: result.promptCode, promptRow: rowid };
        permissionChat = origin.chatId;
        answer = result.text ?? "The approved permission action is in progress.";
        if (permissionDispatch) pair.assistant = answer;
      }
      state.history.push(parallelRequests ? { ...pair, sourceRow: rowid } : pair);
      boundHistory(state, receivedAt);
      return { ...await commitOwnerState(state, expected, rows), version };
    }
    const committed = await (parallelRequests ? serial(claim) : claim());
    timing.committed = performance.now();
    deadline.signal.throwIfAborted();
    if (continuation) {
      if (!ownerRowSettled(committed.state, rowid)) throw new Error("Owner turn settlement was unconfirmed.");
      const { id, sourceRow } = continuation.continuation;
      const confirmed = sourceRow === rowid && committed.state.autonomy?.goals?.some(goal =>
        goal.id === id && goal.handoff?.sourceRow === rowid);
      answer = confirmed ? continuation.text : "I couldn’t confirm that the background goal was saved.";
      if (!confirmed) {
        recordFailure("handoff_unconfirmed");
        log("Background goal settlement was unconfirmed.");
      }
    }
    if (permissionDispatch) {
      await checkIns.settled();
      clearPresence(rowid, reactionDispatched ? gesture.sent : undefined);
      loop?.observe(committed.state);
      void dispatchPermission(permissionDispatch);
      return { result: { disposition: "completed" }, late: [] };
    }
    let observed = committed.state;
    await checkIns.settled();
    const retiringPresence = clearPresence(rowid, reactionDispatched ? gesture.sent : undefined) ?? presenceCleanup;
    let receipt = null;
    let receiptPersisted = null;
    let transcriptText = tapbackText;
    const earlier = archivedUser === said ? checkIns.delivered() : [];
    const earlierText = earlier.map(item => item.reaction
      ? `[At ${item.at}, Messages accepted the ${item.reaction} Tapback.]`
      : `[Sent at ${item.at}] ${item.text}`).join("\n");
    if (!tapbackText) {
      const current = () => committed.state.forgetSourceRevision === forgetSourceRevision;
      const pick = effectText(answer?.messageEffect);
      const canTryEffect = current() && pick && messageEffects && !reactionDispatched && !earlier.some(item => item.reaction) &&
        !absorbed.length && !permissionPrompt && !continuation;
      if (canTryEffect) await retiringPresence;
      const freshAllowsEffect = canTryEffect && rowid === highestOfferedOwnerRow &&
        await store.load().then(({ state }) => state.autonomy?.settings?.messageEffects === true, () => false);
      const delivery = await deliverAnswer(answer, undefined, pick ? originChat : permissionChat, permissionPrompt,
        freshAllowsEffect ? { effect: pick.effect, effectRow: rowid } : undefined, current);
      timing.sent = performance.now();
      deadline.signal.throwIfAborted();
      receipt = delivery.receipt;
      const annotation = deliveryAnnotation(receipt);
      const safeText = historyPair(receivedAt, "", delivery.acceptedText).assistant;
      const exchangeText = [earlierText, safeText].filter(Boolean).join("\n\n");
      transcriptText = withAnnotation(exchangeText, annotation);
      const textLimit = 1600 - (annotation ? annotation.length + 2 : 0);
      const abbreviated = "\n[Earlier reply abbreviated for context.]";
      const sentText = withAnnotation(exchangeText.length <= textLimit ? exchangeText : exchangeText.slice(0, textLimit - abbreviated.length) + abbreviated, annotation);
      async function saveReceipt(version) {
        const readback = parallelRequests && version !== committed.version + 1 ? await store.load() : committed;
        const finalState = structuredClone(readback.state);
        const row = parallelRequests ? finalState.history.find(item => item.sourceRow === rowid) : finalState.history.at(-1);
        if (!row || row.assistant !== pending || finalState.forgetSourceRevision !== committed.state.forgetSourceRevision) return null;
        row.assistant = sentText;
        boundHistory(finalState, receivedAt);
        return store.save(finalState, readback.revision);
      }
      try {
        const saved = await (parallelRequests ? serial(saveReceipt) : saveReceipt());
        observed = saved?.state ?? observed;
        receiptPersisted = Boolean(saved);
      } catch {
        receiptPersisted = false;
        recordFailure("receipt_save_unknown");
        const uncertain = "Messages receipt persistence was unconfirmed. The reply will not be resent automatically.";
        log(uncertain);
        transcriptText = withAnnotation(transcriptText, `[${uncertain}]`);
      }
    } else if (earlierText) transcriptText = earlierText;
    loop?.observe(observed);
    const appendTranscript = async () => committed.state.forgetSourceRevision === forgetSourceRevision
      ? await transcript?.append({ at: receivedAt, user: archivedUser, tools: steps, assistant: transcriptText }).catch(transcriptWriteFailed)
      : null;
    const persistedTurn = transcript ? await (parallelRequests ? serial(appendTranscript) : appendTranscript()) : null;
    const { seq, at, user } = persistedTurn ?? {};
    if (captureOwnerTurn && archivedUser === said && !closing && Number.isSafeInteger(seq) && seq > 0 && Number.isSafeInteger(at) && typeof user === "string") {
      void track(Promise.resolve().then(() => {
        if (!captureShutdown.signal.aborted) return captureOwnerTurn({ seq, at, user }, captureShutdown.signal);
      }).catch(() => log("Explicit durable memory capture did not finish.")));
    }
    if (checkpointPlan(observed, receivedAt)) void compactHistory();
    void compactTranscript();
    return {
      result: turn.stops.length ? { disposition: "aborted" } : { disposition: "completed", receipt, receiptPersisted },
      late: turn.inbox.map(item => item.completed),
    };
  }

  async function steerArrival(turn, item, stopHarness) {
    const { rowid, text } = item;
    const done = progressLine(turn.steps)?.slice(9, -1);
    const queued = turn.inbox.map(item => item.text);
    const wants = stopHarness ? "stop" : judge ? await judge("midturn", [`The request being worked on:\n${turn.text}`,
      `What the assistant has done on it so far:\n${done ? `Checked ${done}.` : "Nothing yet."}`,
      ...(queued.length ? [`Texts he already sent during this work:\n${queued.join("\n")}`] : []),
      `The new text:\n${text}`].join("\n\n"), { background: turn.talk }) : null;
    deadline.signal.throwIfAborted();
    if (ownerRowSettled(ownerSettlement, rowid)) {
      pendingOwnerRows.delete(rowid);
      return true;
    }
    if (!turn.working || (!parallelRequests && running !== turn) || wants === "separate") return false;
    if (parallelRequests && wants !== "stop" && wants !== "add") return false;

    const stopping = wants === "stop";
    const committed = [turn.rowid, ...turn.taken.concat(turn.stops).map(item => item.rowid)];
    const followUps = turn.inbox.map(item => item.rowid);
    if (stopping) committed.push(rowid);
    else followUps.push(rowid);

    // steer drains the current inbox together. Check both whether the model
    // takes those rows and whether they remain pending at the commit.
    const fits = rows => settleOwnerRows(ownerSettlement, pendingOwnerRows, rows, highestOfferedOwnerRow)
      .settledOwnerRows.length <= maxSettledOwnerRows;
    if (!fits(committed) || (followUps.length && !fits([...committed, ...followUps]))) return false;
    if (stopping) {
      turn.stops.push(item);
      turn.controller.abort();
    } else {
      turn.inbox.push(item);
    }
    return true;
  }

  async function admit(rowid, text, origin, allowSteering) {
    if (!Number.isSafeInteger(rowid) || rowid <= 0 || pendingOwnerRows.has(rowid)) return;
    if (settlementFailure) throw settlementFailure;
    // Ordered intake offers only verified rows. A saved sparse receipt proves
    // settlement of that row, while intake proves how far this session has read.
    const previousOwnerRow = highestOfferedOwnerRow;
    highestOfferedOwnerRow = Math.max(previousOwnerRow, rowid);
    pendingOwnerRows.add(rowid);
    if (!ownerSettlement) {
      settlementLoad ??= store.load().then(({ state }) => {
        if (!ownerSettlement) rememberOwnerSettlement(state);
      });
      await settlementLoad;
    }
    deadline.signal.throwIfAborted();
    if (ownerRowSettled(ownerSettlement, rowid)) {
      pendingOwnerRows.delete(rowid);
      return;
    }
    latestOwnerArrival = Math.max(latestOwnerArrival ?? 0, now());
    const credential = credentialIntake && credentialEntry(text);
    if (credential) return serial(async () => {
      const { state, revision } = await store.load();
      if (ownerRowSettled(state, rowid)) {
        pendingOwnerRows.delete(rowid);
        return;
      }
      const direct = origin.verifiedOwnerText === true && Number.isSafeInteger(origin.chatId) && origin.chatId > 0;
      const reply = await credentialIntake(direct ? credential : { rejected: true });
      await commitOwnerState(state, revision, [rowid]);
      if (direct) await deliver(reply, undefined, { chatId: origin.chatId });
    });
    const timing = { admitted: performance.now(), receivedAt: now() };
    const item = { rowid, text };
    const approval = ownerApprovalCommand(text);
    const intent = approvalFocus && approvalFocus.chatId === origin.chatId && approvalFocus.ownerRow === previousOwnerRow &&
      rowid > previousOwnerRow ? naturalPermissionIntent(text) : null;
    const ownerText = origin.ownerText === undefined ? text : origin.ownerText;
    const forgetting = forgetPlan && typeof ownerText === "string" && (forgetCommand(ownerText) ??
      forgetPreviewReply(ownerText, forgetPreviewFocus, origin.chatId, previousOwnerRow, rowid));
    const permission = !forgetting && permissionRouter && (permissionCommand(text) ?? (intent && { ...intent, code: approvalFocus.code }));
    if ((forgetting?.action === "withdraw" || forgetting?.action === "preview") && Number.isSafeInteger(origin.chatId)) {
      pendingForgetChanges.set(rowid, origin.chatId);
    }
    const trimmed = text.trim();
    if ((approval?.mode === "ask" || permission?.action === "revoke") && (!ownerSettlement || !ownerRowSettled(ownerSettlement, rowid))) {
      pendingApprovalRevocations.add(rowid);
    }
    const exclusive = approval || permission || forgetting || publishSite && publishRequest.test(trimmed) ||
      countGmail && gmailStatusRequest.test(trimmed) ||
      connectGmail && (gmailConnectRequest.test(trimmed) || gmailLinkRequest.test(trimmed)) ||
      !autonomy && (preferenceCommand.test(trimmed) || standingNoticeFeedback.test(trimmed) || preferenceStatus.test(trimmed));
    const heldTurn = !exclusive && stopRequest.test(trimmed) ? [...ownerTurns.values()].findLast(turn =>
      turn.working && turn.harnessWaits > 0 && turn.harnessOrigin.chatId === origin.chatId) : undefined;
    const activeTurn = heldTurn ?? (allowSteering && !exclusive && running &&
      sharesActiveTurn(running, origin.chatId) ? running : undefined);
    let decision;
    if (activeTurn) {
      if (!activeTurn.controller.signal.aborted) activeTurn.pendingSteering.add(item);
      decision = steerArrival(activeTurn, item, activeTurn === heldTurn).finally(() => activeTurn.pendingSteering.delete(item));
    }
    const current = () => !closing && !deadline.signal.aborted && rowid === highestOfferedOwnerRow && pendingOwnerRows.has(rowid);
    // Opening Messages for typing, read receipts or a Tapback would steal focus from the desktop target.
    const visualPresence = !approval && !permission && !forgetting && !preservesDesktop(text);
    const writeOpening = !approval && !permission && !forgetting && writeCheckIn
      ? input => writeCheckIn({ ...input, messageEffects: visualPresence && effectsPreference &&
        Number.isSafeInteger(origin.chatId) && origin.chatId > 0 && typeof sendEffect === "function" })
      : undefined;
    const checkIns = startTurnCheckIns({ asked: text, write: writeOpening,
      react: visualPresence && react && !exclusive && tapbackPreference && tapbacksOffUntil <= now() &&
          !/\b(?:turn|stop|disable|enable|resume|no more)\b[^\r\n]{0,70}\b(?:tapbacks?|reactions?|thumbs.up|emoji)\b/iu.test(text) && Number.isSafeInteger(origin.chatId) ? async reaction => {
        if (!current() || !tapbackPreference || tapbacksOffUntil > now() || tapbackFailures) return false;
        try {
          return await react(origin.chatId, reaction, rowid);
        } catch {
          return false;
        }
      } : undefined,
      send: async (body, phase) => {
        const outcome = await deliver(body);
        log(`Owner ${phase} cue ${outcome}: ${Math.round(performance.now() - timing.admitted)}ms after admission.`);
        return outcome;
      },
      track, progressAfterMs, current, now });
    const notice = () => {
      if (!current()) return;
      if (visualPresence) noticePresence(rowid);
      checkIns.begin();
    };
    if (!decision) notice();
    else void decision.then(steered => {
      if (!steered) notice();
    }, () => checkIns.close());

    // Reserve the fallback's position in arrival order while decisions may finish
    // in a different order. Classification and cancellation run outside this queue.
    const run = async () => {
      let completion;
      try {
        const steered = await decision;
        if (steered && parallelRequests) await activeTurn.done.promise;
        if (!pendingOwnerRows.has(rowid)) return;
        if (steered && parallelRequests) notice();
        timing.started = performance.now();
        completion = await receive(rowid, text, origin, timing, checkIns, visualPresence, permission, forgetting);
        return completion;
      } finally {
        checkIns.close();
        clearPresence(rowid);
        const ownTurn = ownerTurns.get(rowid);
        ownerTurns.delete(rowid);
        if (running === ownTurn) running = [...ownerTurns.values()].findLast(other => other.working);
        if (ownTurn?.harnessReply) {
          const receipt = completion?.result?.receipt;
          const fromRun = ownTurn.harnessAnswered === true;
          ownTurn.harnessReply.resolve(receipt ? { ...receipt, fromRun } : null);
          if (fromRun && ownTurn.harnessUsed && receipt?.outcome !== "accepted" && receipt?.totalParts) {
            log("The final code reply has an incomplete Messages receipt. Its operation receipts remain available; the reply will not be resent automatically.");
          }
        }
        ownTurn?.done.resolve();
    const finished = performance.now();
        if (finished - timing.admitted >= 2_000) {
          const pieces = [["queue", "admitted", "started"], ["state", "started", "stateLoaded"],
            ["preparation", "stateLoaded", "modelStarted"], ["model and tools", "modelStarted", "modelFinished"],
            ["commit", "modelFinished", "committed"], ["send", "committed", "sent"]];
          const durations = pieces.filter(([, from, to]) => timing[from] !== undefined && timing[to] !== undefined)
            .map(([label, from, to]) => `${label} ${Math.round(timing[to] - timing[from])}ms`);
          log(`Owner turn timing: ${Math.round(finished - timing.admitted)}ms total, ${durations.join(", ")}.`);
        }
      }
    };
    const job = parallelRequests && !exclusive ? track(run()) : serial(run);
    item.completed = job.then(async completion => {
      if (!completion) return;
      await Promise.all(completion.late);
      return completion.result;
    });

    // A steered arrival acknowledges admission immediately. If it was never used,
    // the original turn reports any failure from the queued fallback.
    void item.completed.catch(() => {});
    if (await decision) return;
    return item.completed;
  }

  function accept(rowid, text, origin, allowSteering) {
    if (closing) return Promise.reject(new Error("Messages worker admission is closed."));
    return track(admit(rowid, text, origin, allowSteering));
  }

  const activeSchedules = state => state.tasks
    .filter(task => task.enabled && !workUnderCleanup(state, "schedule", task.id) && !(task.origin === "self" && state.autonomy?.paused))
    .sort((a, b) => a.nextAt - b.nextAt);

  function scheduledTick() {
    if (!scheduledRun) scheduledRun = track(runDueSchedule().finally(() => { scheduledRun = undefined; }));
    return scheduledRun;
  }

  async function runDueSchedule() {
    const notices = notifyFinishedAgents();
    const selected = await serial(async () => {
      const { state } = await store.load();
      deadline.signal.throwIfAborted();
      loop?.observe(state);
      if (pendingOwnerRows.size) return { next: now() + 1_000 };
      if (checkpointPlan(state, now())) void compactHistory();
      void compactTranscript();
      const task = activeSchedules(state)[0];
      if (!task || task.nextAt > now()) return { next: task?.nextAt ?? null };
      return { original: state, task };
    });
    if (!selected.task) {
      await notices;
      return selected.next;
    }
    const { original, task } = selected;
    const expectedAt = task.nextAt;
    const firedAt = now();
    const isCurrent = state => original.forgetSourceRevision === state.forgetSourceRevision &&
      isDeepStrictEqual(task, activeSchedules(state).find(item => item.id === task.id));
    const checkCurrent = async () => {
      deadline.signal.throwIfAborted();
      const { state } = await store.load();
      return !closing && !pendingForgetChanges.size && isCurrent(state);
    };
    const runState = structuredClone(original);
    let result;
    try {
      result = await assistant.run(runState, { ...task, checkCurrent, signal: deadline.signal });
    } catch {
      result = { disposition: "unavailable" };
    }
    const next = await serial(async () => {
      const { state: current, revision } = await store.load();
      deadline.signal.throwIfAborted();
      if (!isCurrent(current)) {
        return activeSchedules(current)[0]?.nextAt ?? null;
      }
      const { state } = mergeOwnerTurn(original, runState, current);
      const scheduledTask = state.tasks.find(item => item.id === task.id);
      if (!scheduledTask) return activeSchedules(current)[0]?.nextAt ?? null;
      const clock = value => new Intl.DateTimeFormat("en-US", { timeZone: state.zone, hour: "numeric", minute: "2-digit" }).format(new Date(value));
      const missedAt = scheduledTask.retryingSince ?? expectedAt;
      const tries = (scheduledTask.attempts ?? 0) + 1;
      if (result.disposition === "unavailable" && scheduledTask.category !== "reminder") {
        recordFailure("scheduled_task_unavailable");
        const retryAt = now() + (tries <= scheduleRetry.quickTries ? scheduleRetry.quickMs : scheduleRetry.hourlyMs);
        const lastChance = Math.min(missedAt + scheduleRetry.windowMs, nextOccurrence(scheduledTask, now(), state.zone) ?? Infinity);
        if (retryAt < lastChance) {
          Object.assign(scheduledTask, { attempts: tries, retryingSince: missedAt, nextAt: retryAt, lastRunAt: firedAt, lastResult: "unavailable" });
          await store.save(state, revision);
          log(`Scheduled task ${scheduledTask.id} did not run; try ${tries + 1} at ${new Date(retryAt).toISOString()}, trying until ${new Date(lastChance).toISOString()}.`);
          if (tries === scheduleRetry.quickTries + 1 && scheduledTask.category === "briefing") {
            const waiting = await speak(state, { facts: [`The briefing he scheduled, “${scheduledTask.title}”, has not been able to run since ${clock(missedAt)}.`,
              `You will keep trying it once an hour until ${clock(lastChance)}, and send it as soon as it works.`],
            guide: "Tell him it is late and that you are still trying, in one short text. Do not apologize at length." },
            `Your briefing “${scheduledTask.title}” hasn’t been able to run yet. I’ll keep trying every hour until ${clock(lastChance)} and send it as soon as it works.`);
            const { receipt } = await deliverAnswer(waiting);
            if (receipt.outcome === "accepted" && typeof waiting === "string") await onItsOwn(waiting);
          }
          return scheduledTask.nextAt;
        }
      }
      const gaveUp = result.disposition === "unavailable" && scheduledTask.category === "briefing";
      delete scheduledTask.attempts;
      delete scheduledTask.retryingSince;
      const notice = scheduledTask.category === "watch" && result.eventKey
        ? createHash("sha256").update(result.eventKey.trim().toLowerCase()).digest("hex") : undefined;
      const due = result.disposition === "notice" && (!notice || !scheduledTask.recentNotices?.includes(notice)) ? result.message : null;
      const body = gaveUp ? await speak(state, { facts: [`The briefing he scheduled, “${scheduledTask.title}”, could not run. You tried ${tries} times, starting at ${clock(missedAt)}.`],
        guide: "Tell him it did not run, and that he can ask for it whenever he wants it." }, `Your briefing “${scheduledTask.title}” couldn’t run. I tried ${tries} times since ${clock(missedAt)}. Ask me for it whenever you want it.`)
        : due && scheduledTask.category === "reminder" ? await speak(state, { facts: [`A reminder he set is due now: ${due}`],
          guide: `Text him the reminder the way you would say it, using what you know about it if that helps. ${exact}` }, due)
          : due && scheduledTask.category === "briefing" && loop && /rundown/i.test(scheduledTask.title) ? loop.rundown(state, due) : due;
      scheduledTask.nextAt = nextOccurrence(scheduledTask, now(), state.zone) ?? 0;
      if (!scheduledTask.nextAt) scheduledTask.enabled = false;
      scheduledTask.lastRunAt = firedAt;
      scheduledTask.lastResult = body && !gaveUp ? "attempted" : result.disposition === "unavailable" ? "unavailable" : result.disposition === "deferred" ? "deferred" : "quiet";
      if (notice && body) scheduledTask.recentNotices = [...(scheduledTask.recentNotices ?? []).slice(-15), notice];
      if (body) recordActivity(state, firedAt, `Scheduled update — ${scheduledTask.title}`);
      const gated = Boolean(body && loop && scheduledTask.origin === "self");
      if (gated) loop.propose(state, { kind: "watch", message: body, scheduleRun: { id: scheduledTask.id, at: firedAt }, key: notice ?? eventKey(`${scheduledTask.id}:${firedAt}`) });
      deadline.signal.throwIfAborted();
      const committed = await store.save(state, revision);
      deadline.signal.throwIfAborted();
      loop?.observe(state);
      let savedResult = committed.state.tasks.find(task => task.id === scheduledTask.id)?.lastResult;
      if (gated) await loop.flush(state, committed.revision);
      else if (body) {
        const { receipt } = await deliverAnswer(body);
        deadline.signal.throwIfAborted();
        if (!gaveUp) scheduledTask.lastResult = receipt.outcome === "accepted" ? "accepted" : "unknown";
        if (receipt.outcome === "accepted" && typeof body === "string") await onItsOwn(body);
        const settled = await store.save(state, committed.revision).catch(() => null);
        savedResult = settled?.state.tasks.find(task => task.id === scheduledTask.id)?.lastResult;
        if (savedResult !== scheduledTask.lastResult) savedResult = undefined;
      }
      if (savedResult) log(`Scheduled task ${scheduledTask.id} at ${new Date(expectedAt).toISOString()}: ${savedResult}.`);
      else {
        recordFailure("receipt_save_unknown");
        log("Scheduled text receipt save unconfirmed.");
      }
      const next = Math.min(...state.tasks.filter(item => item.enabled).map(item => item.nextAt));
      return Number.isFinite(next) ? next : null;
    });
    await notices;
    return next;
  }

  const worker = {
    compactHistory, compactTranscript, serializeOwnerState, shutdown,
    autonomyTick: () => !closing && loop ? track(loop.tick()) : null,
    baseline: rowid => closing ? Promise.reject(new Error("Messages worker admission is closed.")) : serial(async () => {
      const { state, revision } = await store.load();
      if (state.cursor === null) {
        state.cursor = Math.max(0, rowid - 1);
        if (state.settledOwnerRows) state.settledOwnerRows = state.settledOwnerRows.filter(row => row > state.cursor);
        await commitOwnerState(state, revision);
      }
    }),
    receive: (rowid, text, origin = {}) => accept(rowid, text, origin, false),
    arrive: (rowid, text, origin = {}) => accept(rowid, text, origin, true),
    tick: () => closing ? null : !agents ? scheduledTick() : agents.check().catch(() => log("The agent runs could not be checked.")).then(() => (closing ? null : scheduledTick())),
  };
  return worker;
}
