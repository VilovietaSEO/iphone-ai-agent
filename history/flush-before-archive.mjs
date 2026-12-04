export async function flushBeforeArchive({ beforeArchive, turns, timeoutMs, log }) {
  if (!beforeArchive) return;
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(controller.signal.reason);
    }, timeoutMs);
  });
  try {
    await Promise.race([Promise.resolve().then(() => beforeArchive(turns, controller.signal)), timeout]);
  } catch {
    log("Durable memory flush did not finish before archiving.");
  } finally {
    clearTimeout(timer);
  }
}
