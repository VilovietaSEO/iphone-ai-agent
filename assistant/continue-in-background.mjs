import { goalHandoffReadTools, goalHandoffSchema, goalHandoffTodoLimit } from "../autonomy/goals/goal.mjs";
import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";

const softDeadlineMs = 5 * 60_000;
const background = /\b(?:in (?:the )?background|as a background (?:job|goal)|take your time|no rush)\b/iu;
const opening = /^(?:(?:(?:can|could|would|will) you|please|in (?:the )?background|take your time|no rush)[,:]?\s+)*(?:research|look up|compare|review|analy[sz]e|summari[sz]e|compile|collect|find)\b/iu;
const informalResearch = /^(?:(?:(?:can|could|would|will) you|please)[,:]?\s+)*(?:take a (?:proper |closer |good |detailed )?look at|look into|dig into)\b/iu;
const deferredReply = /\b(?:get back to me|report back|follow up with me|when (?:it(?:'|’)s|you(?:'|’)re) (?:ready|done))\b/iu;
const intentTimeoutMs = 1500;
const batch = /\b(?:1[0-9]|[2-9]\d|\d{3,5})\s+(?!(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|dollars?|percent)\b)\p{L}/iu;
const change = /\b(?:send|e-?mail|publish|deploy|delete|edit|update|post|buy|book|remove|cancel|commit|push|submit|install|execute|schedule|invite|transfer|pay|mark|create|build|fix|replace|run|save|upload|write back|draft (?:an? |the )?(?:message|reply))\b/iu;
const localTodos = /\b(?:my|our|saved|open|existing|current|local) (?:[\p{L}-]+ ){0,2}(?:to-?dos?|tasks?|task list)\b/iu;
const privateSources = /\b(?:(?:my|our|private) (?:inbox|mail|messages?|notes?|contacts?|calendar|files?|crm|slack)|(?:from|in|through) (?:my |our |the )?(?:gmail|slack|crm|calendar|inbox))\b/iu;
const todoCheckpoint = goalHandoffSchema.shape.checkpoint.unwrap();
const todoItem = todoCheckpoint.shape.todos.element;
const readNames = new Set(goalHandoffReadTools);
const startsProviderRead = new Set(["search_serp", "extract_url"]);
const pendingProviderStates = new Set(["pending", "queued", "running", "processing", "in_progress"]);
const unsuccessfulProviderStates = new Set(["failed", "error", "cancelled", "expired", "unavailable"]);

const nonBlank = value => typeof value === "string" && value.trim().length > 0;
const extractionArtifactMime = /^(?:text\/[\w.+-]+|application\/(?:[\w.-]+\+)?json)(?:\s*;|$)/i;

function hasExtractionContent(result) {
  if (!result || typeof result !== "object" || Array.isArray(result) || result.error || result.ok === false ||
      result.success === false || result.isError === true || result.delivery?.sourceIsError) return false;
  const status = typeof result.status === "string" ? result.status.toLowerCase() : undefined;
  if (unsuccessfulProviderStates.has(status) || pendingProviderStates.has(status)) return false;
  if (nonBlank(result.text) || nonBlank(result.markdown)) return true;
  const artifact = result.artifact;
  if (nonBlank(artifact?.artifactId) && typeof artifact.mimeType === "string" &&
      extractionArtifactMime.test(artifact.mimeType) && Number.isSafeInteger(artifact.sizeBytes) && artifact.sizeBytes > 0 &&
      Number.isSafeInteger(artifact.bytes) && artifact.bytes > 0) return true;
  const pageUrl = nonBlank(result.url) ? URL.parse(result.url) : null;
  return pageUrl && (pageUrl.protocol === "https:" || pageUrl.protocol === "http:") && Array.isArray(result.headings) &&
    (nonBlank(result.title) || result.headings.some(heading => Number.isInteger(heading?.level) && nonBlank(heading.text)));
}

function hasProviderReadResult(name, result, status) {
  if (name === "search_serp" || name === "search_serp_status") {
    return Array.isArray(result.organicResults) || Array.isArray(result.results);
  }
  if (name === "extract_url_status") return status === "done" && hasExtractionContent(result.result);
  return nonBlank(result.text) || nonBlank(result.markdown);
}

export function isContinuationRead(tool) {
  return Boolean(tool && readNames.has(tool.name) && !tool.write && !tool.outward && !tool.server &&
    (tool.kind === undefined || tool.kind === "read"));
}

export function continuationReadScope(ownerText, tool) {
  return isContinuationRead(tool) && (localTodos.test(ownerText) ? tool.name === "todo_list" : tool.name !== "todo_list");
}

