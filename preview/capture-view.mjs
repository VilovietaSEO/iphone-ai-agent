import { setTimeout as delay } from "node:timers/promises";
import { measureScript } from "./measure-page.mjs";
import { measuresSchema } from "./preview-views.mjs";
import { runPreviewActions } from "./preview-actions.mjs";

const blocked = ["http://*", "*://localhost*", "*://*.localhost*", "*://127.*", "*://10.*", "*://192.168.*", "*://169.254.*", "*://172.16.*", "*://172.17.*",
  "*://172.18.*", "*://172.19.*", "*://172.2*", "*://172.30.*", "*://172.31.*", "*://0.0.0.0*", "*://[::1]*", "*://*.local*", "file://*"];

export async function captureView(browser, view, address, { allowLocal = false, previewOrigin, actions = [], settleMs = 700 } = {}) {
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params, limit) => browser.send(method, params, sessionId, limit);
  const failedRequests = [];
  const consoleErrors = [];
  let status = 0;
  let loaded;
  const finished = new Promise(resolve => { loaded = resolve; });
  const mine = handler => (params, from) => { if (from === sessionId) handler(params); };
  browser.on("Network.responseReceived", mine(({ response, type }) => {
    if (type === "Document" && !status) status = response.status;
    else if (response.status >= 400) failedRequests.push(`${response.status} ${new URL(response.url).pathname.slice(0, 80)}`);
  }));
  browser.on("Network.loadingFailed", mine(({ errorText, canceled }) => { if (!canceled) failedRequests.push(errorText); }));
  browser.on("Runtime.exceptionThrown", mine(({ exceptionDetails }) => consoleErrors.push(String(exceptionDetails.exception?.description ?? exceptionDetails.text).split("\n")[0].slice(0, 160))));
  browser.on("Runtime.consoleAPICalled", mine(({ type, args }) => { if (type === "error") consoleErrors.push(String(args?.[0]?.value ?? args?.[0]?.description ?? "console error").slice(0, 160)); }));
  browser.on("Page.loadEventFired", mine(() => loaded()));
  try {
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Network.enable");
    if (previewOrigin) {
      browser.on("Fetch.requestPaused", mine(({ requestId, request }) => {
        const permitted = URL.canParse(request.url) && new URL(request.url).origin === previewOrigin && ["GET", "HEAD"].includes(request.method);
        const action = permitted ? { requestId } : { requestId, errorReason: "BlockedByClient" };
        void send(permitted ? "Fetch.continueRequest" : "Fetch.failRequest", action).catch(() => {});
      }));
      await send("Network.setBlockedURLs", { urls: ["file://*", "ws://*", "wss://*"] });
      await send("Network.setBypassServiceWorker", { bypass: true });
      await send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
    } else if (!allowLocal) await send("Network.setBlockedURLs", { urls: blocked });
    await send("Emulation.setDeviceMetricsOverride", { width: view.width, height: view.height, deviceScaleFactor: 1, mobile: view.mobile });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: view.scheme }] });
    const navigation = await send("Page.navigate", { url: address }, 30_000);
    if (navigation.errorText) throw new Error(`The page did not open: ${navigation.errorText}.`);
    await Promise.race([finished, delay(25_000)]);
    await send("Runtime.evaluate", { expression: "document.fonts ? document.fonts.ready.then(() => true) : true", awaitPromise: true, returnByValue: true }, 8000).catch(() => {});
    await delay(settleMs);
    const interactionChecks = actions.length ? await runPreviewActions(send, actions) : [];
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression: measureScript, returnByValue: true });
    if (exceptionDetails) throw new Error("The page could not be measured.");
    const shownHeight = Math.min(Math.ceil(result.value.pageHeight), view.tallest);
    const measures = measuresSchema.parse({ ...result.value, status, shownHeight, failedRequests: failedRequests.slice(0, 6), consoleErrors: consoleErrors.slice(0, 6) });
    const shot = await send("Page.captureScreenshot", {
      format: "jpeg", quality: 70, captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: view.width, height: Math.max(shownHeight, view.height), scale: 1 },
    }, 30_000);
    return { view, measures, jpeg: Buffer.from(shot.data, "base64"), interactionChecks };
  } finally {
    await send("Page.close", {}, 3000).catch(() => {});
  }
}
