import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { browserBundle } from "../harness/computer-use.mjs";

import { compileMacSwiftHelper } from "../harness/swift-helper-build.mjs";

async function bounded(result, ms) {
  const timer = new AbortController();
  try {
    return await Promise.race([
      result,
      delay(ms, { status: "unknown", reason: "test_browser_lifecycle_timeout" }, { signal: timer.signal }),
    ]);
  } finally {
    timer.abort();
  }
}

export function ownBrowserProcess(child) {
  let firstResolve;
  const first = new Promise(resolve => { firstResolve = resolve; });
  let last;
  const lines = createInterface({ input: child.stdout });
  lines.on("line", line => {
    try {
      if (line.length > 512) throw new Error();
      last = JSON.parse(line);
    } catch {
      last = { status: "unknown", reason: "test_browser_protocol_failed" };
    }
    firstResolve(last);
  });
  const finished = new Promise(resolve => {
    child.once("error", () => {
      last = { status: "blocked", reason: "test_browser_helper_unavailable" };
    });
    child.once("close", code => {
      const result = code === 0 && last ? last : { status: "unknown", reason: "test_browser_helper_exit" };
      firstResolve(result);
      resolve(result);
    });
  });
  child.stdin.on("error", () => {});
  let closing;
  return {
    ready: () => bounded(first, 15_000),
    close() {
      closing ??= (async () => {
        child.stdin.end();
        const result = await bounded(finished, 12_000);
        if (result.reason === "test_browser_lifecycle_timeout") {
          lines.close();
          child.stdout.destroy();
          child.unref();
        }
        return result;
      })();
      return closing;
    },
  };
}

export async function prepareFixtureWindow() {
  const directory = await mkdtemp(join(tmpdir(), "iphone-agent-browser-window-"));
  const path = join(directory, "browser-test-window");
  const source = fileURLToPath(new URL("./browser-test-window.swift", import.meta.url));
  try {
    await compileMacSwiftHelper(source, path);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  return {
    start(browser, url) {
      const child = spawn(path, [browserBundle(browser), url], {
        detached: true, stdio: ["pipe", "pipe", "ignore"], env: {},
      });
      return ownBrowserProcess(child);
    },
    dispose: () => rm(directory, { recursive: true, force: true }),
  };
}