export function createBackgroundContinuation({ ownerText, sourceRow, start, now = () => performance.now(), scrub = value => value }) {
  const startedAt = now();
  const prompt = ownerText.replace(/\s+/g, " ").trim();
  const standardOpening = opening.test(prompt);
  const explicit = standardOpening && background.test(prompt);
  const batched = standardOpening && batch.test(prompt);
  const ambiguous = !explicit && !batched && (standardOpening || informalResearch.test(prompt)) &&
    (deferredReply.test(prompt) || background.test(prompt));
  const safeRequest = (explicit || batched || ambiguous) && Number.isSafeInteger(sourceRow) && sourceRow > 0 && typeof start === "function" &&
    prompt.length >= 10 && prompt.length <= 600 && !change.test(prompt) && !privateSources.test(prompt) &&
    durableTextIsSafe(ownerText) && scrub(ownerText) === ownerText;
  let classifiedBackground = false;
  const eligible = () => safeRequest && (explicit || batched || classifiedBackground);
  let unsafeDispatch = false;
  let attempted = false;
  let pendingStarts = 0;
  let checkpoint;
  const completedReads = new Set();
  const pendingJobs = new Set();
  const isEligible = () => eligible() && !unsafeDispatch && !attempted && pendingStarts === 0 && pendingJobs.size === 0;
  const hasProgress = () => completedReads.size > 0;

  async function classifyIntent(judge) {
    let timer;
    try {
      const timeout = new Promise(resolve => { timer = setTimeout(resolve, intentTimeoutMs); });
      const verdict = await Promise.race([judge("background_intent", prompt, { timeoutMs: intentTimeoutMs }), timeout]);
      classifiedBackground = verdict === "background";
    } catch {
      // The foreground reply remains available when the decision model fails.
    } finally {
      clearTimeout(timer);
    }
  }

  function observeDispatch(tool) {
    if (!eligible()) return;
    if (!continuationReadScope(prompt, tool)) unsafeDispatch = true;
    else if (startsProviderRead.has(tool.name)) pendingStarts++;
  }

  function observeResult(tool, result) {
    if (!eligible() || unsafeDispatch || !continuationReadScope(prompt, tool) || !result || result.error ||
      result.ok === false || result.success === false || result.isError === true || result.delivery?.sourceIsError) return;
    if (startsProviderRead.has(tool.name)) pendingStarts--;
    const status = typeof result.status === "string" ? result.status.toLowerCase() : undefined;
    const jobId = typeof result.jobId === "string" && result.jobId ? result.jobId : undefined;
    const job = jobId ? tool.name.replace(/_status$/, "") + ":" + jobId : undefined;
    // An extraction start always returns a receipt. The status read owns the actual result.
    if (pendingProviderStates.has(status) || (tool.name === "extract_url" && job && status === "done")) {
      if (job) pendingJobs.add(job);
      else unsafeDispatch = true;
      return;
    }
    if (job && (status === "done" || unsuccessfulProviderStates.has(status))) pendingJobs.delete(job);
    if (unsuccessfulProviderStates.has(status)) return;
    if (tool.name === "todo_list") {
      if (!Array.isArray(result.items)) return;
      const todos = [];
      for (const item of result.items) {
        if (todos.length >= goalHandoffTodoLimit) break;
        const parsed = todoItem.safeParse({ id: item?.id, title: item?.title });
        if (!parsed.success || !durableTextIsSafe(parsed.data.title) || scrub(parsed.data.title) !== parsed.data.title ||
            todos.some(todo => todo.id === parsed.data.id)) continue;
        todos.push(parsed.data);
      }
      if (!todos.length && result.items.length) return;
      checkpoint = { todos, partial: todos.length !== result.items.length };
    } else if (!hasProviderReadResult(tool.name, result, status)) return;
    if (completedReads.size < 5) completedReads.add(tool.name);
  }

  return {
    isEligible, hasProgress, needsIntentClassification: safeRequest && ambiguous, classifyIntent, observeDispatch, observeResult,
    due: () => isEligible() && (explicit || classifiedBackground || (hasProgress() && now() - startedAt >= softDeadlineMs)),
    async start() {
      if (!isEligible()) return undefined;
      attempted = true;
      const hasCheckpoint = checkpoint !== undefined;
      const accepted = await start({
        sourceRow,
        title: prompt.slice(0, 80).trimEnd(),
        objective: prompt,
        notes: hasCheckpoint ? "A local to-do snapshot is saved with this goal. Use it to continue the original request."
          : hasProgress() ? "Some reads completed in the foreground. Their results were not saved. Read them again if needed, then finish the original request."
            : "This request moved to the background before any reads. Start with the original request.",
        completedReads: [...completedReads],
        ...(hasCheckpoint ? { checkpoint } : {}),
      });
      if (accepted?.started !== true || typeof accepted.id !== "string" || typeof accepted.final !== "string" ||
          !accepted.final.trim()) return undefined;
      if (accepted.reused) return accepted.final;
      return { continuation: { id: accepted.id, sourceRow }, text: accepted.final };
    },
  };
}
