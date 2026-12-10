import { decideReplicaAction, replicaAction } from "./decide-replica-action.mjs";
import { memoryGetResultSchema, memoryNoteNotFound, memoryPutResultSchema, memoryTool, vaultGetResultSchema } from "./memory-port.mjs";
import { saveConflictCopy } from "./save-conflict-copy.mjs";

export async function readReplica(replicaMemory, vault, path) {
  const result = vaultGetResultSchema.parse(await replicaMemory.call(memoryTool.get, { vault, path }));
  if (result.ok && result.note.path.replace(/\.md$/, "") === path) return result.note;
  if (result.error === memoryNoteNotFound) return undefined;
  throw new Error("The replica could not read a note.");
}

export async function reconcileWithReplica({ localMemory, ledger, replicaMemory, vault, paths, conflictsDir, log = () => {}, allowed = () => true }) {
  paths = paths.filter(allowed);
  let replicaNotes;
  try {
    replicaNotes = await Promise.all(paths.map(path => readReplica(replicaMemory, vault, path)));
  } catch {
    log("The vault could not be reached; notes stay local for now.");
    return { reachable: false };
  }
  for (const [index, path] of paths.entries()) {
    if (!allowed(path)) continue;
    const replicaNote = replicaNotes[index];
    const local = memoryGetResultSchema.parse(await localMemory.call(memoryTool.get, { path }));
    if (!allowed(path)) continue;
    const action = decideReplicaAction({
      localExists: local.ok,
      pending: ledger.queuedRevisionOf(path) !== undefined,
      replicaRevision: replicaNote?.revision,
      recordedReplicaRevision: ledger.replicaRevisionOf(path),
    });
    if (action === replicaAction.pull) {
      const saved = memoryPutResultSchema.parse(await localMemory.call(memoryTool.put, { path, content: replicaNote.content,
        baseRevision: local.ok ? local.note.revision : 0 }));
      if (!saved.ok) {
        if (saved.conflict) continue;
        throw new Error("The replica note could not be restored locally.");
      }
      ledger.recordReplicaRevision(path, replicaNote.revision);
    } else if (action === replicaAction.push) {
      ledger.enqueue(path, local.note.revision);
    } else if (action === replicaAction.localWins) {
      await saveConflictCopy({ conflictsDir, path, content: replicaNote.content });
      if (!allowed(path)) continue;
      log(`A note changed in the vault and here; the local version was kept: ${path}`);
      ledger.recordReplicaRevision(path, replicaNote.revision);
      ledger.enqueue(path, local.note.revision);
    }
  }
  return { reachable: true };
}
