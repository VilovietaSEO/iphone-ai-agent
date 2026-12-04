import { flushOutbox } from "./flush-outbox.mjs";
import { memoryTool } from "./memory-port.mjs";
import { reconcileWithReplica } from "./reconcile-with-replica.mjs";

const shutdownWaitMs = 5000;

export function createReplicatedMemory({ localMemory, ledger, replicaMemory, vault, paths, conflictsDir, log = () => {}, flushDelayMs = 2000, retryMs = 60000 }) {
  let timer;
  let running;
  let stopped = false;

  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  const schedule = (delay, { replace }) => {
    if (stopped || (timer !== undefined && !replace)) return;
    clearTimer();
    timer = setTimeout(() => { timer = undefined; void flush(); }, delay);
    timer.unref?.();
  };

  const flush = () => {
    running ??= flushOutbox({ localMemory, ledger, replicaMemory, vault, log })
      .then(({ remaining }) => { if (remaining > 0) schedule(retryMs, { replace: false }); })
      .catch(() => log("The vault push stopped on an unexpected result; notes stay queued."))
      .finally(() => { running = undefined; });
    return running;
  };

  async function call(name, args) {
    const result = await localMemory.call(name, args);
    if (name === memoryTool.put && result.ok === true) {
      ledger.enqueue(result.note.path.replace(/\.md$/, ""), result.note.revision);
      schedule(flushDelayMs, { replace: true });
    }
    return result;
  }

  return {
    call,
    callWhole: call,
    has: name => localMemory.has(name),
    async start() {
      stopped = false;
      await reconcileWithReplica({ localMemory, ledger, replicaMemory, vault, paths, conflictsDir, log })
        .catch(() => log("Reconciling with the vault stopped on an unexpected result; notes stay local."));
      await flush();
    },
    async flushNow() {
      clearTimer();
      let waiting;
      const limit = new Promise(resolve => { waiting = setTimeout(resolve, shutdownWaitMs); });
      await Promise.race([flush(), limit]);
      clearTimeout(waiting);
    },
    stop() {
      stopped = true;
      clearTimer();
    },
  };
}
