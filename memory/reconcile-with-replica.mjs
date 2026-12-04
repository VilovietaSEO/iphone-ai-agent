import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { decideReplicaAction, replicaAction } from "./decide-replica-action.mjs";
import { memoryGetResultSchema, memoryNoteNotFound, memoryPutResultSchema, memoryTool, vaultGetResultSchema } from "./memory-port.mjs";
import { writeFileAtomically } from "./write-file-atomically.mjs";

async function readReplica(replicaMemory, vault, path) {
  const result = vaultGetResultSchema.parse(await replicaMemory.call(memoryTool.get, { vault, path }));
  if (result.ok) return result.note;
  if (result.error === memoryNoteNotFound) return undefined;
  throw new Error("The replica could not read a note.");
}

export async function reconcileWithReplica({ localMemory, ledger, replicaMemory, vault, paths, conflictsDir, log = () => {} }) {
  let replicaNotes;
  try {
    replicaNotes = await Promise.all(paths.map(path => readReplica(replicaMemory, vault, path)));
  } catch {
    log("The vault could not be reached; notes stay local for now.");
    return { reachable: false };
  }
  const queued = new Set(ledger.pending().map(row => row.path));
  for (const [index, path] of paths.entries()) {
    const replicaNote = replicaNotes[index];
    const local = memoryGetResultSchema.parse(await localMemory.call(memoryTool.get, { path }));
    const action = decideReplicaAction({
      localExists: local.ok,
      pending: queued.has(path),
      replicaRevision: replicaNote?.revision,
      recordedReplicaRevision: ledger.replicaRevisionOf(path),
    });
    if (action === replicaAction.pull) {
      memoryPutResultSchema.parse(await localMemory.call(memoryTool.put, { path, content: replicaNote.content }));
      ledger.recordReplicaRevision(path, replicaNote.revision);
    } else if (action === replicaAction.push) {
      ledger.enqueue(path, local.note.revision);
    } else if (action === replicaAction.localWins) {
      await mkdir(conflictsDir, { recursive: true, mode: 0o700 });
      const stamp = new Date().toISOString().replaceAll(":", "-");
      await writeFileAtomically(join(conflictsDir, `${path.replaceAll("/", "-")}-${stamp}.md`), replicaNote.content);
      log(`A note changed in the vault and here; the local version was kept: ${path}`);
      ledger.recordReplicaRevision(path, replicaNote.revision);
      ledger.enqueue(path, local.note.revision);
    }
  }
  return { reachable: true };
}
