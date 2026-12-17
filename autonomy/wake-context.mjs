import { openReplies } from "./on-time.mjs";
import { workVisibleDuringCleanup } from "../privacy/reviewed-work-cleanup.mjs";

const hour = 60 * 60_000;

export function wakeContext(state, nextAt) {
  const a = workVisibleDuringCleanup(state).autonomy ?? {};
  const since = a.discretionaryReviews?.findLast(review => review.slot < nextAt && review.finishedAt && ["quiet", "queued"].includes(review.outcome))?.slot
    ?? nextAt - 24 * hour;
  const meetings = (a.calendar?.events ?? []).filter(event => event.start >= nextAt && event.start < nextAt + 48 * hour)
    .sort((left, right) => left.start - right.start).slice(0, 6);
  const commitments = openReplies(a.replies).filter(item => item.nextAt <= nextAt || item.due <= nextAt + 48 * hour)
    .slice(0, 6);
  return {
    since: new Date(since).toISOString(),
    calendarReadAt: a.calendar?.syncedAt === undefined ? null : new Date(a.calendar.syncedAt).toISOString(),
    meetings: meetings.map(({ title, start, who }) => ({ title, start: new Date(start).toISOString(), who })),
    commitments: commitments.map(({ id, who, about, kind, thread, due }) => ({
      id, who, about, kind, thread: thread?.startsWith("gmail:") ? thread : undefined, due: due === undefined ? undefined : new Date(due).toISOString(),
    })),
  };
}

export function currentWakeCommitment(state, followUp) {
  return openReplies(workVisibleDuringCleanup(state).autonomy?.replies)
    .find(entry => entry.id === followUp.id && entry.updatedAt === followUp.updatedAt);
}

export function bindWakeFollowUp(state, id, source) {
  const item = openReplies(workVisibleDuringCleanup(state).autonomy?.replies).find(entry => entry.id === id);
  const { connectionId, threadId } = source?.args ?? {};
  if (!item || source?.name !== "gmail_get_thread" || !connectionId || !threadId ||
      item.thread !== `gmail:${connectionId}:${threadId}`) return;
  return { id: item.id, updatedAt: item.updatedAt, fingerprint: source.fingerprint };
}

const normalize = value => value.replace(/\s+/gu, " ").trim();

export function wakeReply(recommendation, details) {
  const lead = recommendation.trim();
  const reason = details.trim();
  const key = value => normalize(value).replace(/[.!?]+$/u, "").toLowerCase();
  if (key(lead) === key(reason)) return lead;
  if (reason.startsWith(lead) && /^[\s.!?]/u.test(reason.slice(lead.length))) {
    return reason;
  }
  return lead + "\n\n" + reason;
}

export function recentWakeEvidence(state, at) {
  return (state.autonomy?.discretionaryReviews ?? [])
    .filter(item => item.verifiedEvidence && item.slot < at && item.finishedAt >= at - 24 * hour &&
      item.verifiedEvidence.privacyRevision === state.forgetSourceRevision)
    .slice(-3).map(({ slot, finishedAt, verifiedEvidence: { url, excerpts } }) => ({
      id: "previous-wake:" + slot, checkedAt: new Date(finishedAt).toISOString(), url, excerpts,
    }));
}

export function recordPublicWakeRead(reads, artifacts, jobs, tool, id, args, result) {
  if (reads.size >= 12 || result.partial) return;
  const payload = result.result ?? result;
  if (tool === "extract_url" || tool === "extract_url_status") {
    const url = publicWakeUrl(payload.url) ?? (tool === "extract_url" ? publicWakeUrl(args.url) : jobs.get(args.jobId));
    if (!url) return;
    const jobId = result.jobId ?? payload.jobId;
    if (tool === "extract_url" && typeof jobId === "string" && jobs.size < 12) jobs.set(jobId, url);
    if (typeof payload.bodyMarkdown === "string" && payload.bodyMarkdown.trim()) {
      reads.set(id, { url, excerpts: [payload.bodyMarkdown] });
    }
    const delivered = Array.isArray(result.delivery?.artifacts) ? result.delivery.artifacts : [];
    const payloadArtifacts = Array.isArray(payload.artifacts) ? payload.artifacts : [];
    for (const artifact of [payload.artifact, ...delivered, ...payloadArtifacts]) {
      if (artifact?.artifactId && artifacts.size < 12) artifacts.set(artifact.artifactId, url);
    }
  } else if (["artifact_read", "report_artifact_read"].includes(tool) && result.artifactId === args.artifactId &&
      artifacts.has(args.artifactId) && typeof result.text === "string" && result.text.trim()) {
    reads.set(id, { url: artifacts.get(args.artifactId), excerpts: [result.text] });
  }
}

function publicWakeUrl(value) {
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.search &&
        url.hostname.includes(".") && !/^[\d.]+$/u.test(url.hostname) && !/\.(local|internal|test|example)$/iu.test(url.hostname) && !url.hash && url.href.length <= 350) return url.href;
  } catch { /* A report without a reusable public URL stays within this wake. */ }
}

export function bindWakeEvidence(read, facts, message = "") {
  if (!read) return;
  const source = read.excerpts.map(normalize);
  if (facts?.length) {
    const excerpts = [...new Set(facts.map(normalize))];
    if (excerpts.every(fact => source.some(excerpt => excerpt.includes(fact)))) return { url: read.url, excerpts };
    return;
  }

  // Keep exact dated context even if the model omits the optional quote field.
  const dates = [...new Set(message.match(/\b\d{4}-\d{2}-\d{2}\b/gu) ?? [])].slice(0, 3);
  const excerpts = dates.flatMap(date => {
    const passage = source.find(value => value.includes(date));
    if (!passage) return [];
    const at = passage.indexOf(date);
    return [passage.slice(Math.max(0, at - 160), at + 55).trim()];
  });
  if (excerpts.length) return { url: read.url, excerpts: [...new Set(excerpts)] };
}
