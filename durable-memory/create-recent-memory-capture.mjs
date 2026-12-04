import { ownerEvidenceText } from "./owner-evidence-text.mjs";

const cursorKey = "recent_distilled_through";
const receiptKey = "recent_explicit_receipts";
const batchSize = 4;
const directTimeoutMs = 8_000;
const recentTimeoutMs = 30_000;
const noChanges = { added: 0, superseded: 0 };
const ownerCues = [
  /(?:^|[.!?\n]\s*)(?:please\s+)?(?:remember\b|save (?:this|that|my preference)\b|make a note\b)/iu,
  /(?:^|[.!?\n]\s*)(?:correction\b|actually[, :]|i (?:meant|changed my mind)\b)/iu,
  /\b(?:i|we)(?:['’]ve)?\s+(?:decided|chose|picked|promise|commit)\b|\b(?:the decision|my final choice) is\b/iu,
  /\b(?:i|we)(?:\s+will|['’]ll)\s+\S|\b(?:i['’]m|we['’]re) going with\b/iu,
];

const validSequence = value => Number.isSafeInteger(value) && value >= 0;
const validTurn = turn => turn && validSequence(turn.seq) && turn.seq > 0 &&
  Number.isSafeInteger(turn.at) && turn.at >= 0 && turn.at <= 8_640_000_000_000_000 &&
  typeof turn.user === "string";

export function createRecentMemoryCapture({ store, distill, signal, log = () => {}, timeoutSignal = AbortSignal.timeout }) {
  const pending = new Set();
  let directTail = Promise.resolve();
  let recentJob;

  function readCursor() {
    const value = Number(store.readMeta(cursorKey) ?? 0);
    if (!validSequence(value)) throw new Error("Invalid recent durable memory cursor.");
    return value;
  }

  function readReceipts() {
    const values = JSON.parse(store.readMeta(receiptKey) ?? "[]");
    if (!Array.isArray(values) || values.some(value => !validSequence(value) || value === 0)) {
      throw new Error("Invalid explicit durable memory receipts.");
    }
    return new Set(values);
  }

  function attempt(timeoutMs, name, failure, run, callerSignal) {
    const deadline = timeoutSignal(timeoutMs);
    const scopes = [signal, callerSignal].filter(Boolean);
    const scoped = scopes.length ? AbortSignal.any([...scopes, deadline]) : deadline;
    let abort;
    const cancelled = new Promise(resolve => {
      abort = () => {
        if (deadline.aborted && !signal?.aborted && !callerSignal?.aborted) log(`${name} reached its deadline.`);
        resolve(failure());
      };
      if (scoped.aborted) abort();
      else scoped.addEventListener("abort", abort, { once: true });
    });
    const work = Promise.resolve().then(() => {
      scoped.throwIfAborted();
      return run(scoped);
    }).catch(() => {
      if (!scoped.aborted) log(`${name} did not finish.`);
      return failure();
    });
    const result = Promise.race([work, cancelled]).finally(() => {
      scoped.removeEventListener("abort", abort);
      pending.delete(result);
    });
    pending.add(result);
    return result;
  }

  function captureOwnerTurn(turn, callerSignal) {
    const status = (value, counts = noChanges) => ({
      status: value, added: counts.added, superseded: counts.superseded, dropped: counts.dropped ?? 0,
    });
    if (signal?.aborted || callerSignal?.aborted) return Promise.resolve(status("failed"));
    const words = validTurn(turn) ? ownerEvidenceText(turn.user) : "";
    if (!ownerCues.some(cue => cue.test(words))) {
      return Promise.resolve(status("deferred"));
    }

    const prior = directTail;
    const result = attempt(directTimeoutMs, "Explicit durable memory capture", () => status("failed"), async deadline => {
      await prior;
      deadline.throwIfAborted();
      if (readCursor() >= turn.seq || readReceipts().has(turn.seq)) return status("saved");
      const distilled = await distill([turn], deadline, { receipt: { key: receiptKey, seq: turn.seq }, rejectSaturated: true });
      deadline.throwIfAborted();
      if (distilled.saturated) log("Explicit durable memory capture reached its fact limit.");
      if (distilled.failed || !readReceipts().has(turn.seq)) return status("failed");
      return status("saved", distilled);
    }, callerSignal);
    directTail = Promise.all([prior, result]).then(() => {});
    return result;
  }

  function captureRecentMemory(readRecent) {
    if (recentJob) return recentJob;

    let cursor = 0;
    let added = 0;
    let superseded = 0;
    const status = value => ({ status: value, through: cursor, added, superseded });
    recentJob = attempt(recentTimeoutMs, "Recent durable memory synthesis", () => status("failed"), async deadline => {
      cursor = readCursor();
      if (typeof readRecent !== "function") return status("idle");
      const read = await readRecent(cursor, batchSize + 1);
      deadline.throwIfAborted();
      if (!Array.isArray(read) || read.length > batchSize + 1 ||
          read.some((turn, index) => !validTurn(turn) || turn.seq <= (read[index - 1]?.seq ?? cursor))) {
        throw new Error("Recent durable memory turns are out of order.");
      }
      if (!read.length) return status("idle");
      const rows = read.slice(0, batchSize);

      async function synthesize(turns) {
        deadline.throwIfAborted();
        const receipts = readReceipts();
        const uncovered = turns.filter(({ seq }) => !receipts.has(seq));
        const next = turns.at(-1).seq;
        const checkpoint = { key: cursorKey, expected: cursor, next };
        const result = await distill(uncovered, deadline, { checkpoint, rejectSaturated: true });
        deadline.throwIfAborted();
        if (result.saturated && uncovered.length > 1) {
          for (const turn of turns) {
            if (!await synthesize([turn])) return false;
          }
          return true;
        }
        if (result.saturated) log("Recent durable memory synthesis reached its fact limit for one turn.");
        if (result.failed || !result.checkpointCommitted) return false;
        cursor = next;
        added += result.added;
        superseded += result.superseded;
        return true;
      }

      if (!await synthesize(rows)) return status("failed");
      return status(read.length > batchSize ? "more" : "complete");
    }).finally(() => { recentJob = undefined; });
    return recentJob;
  }

  return {
    captureOwnerTurn,
    captureRecentMemory,
    async settled() {
      while (pending.size) await Promise.all(pending);
    },
  };
}
