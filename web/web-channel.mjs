import { createWebServer } from "./web-server.mjs";

export async function startWebChannel({ config, store, worker, signal, log, connectGmail }) {
  let running;
  let timer;
  let stopped;
  let retry = false;

  function wake() {
    if (signal.aborted || stopped || running || retry) return;
    running = Promise.resolve().then(async () => {
      let job;
      while (!signal.aborted && !stopped && (job = store.nextJob())) {
        await worker.receiveQueued(job);
      }
    }).catch(() => {
      if (signal.aborted || stopped) return;
      log("Web queue delivery was deferred.");
      retry = true;
    }).finally(() => { running = undefined; });
  }
  function tick() {
    if (signal.aborted || stopped) return;
    try { store.deliverReminders(); } catch { log("Web reminder delivery was deferred."); }
    retry = false;
    wake();
  }

  const server = createWebServer({ config, store, wake, log, connectGmail });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(config.port, "127.0.0.1", () => {
        server.removeListener("error", reject);
        resolve();
      });
    });
  } catch {
    throw new Error("The web app could not listen on EA_WEB_PORT.");
  }
  server.on("error", () => log("The web app listener encountered an error."));
  timer = setInterval(tick, 5_000);
  tick();

  return {
    stop() {
      if (stopped) return stopped;
      clearInterval(timer);
      stopped = Promise.all([
        running,
        new Promise(resolve => {
          server.close(resolve);
          server.closeAllConnections();
        }),
      ]);
      return stopped;
    },
  };
}
