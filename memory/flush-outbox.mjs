import { memoryGetResultSchema, memoryTool, vaultPutResultSchema } from "./memory-port.mjs";
import { readReplicaForConflict } from "./read-replica-for-conflict.mjs";

const firstDelayMs = 30_000;
const longestDelayMs = 10 * 60_000;

const delayAfter = attempts => Math.min(longestDelayMs, firstDelayMs * 2 ** Math.max(0, attempts - 1));

const putToReplica = async ({ replicaMemory, vault, path, content, baseRevision }) => vaultPutResultSchema.parse(
  await replicaMemory.call(memoryTool.put, { vault, path, content, ...(baseRevision === undefined ? {} : { baseRevision }) }));

export async function flushOutbox({ localMemory, ledger, replicaMemory, vault, conflictsDir, log = () => {}, most = 20, allowed = () => true, now = Date.now, nextTry = new Map() }) {
  let pushed = 0;
  let conflicts = 0;
  for (const { path, queuedRevision, attempts } of ledger.pending().filter(row => allowed(row.path)).slice(0, most)) {
    const waiting = nextTry.get(path);
    if (waiting !== undefined && waiting.revision === queuedRevision && waiting.at > now()) continue;
    const local = memoryGetResultSchema.parse(await localMemory.call(memoryTool.get, { path }));
    if (!local.ok || !allowed(path)) continue;
    const { content, revision } = local.note;
    if (ledger.queuedRevisionOf(path) !== queuedRevision) continue;
    if (revision !== queuedRevision) {
      if (revision > queuedRevision) ledger.enqueue(path, revision);
      continue;
    }
    const isCurrent = async () => {
      const fresh = memoryGetResultSchema.parse(await localMemory.call(memoryTool.get, { path }));
      return fresh.ok && fresh.note.revision === revision && ledger.queuedRevisionOf(path) === revision && allowed(path);
    };
    let result;
    try {
      result = await putToReplica({ replicaMemory, vault, path, content, baseRevision: ledger.replicaRevisionOf(path) });
      if (!result.ok && result.conflict && conflictsDir !== undefined) {
        const baseRevision = await readReplicaForConflict({ replicaMemory, ledger, vault, path, conflictsDir, isCurrent });
        if (baseRevision === null) continue;
        conflicts += 1;
        if (!await isCurrent()) continue;
        result = await putToReplica({ replicaMemory, vault, path, content, baseRevision });
      }
      if (!result.ok && !result.conflict) throw new Error("The replica refused the note.");
    } catch {
      if (!ledger.noteAttempt(path, revision)) continue;
      nextTry.set(path, { revision: queuedRevision, at: now() + delayAfter(attempts + 1) });
      log(`A note could not be pushed yet; it stays queued: ${path}`);
      continue;
    }
    if (result.ok) {
      ledger.acknowledge(path, revision, result.note.revision);
      nextTry.delete(path);
      pushed += 1;
    }
  }
  if (conflicts > 0) log(`${conflicts} note(s) changed in the vault and here; the local versions were kept.`);
  return { pushed, remaining: ledger.pending().length };
}
