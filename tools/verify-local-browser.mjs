import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { HarnessOperationBlocked } from "../harness/broker.mjs";
import { browserAliases, createComputerUse } from "../harness/computer-use.mjs";
import { canUseConsole } from "../imessage/desktop-session.mjs";

const usage = "node tools/verify-local-browser.mjs --native --browser safari --target test-session [--preflight]";
const stopped = reason => ({ status: "blocked", reason, openedWindows: 0 });
const accountMarker = home => join(home, ".config", "iphone-agent", "browser-test-lab.json");

export async function readLabMarker(home, uid) {
  const file = await open(accountMarker(home), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    .catch(() => null);
  if (!file) return null;
  try {
    const info = await file.stat();
    if (!info.isFile() || info.uid !== uid || info.nlink !== 1 || (info.mode & 0o077) !== 0 ||
        info.size > 1024) return null;
    const bytes = Buffer.alloc(1025);
    const { bytesRead } = await file.read(bytes);
    if (bytesRead > 1024) return null;
    return JSON.parse(bytes.subarray(0, bytesRead).toString("utf8"));
  } catch {
    return null;
  } finally {
    await file.close();
  }
}

async function prepareLabHelper(directory) {
  const { verifyDesktopSetup } = await import("../main.mjs");
  return verifyDesktopSetup({ EA_DATA_DIR: directory });
}

async function qualifyBrowserLab(browser, {
  platform = process.platform,
  uid = process.geteuid?.(),
  home = homedir(),
  login = () => userInfo().username,
  marker = readLabMarker,
  consoleReady = canUseConsole,
  prepareHelper = prepareLabHelper,
  makeDesktop = createComputerUse,
} = {}) {
  if (!browserAliases.includes(browser)) return stopped("test_browser_unknown");
  if (platform !== "darwin") return stopped("native_test_requires_macos");
  if (!Number.isSafeInteger(uid) || uid <= 0) return stopped("lab_account_unavailable");
  const setup = await marker(home, uid);
  if (setup?.purpose !== "iphone-agent-browser-test" || setup.account !== login()) {
    return stopped("dedicated_lab_account_not_configured");
  }
  if (!await consoleReady({ uid })) return stopped("owner_console_unavailable");

  let desktop;
  try {
    const directory = join(home, ".cache", "iphone-agent", "browser-test");
    desktop = makeDesktop({ helperPath: await prepareHelper(directory) });
  } catch {
    return stopped("desktop_helper_unavailable");
  }
  const preflight = await desktop.preflight();
  if (preflight.status !== "ready") return stopped(preflight.reason);

  const operation = desktop.operations.find(entry => entry.name === "computer.inventory");
  const input = operation.schema.parse({ apps: [browser] });
  const context = {
    actor: { kind: "operator", id: "browser-test-preflight" },
    backend: "local",
    runId: randomUUID(),
    verifyAuthorization: async () => await consoleReady({ uid }),
  };
  let receipt;
  try {
    const binding = await operation.prepare(input, context);
    receipt = await operation.run(input, { ...context, binding, approval: "owner-approved" });
  } catch (error) {
    return stopped(error instanceof HarnessOperationBlocked ? error.message : "desktop_inventory_unavailable");
  }
  if (receipt.status !== "confirmed") return stopped(receipt.reason);
  const [app] = receipt.apps;
  if (!app.installed) return stopped("test_browser_not_installed");
  if (app.ambiguous) return stopped("app_identity_ambiguous");
  if (app.runningInSession) return stopped("test_browser_already_running");
  return {
    status: "ready", browser, openedWindows: 0, desktop,
    stillQualified: async () => {
      const current = await marker(home, uid);
      return current?.purpose === setup.purpose && current.account === setup.account &&
        await consoleReady({ uid });
    },
  };
}

export async function verifyBrowserPreflight(browser, deps) {
  const { desktop: _desktop, stillQualified: _verify, ...report } = await qualifyBrowserLab(browser, deps);
  return report;
}

async function cli() {
  const { values } = parseArgs({ options: {
    native: { type: "boolean" },
    preflight: { type: "boolean" },
    browser: { type: "string" },
    target: { type: "string" },
    help: { type: "boolean" },
  } });
  if (values.help) {
    console.log(usage);
    return;
  }
  if (!values.native || values.target !== "test-session" || !values.browser) {
    throw new Error(usage);
  }
  const ready = await qualifyBrowserLab(values.browser);
  let result;
  if (ready.status !== "ready" || values.preflight) {
    const { desktop: _desktop, stillQualified: _verify, ...report } = ready;
    result = report;
  } else {
    const abort = new AbortController();
    const stop = () => abort.abort();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    try {
      const { runNativeBrowserFixture } = await import("./browser-test-run.mjs");
      result = await runNativeBrowserFixture({ ...ready, signal: abort.signal });
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
    }
  }
  console.log(JSON.stringify(result));
  if (result.status === "blocked") process.exitCode = 2;
  if (result.status === "failed") process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  cli().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
