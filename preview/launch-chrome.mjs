import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

export const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export async function findChrome(executable = macChrome) {
  try { await access(executable, constants.X_OK); return executable; } catch { return null; }
}

export function launchChrome({ executable, profile, previewNetwork }) {
  const browserNetwork = previewNetwork ? [
    `--proxy-server=${previewNetwork.proxy}`, `--proxy-bypass-list=<-loopback>;${previewNetwork.origin}`,
    "--disable-quic", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
  ] : [];
  const chrome = spawn(executable, [
    "--headless", "--remote-debugging-pipe", "--disable-background-networking", "--disable-component-update",
    "--disable-sync", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", ...browserNetwork,
    `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const [, , , input, output] = chrome.stdio;
  const waiting = new Map();
  const listening = new Map();
  let broken;
  let sequence = 0;
  let buffer = "";

  const fail = error => {
    broken ??= error;
    for (const settle of waiting.values()) settle(error);
  };
  const exited = new Promise(resolve => {
    chrome.once("error", error => { fail(error); resolve(true); });
    chrome.once("exit", () => { fail(new Error("Chrome exited.")); resolve(true); });
  });
  input.on("error", fail);
  output.on("error", fail);
  output.setEncoding("utf8").on("data", chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\0")) !== -1) {
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      try {
        const message = JSON.parse(frame);
        if (message.id) waiting.get(message.id)?.(message.error && new Error(message.error.message), message.result);
        else for (const handler of listening.get(message.method) ?? []) handler(message.params ?? {}, message.sessionId);
      } catch (error) { fail(error); }
    }
  });

  function send(method, params = {}, sessionId, limitMs = 15_000) {
    if (broken) return Promise.reject(broken);
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error(`Chrome did not answer ${method}.`)); }, limitMs);
      waiting.set(id, (error, result) => {
        clearTimeout(timer);
        waiting.delete(id);
        if (error) reject(error); else resolve(result);
      });
      input.write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  }
  function on(method, handler) {
    listening.set(method, [...(listening.get(method) ?? []), handler]);
  }
  async function close() {
    try { await Promise.race([send("Browser.close", {}, undefined, 2000), exited, delay(1000, undefined, { ref: false })]); } catch {}
    if (!await Promise.race([exited, delay(1000, false, { ref: false })])) chrome.kill("SIGKILL");
    input.destroy();
    output.destroy();
  }
  return { send, on, close };
}
