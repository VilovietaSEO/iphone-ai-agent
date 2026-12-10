import { addAbortListener } from "node:events";
import { flushOutbox } from "./flush-outbox.mjs";
import { memoryTool, vaultPutResultSchema } from "./memory-port.mjs";
import { readReplica, reconcileWithReplica } from "./reconcile-with-replica.mjs";
import { hasSavedNotes, restoreFailedMessage } from "./saved-notes.mjs";

const shutdownWaitMs = 5000;

export function createReplicatedMemory({ localMemory, ledger, replicaMemory, vault, paths, conflictsDir, heldPaths = [], localOnlyPaths = [], log = () => {}, flushDelayMs = 2000, retryMs = 60000, maxWaitMs = 10000, now = Date.now }) {
  let timer;
  let maxTimer;
  let running;
  let stopped = false;
  const reconciled = new Set();
  const held = new Set(heldPaths);
  const localOnly = new Set(localOnlyPaths);
  const allowed = path => !held.has(path) && !localOnly.has(path);
  const nextTry = new Map();

  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  const clearMaxTimer = () => {
    if (maxTimer !== undefined) clearTimeout(maxTimer);
    maxTimer = undefined;
  };

  const startMaxTimer = () => {
    if (stopped || maxTimer !== undefined) return;
    maxTimer = setTimeout(() => { maxTimer = undefined; clearTimer(); void flush(); }, maxWaitMs);
    maxTimer.unref?.();
  };

  const schedule = (delay, { replace }) => {
    if (stopped || (timer !== undefined && !replace)) return;
    clearTimer();
    timer = setTimeout(() => { timer = undefined; void flush(); }, delay);
    timer.unref?.();
  };

  const reconcileUnread = async () => {
    const unread = [...new Set([...paths, ...ledger.pending().map(row => row.path)])].filter(path => allowed(path) && !reconciled.has(path));
    if (unread.length === 0) return true;
    const outcome = await reconcileWithReplica({ localMemory, ledger, replicaMemory, vault, paths: unread, conflictsDir, log, allowed })
      .catch(() => {
        log("Reconciling with the vault stopped on an unexpected result; notes stay local.");
        return { reachable: false };
      });
    if (outcome.reachable) unread.filter(allowed).forEach(path => reconciled.add(path));
    return outcome.reachable;
  };

  const flush = () => {
    clearMaxTimer();
    running ??= reconcileUnread()
      .then(async reachable => {
        await flushOutbox({ localMemory, ledger, replicaMemory, vault, conflictsDir, log, allowed: path => allowed(path) && reconciled.has(path), now, nextTry });
        if (ledger.pending().some(row => allowed(row.path)) || !reachable) schedule(retryMs, { replace: false });
        return reachable;
      })
      .catch(() => {
        log("The vault push stopped on an unexpected result; notes stay queued.");
        return false;
      })
      .finally(() => { running = undefined; });
    return running;
  };

  const stop = () => {
    stopped = true;
    clearTimer();
    clearMaxTimer();
  };

  async function call(name, args) {
    const result = await localMemory.call(name, args);
    if (name === memoryTool.put && result.ok === true) {
      const path = result.note.path.replace(/\.md$/, "");
      if (localOnly.has(path)) return result;
      ledger.enqueue(path, result.note.revision);
      if (allowed(path)) {
        schedule(flushDelayMs, { replace: true });
        startMaxTimer();
      }
    }
    return result;
  }

  return {
    call,
    callWhole: call,
    has: name => localMemory.has(name),
    async start() {
      stopped = false;
      const hasNotes = await hasSavedNotes(localMemory, paths);
      const first = flush();
      if (hasNotes) return;
      if (!(await first)) {
        stop();
        throw new Error(restoreFailedMessage);
      }
    },
    async holdNotes(heldPaths, signal) {
      for (const path of heldPaths) {
        held.add(path);
        reconciled.delete(path);
      }
      if (!running || !signal) return running;
      signal.throwIfAborted();
      let listener;
      try {
        await Promise.race([running, new Promise((_, reject) => {
          listener = addAbortListener(signal, () => reject(signal.reason));
        })]);
      } finally {
        listener?.[Symbol.dispose]();
      }
    },
    readNoteForCleanup: path => readReplica(replicaMemory, vault, path),
    async writeHeldNote(path, content, revision, signal) {
      if (allowed(path) || !Number.isSafeInteger(revision) || revision <= 0) throw new Error("The vault note is not held for review.");
      const current = await readReplica(replicaMemory, vault, path);
      if (allowed(path) || current?.revision !== revision) throw new Error("The reviewed vault note changed.");
      signal?.throwIfAborted();
      const result = vaultPutResultSchema.parse(await replicaMemory.call(memoryTool.put, { vault, path, content, baseRevision: revision }));
      if (!result.ok || result.note.path.replace(/\.md$/, "") !== path || result.note.revision <= revision) {
        throw new Error("The reviewed vault write could not be confirmed.");
      }
      const fresh = await readReplica(replicaMemory, vault, path);
      if (allowed(path) || fresh?.revision !== result.note.revision || fresh.content !== content) {
        throw new Error("The saved vault note could not be verified.");
      }
    },
    async verifyHeldNote(path, expected) {
      if (allowed(path)) return false;
      try {
        const current = await readReplica(replicaMemory, vault, path);
        const content = current?.content ?? null;
        return !allowed(path) && (typeof expected === "function" ? expected(content) : content === expected);
      } catch {
        return false;
      }
    },
    releaseNotes(heldPaths) {
      for (const path of heldPaths) held.delete(path);
      schedule(flushDelayMs, { replace: false });
    },
    async flushNow() {
      clearTimer();
      clearMaxTimer();
      nextTry.clear();
      let waiting;
      const limit = new Promise(resolve => { waiting = setTimeout(resolve, shutdownWaitMs); });
      await Promise.race([flush(), limit]);
      clearTimeout(waiting);
    },
    stop,
  };
}
