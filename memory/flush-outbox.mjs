import { memoryGetResultSchema, memoryTool, vaultPutResultSchema } from "./memory-port.mjs";

const firstDelayMs = 30_000;
const longestDelayMs = 10 * 60_000;

const delayAfter = attempts => Math.min(longestDelayMs, firstDelayMs * 2 ** Math.max(0, attempts - 1));

export async function flushOutbox({ localMemory, ledger, replicaMemory, vault, log = () => {}, most = 20, allowed = () => true, now = Date.now, nextTry = new Map() }) {
  let pushed = 0;
  for (const { path, queuedRevision, attempts } of ledger.pending().filter(row => allowed(row.path)).slice(0, most)) {
    const waiting = nextTry.get(path);
    if (waiting !== undefined && waiting.revision === queuedRevision && waiting.at > now()) continue;
    const local = memoryGetResultSchema.parse(await localMemory.call(memoryTool.get, { path }));
    if (!local.ok) continue;
    const baseRevision = ledger.replicaRevisionOf(path);
    let result;
    try {
      result = vaultPutResultSchema.parse(await replicaMemory.call(memoryTool.put, {
        vault, path, content: local.note.content, ...(baseRevision === undefined ? {} : { baseRevision }),
      }));
      if (!result.ok && !result.conflict) throw new Error("The replica refused the note.");
    } catch {
      ledger.noteAttempt(path);
      nextTry.set(path, { revision: queuedRevision, at: now() + delayAfter(attempts + 1) });
      log(`A note could not be pushed yet; it stays queued: ${path}`);
      continue;
    }
    if (result.ok) {
      ledger.acknowledge(path, local.note.revision, result.note.revision);
      nextTry.delete(path);
      pushed += 1;
    }
  }
  return { pushed, remaining: ledger.pending().length };
}
