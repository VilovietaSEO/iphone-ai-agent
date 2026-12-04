import { join } from "node:path";
import { ownerContextPath } from "../adapters/memory-store.mjs";
import { createReplicatedMemory } from "./create-replicated-memory.mjs";
import { createReplicationLedger } from "./create-replication-ledger.mjs";
import { createSqliteMemory } from "./create-sqlite-memory.mjs";
import { createVaultMemory } from "./create-vault-memory.mjs";
import { memoryBackend, memoryKind } from "./memory-port.mjs";
import { openMemoryDatabase } from "./open-memory-database.mjs";
import { writeNoteExport } from "./write-note-export.mjs";

const exportedPath = path => path === ownerContextPath || /^executive-text\/standing\/(?!snapshot-)[^/]+$/.test(path);

export function chooseMemoryBackend({ backend, mcp, vault, dataDir, paths, log = () => {} }) {
  const memoryDir = join(dataDir, "memory");
  const openLocal = () => {
    const database = openMemoryDatabase({ file: join(memoryDir, "memory.db") });
    const exportDir = join(memoryDir, "export");
    const localMemory = createSqliteMemory({
      database,
      log,
      afterWrite: ({ path, content }) => exportedPath(path) ? writeNoteExport({ dir: exportDir, path, content }) : undefined,
    });
    return { database, localMemory };
  };
  const chosen = (memoryPort, kind, replicated, database) => {
    log(`Notes are kept with the ${kind} memory.`);
    return { memoryPort, kind, replicated, database };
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
    conflictsDir: join(memoryDir, "conflicts"),
    log,
  });
  return chosen(replicated, memoryKind.replicated, replicated, database);
}
