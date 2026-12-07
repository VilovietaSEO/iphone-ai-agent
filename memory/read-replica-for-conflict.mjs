import { memoryTool, vaultGetResultSchema } from "./memory-port.mjs";
import { saveConflictCopy } from "./save-conflict-copy.mjs";

export async function readReplicaForConflict({ replicaMemory, ledger, vault, path, conflictsDir, isCurrent }) {
  const result = vaultGetResultSchema.parse(await replicaMemory.call(memoryTool.get, { vault, path }));
  if (!result.ok || result.note.path.replace(/\.md$/, "") !== path) throw new Error("The replica could not be read after a conflict.");
  if (!await isCurrent()) return null;
  await saveConflictCopy({ conflictsDir, path, content: result.note.content });
  ledger.recordReplicaRevision(path, result.note.revision);
  return result.note.revision;
}
