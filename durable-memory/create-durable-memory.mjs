import { join } from "node:path";
import { openMemoryDatabase } from "../memory/open-memory-database.mjs";
import { backfillDurableMemory } from "./backfill-durable-memory.mjs";
import { createDurableExport } from "./create-durable-export.mjs";
import { createDurableStore } from "./create-durable-store.mjs";
import { distillDurableFacts } from "./distill-durable-facts.mjs";

export function createDurableMemory({ dataDir, notesDatabase, complete, loadSkillFor, scrub, signal, log }) {
  let database;
  let store;
  try {
    database = notesDatabase ?? openMemoryDatabase({ file: join(dataDir, "memory", "memory.db") });
    store = createDurableStore({ database, log });
  } catch {
    if (!notesDatabase) database?.close();
    log("Durable memory could not be opened.");
    return undefined;
  }
  const exporter = createDurableExport({ dir: join(dataDir, "memory", "export"), store, log });
  void exporter.refresh().catch(() => {});

  const distill = (exchanges, deadline) => distillDurableFacts({
    complete, exchanges, store, loadSkillFor, log, scrub,
    signal: deadline ? AbortSignal.any([deadline, signal]) : signal,
  });
  return {
    store,
    async beforeArchive(turns, deadline) {
      const result = await distill(turns, deadline);
      if (result.added || result.superseded) void exporter.refresh().catch(() => {});
    },
    async backfill(readArchive) {
      try {
        if (readArchive) await backfillDurableMemory({ readArchive, distill, store });
      } finally {
        await exporter.refresh();
      }
    },
    async forget(rewrite) {
      try { store.forget(rewrite); } catch (error) {
        await exporter.discard();
        throw error;
      }
      await exporter.refresh({ forget: true });
    },
    async close() {
      await exporter.settled();
      if (!notesDatabase) database.close();
    },
  };
}
