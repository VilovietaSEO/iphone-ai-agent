import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createComputerUse } from "../harness/computer-use.mjs";
import { startBrowserTestFixture } from "./browser-test-fixture.mjs";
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
