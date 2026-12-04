import { join } from "node:path";
import { openMemoryDatabase } from "../memory/open-memory-database.mjs";
import { backfillDurableMemory } from "./backfill-durable-memory.mjs";
import { createDurableExport } from "./create-durable-export.mjs";
import { createDurableStore } from "./create-durable-store.mjs";
import { createRecentMemoryCapture } from "./create-recent-memory-capture.mjs";
import { distillDurableFacts } from "./distill-durable-facts.mjs";

export function createDurableMemory({ dataDir, notesDatabase, complete, loadSkillFor, scrub, signal, log = () => {}, timeoutSignal }) {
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
  let pendingRedactions = scrub ? [scrub] : [];
  let exportGeneration = 0;
  const exporter = createDurableExport({
    dir: join(dataDir, "memory", "export"), log,
    store: {
      // The exporter publishes only when its starting revision still matches.
      revision: () => pendingRedactions.length ? Symbol("pending redaction") : `${exportGeneration}:${store.revision()}`,
      exportRows: (after, limit) => pendingRedactions.length ? [] : store.exportRows(after, limit),
    },
  });
  const jobs = new Set();
  let closed = false;
  let closing;
  let discarding;

  function track(job) {
    const tracked = job.finally(() => jobs.delete(tracked));
    jobs.add(tracked);
    return tracked;
  }

  function distillWithin(scope) {
    return async (exchanges, deadline, metadata) => {
      const active = deadline ? AbortSignal.any([scope, deadline]) : scope;
      const result = await distillDurableFacts({
        ...metadata, complete, exchanges, store, loadSkillFor, log, scrub, signal: active,
        isCurrent: () => !closed && !active.aborted,
      });
      if (!active.aborted && !closed && (result.added || result.superseded)) {
        void exporter.refresh().catch(() => {});
      }
      return result;
    };
  }

  function newGeneration() {
    const controller = new AbortController();
    const scope = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const capture = createRecentMemoryCapture({ store, signal: scope, distill: distillWithin(scope), log, timeoutSignal });
    return { controller, scope, capture };
  }

  let generation = newGeneration();

  function discardExport() {
    discarding ??= track(exporter.discard().finally(() => { discarding = undefined; }));
    return discarding;
  }

  function commitRedactions({ forget = true } = {}) {
    if (!pendingRedactions.length) return;
    const deleted = store.forget(text => pendingRedactions.reduce((value, rewrite) => rewrite(value), text));
    pendingRedactions = [];
    generation = newGeneration();
    return track(exporter.refresh({ forget: forget || deleted > 0 }));
  }

  function retryRedactions() {
    if (closed || signal?.aborted || !pendingRedactions.length) return;
    try {
      void commitRedactions().catch(() => {});
    } catch (error) {
      void discardExport().catch(() => {});
      throw error;
    }
  }

  function admit(callerSignal) {
    if (!callerSignal?.aborted) {
      try { retryRedactions(); } catch {
        log("Durable memory redaction is still pending.");
      }
    }
    return generation;
  }

  if (pendingRedactions.length) {
    // A previous process may have stopped after saving a key but before cleaning durable memory.
    generation.controller.abort();
    try { void commitRedactions({ forget: false }).catch(() => {}); } catch {
      log("Saved credentials could not yet be removed from durable memory.");
      void discardExport().catch(() => {});
    }
  } else {
    void exporter.refresh().catch(() => {});
  }

  function runArchiveJob(scope, run) {
    if (scope.aborted) return Promise.resolve();
    let abort;
    const cancelled = new Promise(resolve => {
      abort = () => resolve();
      scope.addEventListener("abort", abort, { once: true });
    });
    const work = Promise.resolve().then(() => {
      if (!scope.aborted) return run();
    }).catch(error => {
      if (!scope.aborted) throw error;
    });
    return track(Promise.race([work, cancelled]).finally(() => scope.removeEventListener("abort", abort)));
  }

  return {
    store: {
      ...store,
      search(query) {
        if (pendingRedactions.length) throw new Error("Durable memory redaction is still pending.");
        return store.search(query);
      },
    },
    readRecentThrough() {
      if (closed) throw new Error("Durable memory is closed.");
      retryRedactions();
      const through = Number(store.readMeta("recent_distilled_through") ?? 0);
      if (!Number.isSafeInteger(through) || through < 0) throw new Error("Invalid recent durable memory cursor.");
      return through;
    },
    captureOwnerTurn(turn, callerSignal) {
      return track(admit(callerSignal).capture.captureOwnerTurn(turn, callerSignal));
    },
    captureRecentMemory(readRecent) {
      return track(admit().capture.captureRecentMemory(readRecent));
    },
    beforeArchive(turns, deadline) {
      const admitted = admit(deadline).scope;
      const scope = deadline ? AbortSignal.any([admitted, deadline]) : admitted;
      return runArchiveJob(scope, async () => {
        await distillWithin(scope)(turns);
      });
    },
    backfill(readArchive) {
      const { scope } = admit();
      return runArchiveJob(scope, async () => {
        try {
          if (readArchive) await backfillDurableMemory({
            store, distill: distillWithin(scope),
            readArchive: async (...args) => {
              scope.throwIfAborted();
              const rows = await readArchive(...args);
              scope.throwIfAborted();
              return rows;
            },
          });
        } finally {
          if (!scope.aborted && !closed) await exporter.refresh();
        }
      });
    },
    async forget(rewrite) {
      if (closed) return;
      pendingRedactions.push(rewrite);
      exportGeneration++;
      generation.controller.abort();
      try { await commitRedactions(); } catch (error) {
        await discardExport();
        throw error;
      }
    },
    close() {
      if (closing) return closing;
      closed = true;
      generation.controller.abort();
      closing = (async () => {
        while (jobs.size) await Promise.allSettled([...jobs]);
        await exporter.settled();
        if (!notesDatabase) database.close();
      })();
      return closing;
    },
  };
}
