import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createComputerUse } from "../harness/computer-use.mjs";
import { startBrowserTestFixture } from "./browser-test-fixture.mjs";
import { runNativeBrowserFixture } from "./browser-test-run.mjs";
import { ownBrowserProcess } from "./browser-test-window.mjs";
import { readLabMarker, verifyBrowserPreflight } from "./verify-local-browser.mjs";

const lab = { account: "fixture-lab", purpose: "iphone-agent-browser-test" };

test("the native browser preflight checks only the designated laboratory", async () => {
  const calls = [];
  let marker = null;
  let active = false;
  let ax = true;
  let installed = true;
  let running = false;
  let ambiguous = false;
  const deps = {
    platform: "darwin", uid: 502, home: "/fixture", login: () => lab.account,
    marker: async () => marker,
    consoleReady: async () => active,
    prepareHelper: async directory => {
      assert.equal(directory, "/fixture/.cache/iphone-agent/browser-test");
      calls.push("helper setup");
      return "/fixture/helper";
    },
    makeDesktop: () => createComputerUse({
      effectiveUid: () => 502,
      checkConsole: async () => active,
      helper: async ({ operation }) => {
        calls.push(operation);
        if (operation === "status") return { status: "confirmed", value: { epoch: "lab", ax, capture: false } };
        assert.equal(operation, "inventory", "Preflight must never open or navigate");
        return { status: "confirmed", value: [{
          bundle: "com.apple.Safari", installed, runningInSession: running, ambiguous,
          usableInSession: false, frontmost: false, process: null,
        }] };
      },
    }),
  };
  async function blocked(reason, override = {}) {
    assert.deepEqual(await verifyBrowserPreflight("safari", { ...deps, ...override }),
      { status: "blocked", reason, openedWindows: 0 });
  }
  await blocked("native_test_requires_macos", { platform: "linux" });
  await blocked("lab_account_unavailable", { uid: 0 });
  await blocked("dedicated_lab_account_not_configured");
  marker = { ...lab, account: "different-user" };
  await blocked("dedicated_lab_account_not_configured");
  marker = lab;
  await blocked("owner_console_unavailable");
  assert.deepEqual(calls, []);

  active = true;
  ax = false;
  await blocked("accessibility_required");
  assert.deepEqual(calls, ["helper setup", "status"]);
  ax = true;
  installed = false;
  await blocked("test_browser_not_installed");
  installed = true;
  ambiguous = true;
  await blocked("app_identity_ambiguous");
  ambiguous = false;
  running = true;
  await blocked("test_browser_already_running");
  running = false;
  assert.deepEqual(await verifyBrowserPreflight("safari", deps),
    { status: "ready", browser: "safari", openedWindows: 0 });
  assert.equal(calls.filter(call => call === "inventory").length, 4);
});

