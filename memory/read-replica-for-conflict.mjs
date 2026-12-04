import { memoryTool, vaultGetResultSchema } from "./memory-port.mjs";
import { saveConflictCopy } from "./save-conflict-copy.mjs";

export async function readReplicaForConflict({ replicaMemory, ledger, vault, path, conflictsDir }) {
  const result = vaultGetResultSchema.parse(await replicaMemory.call(memoryTool.get, { vault, path }));
  if (!result.ok) throw new Error("The replica could not be read after a conflict.");
  await saveConflictCopy({ conflictsDir, path, content: result.note.content });
  ledger.recordReplicaRevision(path, result.note.revision);
  return result.note.revision;
}
