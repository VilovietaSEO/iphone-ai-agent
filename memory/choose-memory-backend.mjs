import { join } from "node:path";
import { taskListPath } from "../autonomy/on-time.mjs";
import { ownerContextPath } from "../adapters/memory-store.mjs";
import { createReplicatedMemory } from "./create-replicated-memory.mjs";
import { createReplicationLedger } from "./create-replication-ledger.mjs";
import { createSqliteMemory } from "./create-sqlite-memory.mjs";
import { createWorkerGoals } from "./create-worker-goals.mjs";
import { createVaultMemory } from "./create-vault-memory.mjs";
import { memoryBackend, memoryKind } from "./memory-port.mjs";
import { openMemoryDatabase } from "./open-memory-database.mjs";
import { createConflictCopies } from "./create-conflict-copies.mjs";
import { createNoteExports } from "./create-note-exports.mjs";
import { standingNotePath } from "../packets/create-packet-store.mjs";
import { packetNames } from "../packets/packet-registry.mjs";

const exportedPaths = [ownerContextPath, ...packetNames.map(standingNotePath)];

export function chooseMemoryBackend({ backend, mcp, vault, dataDir, paths, heldPaths, statePath, log = () => {} }) {
  const memoryDir = join(dataDir, "memory");
  const conflictsDir = join(memoryDir, "conflicts");
  const conflictCopies = createConflictCopies(conflictsDir);
  const noteExports = createNoteExports({ dir: join(memoryDir, "export"), paths: [...exportedPaths, taskListPath], createsMissing: backend !== memoryBackend.scraper });
  const openLocal = () => {
    const database = openMemoryDatabase({ file: join(memoryDir, "memory.db") });
    const localMemory = createSqliteMemory({
      database,
      log,
      afterWrite: entry => exportedPaths.includes(entry.path) ? noteExports.publish(entry) : undefined,
    });
    return { database, localMemory };
  };
  const workerPath = statePath?.replace(/\.md$/, "");
  const chosen = (memoryPort, kind, replicated, database, localState) => {
    log(`Notes are kept with the ${kind} memory.`);
    return { memoryPort, kind, replicated, database, noteExports, conflictCopies, localState };
  };
  if (backend === memoryBackend.scraper) return chosen(createVaultMemory({ mcp, vault }), memoryKind.scraper);
  const { database, localMemory } = openLocal();
  const replica = backend !== memoryBackend.local && mcp.connected !== false && typeof vault === "string" && vault.trim()
    ? createVaultMemory({ mcp, vault }) : undefined;
  const localState = workerPath && {
    ...localMemory.workerState(workerPath, createWorkerGoals(database)),
    ...(replica ? { readLegacy: address => replica.callWhole("memory_get", address) } : {}),
  };
  if (!replica) return chosen(localMemory, memoryKind.local, undefined, database, localState);
  const replicated = createReplicatedMemory({
    localMemory,
    ledger: createReplicationLedger({ database }),
    replicaMemory: replica,
    vault,
    paths: paths?.filter(path => path !== workerPath),
    heldPaths,
    localOnlyPaths: workerPath ? [workerPath] : [],
    conflictsDir,
    log,
  });
  return chosen(replicated, memoryKind.replicated, replicated, database, localState);
}