test("the laboratory marker must be a bounded owner-only regular file", async t => {
  const home = await mkdtemp(join(tmpdir(), "iphone-browser-lab-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const directory = join(home, ".config", "iphone-agent");
  const path = join(directory, "browser-test-lab.json");
  const owner = process.getuid();
  await mkdir(directory, { recursive: true });
  await writeFile(path, JSON.stringify(lab), { mode: 0o600 });
  assert.deepEqual(await readLabMarker(home, owner), lab);
  assert.equal(await readLabMarker(home, owner + 1), null);
  await chmod(path, 0o644);
  assert.equal(await readLabMarker(home, owner), null);
  await chmod(path, 0o600);
  await writeFile(path, " ".repeat(1025));
  assert.equal(await readLabMarker(home, owner), null);
  await rm(path);
  await writeFile(join(directory, "other.json"), JSON.stringify(lab), { mode: 0o600 });
  await symlink("other.json", path);
  assert.equal(await readLabMarker(home, owner), null);
});

test("the loopback fixture rejects repeats and records each case independently", async t => {
  const fixture = await startBrowserTestFixture();
  t.after(() => fixture.close());
  for (const item of fixture.cases) {
    const resource = new URL(item.url);
    assert.equal(resource.hostname, "127.0.0.1");
    const form = await fetch(resource);
    assert.equal(form.status, 200);
    assert.ok((await form.text()).includes(`<title>${item.formTitle}</title>`));
    const action = `${item.url}/submit`;
    const submit = body => fetch(action, { method: "POST", body: new URLSearchParams({ receipt: body }) });
    assert.equal((await submit("wrong")).status, 400);
    const result = await submit(resource.pathname.slice(1));
    assert.equal(result.status, 200);
    const page = await result.text();
    assert.ok(page.includes(`<h1>${item.expectedTitle}</h1>`));
    assert.equal(page.includes(`<title>${item.expectedTitle}</title>`), item.name === "match");
    assert.equal((await submit(resource.pathname.slice(1))).status, 409);
  }
  assert.deepEqual(fixture.receipts(), [
    { name: "match", attempts: 2, accepted: 1 },
    { name: "mismatch", attempts: 2, accepted: 1 },
  ]);
  await fixture.close();
  await assert.rejects(fetch(fixture.cases[0].url), { name: "TypeError" });
});

test("the browser lifecycle waits for the owned child to report closure on stdin EOF", async () => {
  const child = spawn(process.execPath, ["-e", `
    console.log(JSON.stringify({status:"launched"}));
    process.stdin.resume();
    process.stdin.on("end", () => console.log(JSON.stringify({status:"closed"})));
  `], { stdio: ["pipe", "pipe", "ignore"] });
  const window = ownBrowserProcess(child);
  assert.deepEqual(await window.ready(), { status: "launched" });
  assert.deepEqual(await window.close(), { status: "closed" });
  assert.deepEqual(await window.close(), { status: "closed" });
});

test("the browser smoke reuses one window and reports cleanup on failure and success", async () => {
  for (const scenario of ["pass", "two-windows", "wrong-result", "uncertain-cleanup", "revoked", "replaced-process"]) {
    const counts = { opened: 0, closed: 0, disposed: 0, skillClosed: 0 };
    let fixture, page = 0;
    let mode = "form";
    const calls = [];
    const desktop = {
      operations: ["windows", "observe", "open", "press"].map(value => ({
        name: `computer.${value}`,
        schema: { parse: input => input },
        prepare: async () => ({
          target: value === "windows" || value === "open" ? null : { window: 7, pid: 8, started: 9 },
          appProcess: { pid: scenario === "replaced-process" ? 88 : 8, started: 9 },
        }),
        run: async () => {
          calls.push(value);
          if (value === "windows") return { status: "confirmed",
            windows: scenario === "two-windows" ? [{ window: "one" }, { window: "two" }] : [{ window: "one" }] };
          if (value === "observe") return { status: "confirmed", observation: "recent", pageAccessibilityExposed: true,
            controls: mode === "form" ? [{ title: fixture.cases[page].formTitle }]
              : [{ title: fixture.cases[page].expectedTitle }, {
                role: "AXLink", label: "Continue to case two", path: [0], press: true,
              }] };
          if (value === "press") {
            page = 1;
            mode = "form";
          }
          return { status: "confirmed" };
        },
      })),
    };
    const result = await runNativeBrowserFixture({
      browser: "safari", desktop, stillQualified: async () => scenario !== "revoked",
    }, {
      fixtureFactory: async () => {
        fixture = await startBrowserTestFixture();
        return fixture;
      },
      windowFactory: async () => ({
        start() {
          counts.opened += 1;
          return {
            ready: async () => ({ status: "launched" }),
            close: async () => {
              counts.closed += 1;
              return { status: scenario === "uncertain-cleanup" ? "unknown" : "closed" };
            },
          };
        },
        dispose: async () => { counts.disposed += 1; },
      }),
      skillFactory: async () => ({
        revision: "fixture-revision",
        async run(args, _tools, dispatch) {
          const open = await dispatch({ name: "computer.open", args: { app: "safari" }, sequence: 1 });
          if (!open.ok) return { summary: "The browser could not be opened." };
          const uri = new URL(fixture.cases[page].url);
          const submission = await fetch(`${uri.href}/submit`, {
            method: "POST", body: new URLSearchParams({ receipt: uri.pathname.slice(1) }),
          });
          assert.equal(submission.status, 200);
          const before = page;
          await dispatch({ name: "computer.press", args: { window: "one" }, sequence: 2 });
          page = before;
          mode = "result";
          return { summary: page === 0 || scenario === "wrong-result"
            ? "Fresh page text:\nFixture submission recorded." : "The selected browser window did not show the expected result page." };
        },
        close: async () => { counts.skillClosed += 1; },
      }),
    });
    const expectedStatus = scenario === "pass" ? "passed" : "failed";
    assert.equal(result.status, expectedStatus, scenario);
    assert.equal(result.openedWindows, scenario === "two-windows" ? 2 : scenario === "revoked" ? 0 : 1);
    assert.equal(result.cleanupConfirmed, scenario !== "uncertain-cleanup");
    if (scenario === "replaced-process") {
      assert.equal(result.reason, "test_browser_process_changed");
      assert.equal(calls.includes("open"), false);
    }
    assert.deepEqual(counts, {
      opened: scenario === "revoked" ? 0 : 1,
      closed: scenario === "revoked" ? 0 : 1,
      disposed: scenario === "uncertain-cleanup" ? 0 : 1, skillClosed: 1,
    }, scenario);
    await assert.rejects(fetch(fixture.cases[0].url), { name: "TypeError" });
  }
});
