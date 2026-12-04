import { flushOutbox } from "./flush-outbox.mjs";
import { memoryTool } from "./memory-port.mjs";
import { reconcileWithReplica } from "./reconcile-with-replica.mjs";
import { hasSavedNotes, restoreFailedMessage } from "./saved-notes.mjs";

const shutdownWaitMs = 5000;

export function createReplicatedMemory({ localMemory, ledger, replicaMemory, vault, paths, conflictsDir, log = () => {}, flushDelayMs = 2000, retryMs = 60000, maxWaitMs = 10000, now = Date.now }) {
  let timer;
  let maxTimer;
  let running;
  let stopped = false;
  const reconciled = new Set();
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
    const unread = [...new Set([...paths, ...ledger.pending().map(row => row.path)])].filter(path => !reconciled.has(path));
    if (unread.length === 0) return true;
    const outcome = await reconcileWithReplica({ localMemory, ledger, replicaMemory, vault, paths: unread, conflictsDir, log })
      .catch(() => {
        log("Reconciling with the vault stopped on an unexpected result; notes stay local.");
        return { reachable: false };
      });
    if (outcome.reachable) unread.forEach(path => reconciled.add(path));
    return outcome.reachable;
  };

  const flush = () => {
    clearMaxTimer();
    running ??= reconcileUnread()
      .then(async reachable => {
        const { remaining } = await flushOutbox({ localMemory, ledger, replicaMemory, vault, conflictsDir, log, allowed: path => reconciled.has(path), now, nextTry });
        if (remaining > 0 || !reachable) schedule(retryMs, { replace: false });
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
      ledger.enqueue(result.note.path.replace(/\.md$/, ""), result.note.revision);
      schedule(flushDelayMs, { replace: true });
      startMaxTimer();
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
