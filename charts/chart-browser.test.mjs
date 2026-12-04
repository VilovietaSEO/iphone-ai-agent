import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { chartHtml, chartSchema } from "./chart.mjs";

const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function launchChrome(executable, profile) {
  const chrome = spawn(executable, [
    "--headless",
    "--remote-debugging-pipe",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--no-first-run",
    "--no-default-browser-check",
    "--host-resolver-rules=MAP * ~NOTFOUND",
    "--window-size=1000,900",
    `--user-data-dir=${profile}`,
    "about:blank",
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const input = chrome.stdio[3];
  const output = chrome.stdio[4];
  const pending = new Map();
  const pageErrors = [];
  let nextId = 0;
  let disconnected;

  function disconnect(error) {
    disconnected ??= error;
    for (const finish of pending.values()) finish(error);
  }

  const exited = new Promise(resolve => {
    chrome.once("error", error => {
      disconnect(error);
      resolve(true);
    });
    chrome.once("exit", (code, signal) => {
      disconnect(new Error(`Chrome exited (${signal ?? code})`));
      resolve(true);
    });
  });
  input.on("error", disconnect);
  output.on("error", disconnect);
  output.once("end", () => disconnect(new Error("Chrome DevTools pipe closed")));

  let buffer = "";
  output.setEncoding("utf8").on("data", chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\0")) !== -1) {
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      try {
        const { id, error, result, method, params } = JSON.parse(frame);
        if (method === "Runtime.exceptionThrown") {
          const details = params.exceptionDetails;
          pageErrors.push(details.exception?.description ?? details.text);
        }
        pending.get(id)?.(error && new Error(error.message), result);
      } catch (error) {
        disconnect(error);
      }
    }
  });

  function send(method, params = {}, sessionId) {
    if (disconnected) return Promise.reject(disconnected);
    const id = ++nextId;
    const responseTimeoutMs = method === "Browser.getVersion" ? 12_000 : 4_000;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Chrome did not respond to ${method}`));
      }, responseTimeoutMs);
      pending.set(id, (error, result) => {
        clearTimeout(timer);
        pending.delete(id);
        if (error) reject(new Error(`${method}: ${error.message}`, { cause: error }));
        else resolve(result);
      });
      input.write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  }

  async function close() {
    try {
      await Promise.race([send("Browser.close"), exited, delay(1000, undefined, { ref: false })]);
    } catch {
      // The pipe may close before Chrome sends its reply.
    }
    try {
      if (await Promise.race([exited, delay(1000, false, { ref: false })])) return;
      chrome.kill("SIGKILL");
      assert.ok(await Promise.race([exited, delay(2000, false)]), "Chrome did not exit after SIGKILL");
    } finally {
      input.destroy();
      output.destroy();
    }
  }

  return { send, close, pageErrors };
}

async function waitFor(check, description) {
  const deadline = performance.now() + 5000;
  do {
    const result = await check();
    if (result) return result;
    await delay(50);
  } while (performance.now() < deadline);
  assert.fail(`Timed out waiting for ${description}`);
}

test("the generated chart renders, shows a pointer inspection and downloads a PNG in Chrome", { timeout: 45000 }, async t => {
  const explicitChrome = process.env.AA_TEST_CHROME;
  const executable = explicitChrome ?? macChrome;
  try {
    await access(executable, constants.X_OK);
  } catch (error) {
    if (explicitChrome !== undefined) {
      throw new Error(`AA_TEST_CHROME is not executable: ${executable}`, { cause: error });
    }
    t.skip("Infrastructure: Chrome unavailable. Set AA_TEST_CHROME to an installed executable.");
    return;
  }

  const data = chartSchema.parse({
    title: "Monthly hours",
    subtitle: "Synthetic values for January and February",
    type: "bar",
    unit: "hours",
    sourceLabel: "Synthetic fixture",
    source: "https://example.invalid/chart",
    values: [{ label: "January", value: 4 }, { label: "February", value: 8 }],
  });
  const root = await mkdtemp(join(tmpdir(), "aa-chart-"));
  const downloadPath = join(root, "downloads");
  const file = join(root, "chart.html");
  let browser;
  try {
    await mkdir(downloadPath);
    await writeFile(file, chartHtml(data));
    browser = launchChrome(executable, join(root, "profile"));

    await browser.send("Browser.getVersion");
    const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
    const send = (method, params) => browser.send(method, params, sessionId);
    async function evaluate(expression) {
      const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, returnByValue: true });
      assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description ?? exceptionDetails?.text);
      return result.value;
    }

    await send("Runtime.enable");
    await send("Network.enable");
    await send("Network.setBlockedURLs", { urls: ["http://*", "https://*"] });
    await browser.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath });

    const url = pathToFileURL(file).href;
    const navigation = await send("Page.navigate", { url });
    assert.equal(navigation.errorText, undefined);
    await waitFor(async () => {
      assert.deepEqual(browser.pageErrors, [], "The chart threw a page error");
      return evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === "complete"`);
    }, "the local chart document to load");
    assert.equal(await evaluate("document.title"), data.title);

    const plot = await evaluate(`(() => {
      const canvas = document.querySelector("#chart");
      const box = canvas.getBoundingClientRect();
      // Sample inside the lower half of the first bar in the two-row fixture.
      const x = box.left + box.width * 0.3;
      const y = box.top + box.height * 0.65;
      const pixel = canvas.getContext("2d").getImageData(
        Math.floor(canvas.width * 0.3), Math.floor(canvas.height * 0.65), 1, 1
      ).data;
      return { x, y, hitsCanvas: document.elementFromPoint(x, y) === canvas, pixel: Array.from(pixel) };
    })()`);
    assert.ok(plot.hitsCanvas, "The chart canvas is visible at the inspection point");
    const [red, green, blue, alpha] = plot.pixel;
    assert.equal(alpha, 255, "The chart drew an opaque pixel inside the first bar");
    assert.ok(red < 250 || green < 250 || blue < 250, "The first bar differs from the white canvas background");
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: plot.x, y: plot.y });
    const inspection = await waitFor(() => evaluate(`(() => {
      const detail = document.querySelector("#detail");
      return detail.checkVisibility({ visibilityProperty: true }) && detail.innerText;
    })()`), "the visible pointer inspection");
    assert.equal(inspection, "January — 4 hours");

    const button = await evaluate(`(() => {
      const button = document.querySelector("#download");
      button.scrollIntoView({ block: "center" });
      const box = button.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      return { x, y, hitsButton: document.elementFromPoint(x, y) === button };
    })()`);
    assert.ok(button.hitsButton, "The Download control is visible");
    const { x, y } = button;
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });

    const png = await waitFor(async () => {
      assert.deepEqual(browser.pageErrors, [], "The chart threw a page error");
      try {
        return await readFile(join(downloadPath, "aa-data-visualization.png"));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return undefined;
      }
    }, "aa-data-visualization.png to finish downloading");
    assert.ok(png.length > pngSignature.length, "The downloaded PNG has content");
    assert.deepEqual(png.subarray(0, pngSignature.length), pngSignature);
    assert.deepEqual(browser.pageErrors, [], "The chart threw a page error");
  } finally {
    try {
      await browser?.close();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});
