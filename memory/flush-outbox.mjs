import { memoryGetResultSchema, memoryPutResultSchema, memoryTool } from "./memory-port.mjs";

export async function flushOutbox({ localMemory, ledger, replicaMemory, vault, log = () => {}, most = 20, allowed = () => true }) {
  let pushed = 0;
  for (const { path } of ledger.pending().filter(row => allowed(row.path)).slice(0, most)) {
    const local = memoryGetResultSchema.parse(await localMemory.call(memoryTool.get, { path }));
    if (!local.ok) continue;
    const baseRevision = ledger.replicaRevisionOf(path);
    let result;
    try {
      result = memoryPutResultSchema.parse(await replicaMemory.call(memoryTool.put, {
        vault, path, content: local.note.content, ...(baseRevision === undefined ? {} : { baseRevision }),
      }));
      if (!result.ok && !result.conflict) throw new Error("The replica refused the note.");
    } catch {
      ledger.noteAttempt(path);
      log(`A note could not be pushed yet; it stays queued: ${path}`);
      break;
    }
    if (result.ok) {
      ledger.acknowledge(path, local.note.revision, result.note.revision);
      pushed += 1;
    }
  }
  return { pushed, remaining: ledger.pending().length };
}
