import { join } from "node:path";
import { taskListPath } from "../autonomy/on-time.mjs";
import { ownerContextPath } from "../adapters/memory-store.mjs";
import { createReplicatedMemory } from "./create-replicated-memory.mjs";
import { createReplicationLedger } from "./create-replication-ledger.mjs";
import { createSqliteMemory } from "./create-sqlite-memory.mjs";
import { createVaultMemory } from "./create-vault-memory.mjs";
import { memoryBackend, memoryKind } from "./memory-port.mjs";
import { openMemoryDatabase } from "./open-memory-database.mjs";
import { createConflictCopies } from "./create-conflict-copies.mjs";
import { createNoteExports } from "./create-note-exports.mjs";
import { standingNotePath } from "../packets/create-packet-store.mjs";
import { packetNames } from "../packets/packet-registry.mjs";

const exportedPaths = [ownerContextPath, ...packetNames.map(standingNotePath)];

export function chooseMemoryBackend({ backend, mcp, vault, dataDir, paths, heldPaths, log = () => {} }) {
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
  const chosen = (memoryPort, kind, replicated, database) => {
    log(`Notes are kept with the ${kind} memory.`);
    return { memoryPort, kind, replicated, database, noteExports, conflictCopies };
  };
  if (backend === memoryBackend.scraper) return chosen(createVaultMemory({ mcp, vault }), memoryKind.scraper);
  const { database, localMemory } = openLocal();
  if (backend === memoryBackend.local) return chosen(localMemory, memoryKind.local, undefined, database);
  if (mcp.connected === false || typeof vault !== "string" || !vault.trim()) return chosen(localMemory, memoryKind.local, undefined, database);
  const replicated = createReplicatedMemory({
    localMemory,
    ledger: createReplicationLedger({ database }),
    replicaMemory: createVaultMemory({ mcp, vault }),
    vault,
    paths,
    heldPaths,
    conflictsDir,
    log,
  });
  return chosen(replicated, memoryKind.replicated, replicated, database);
}
