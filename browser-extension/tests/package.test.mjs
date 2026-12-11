import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertFreshOutput } from "../scripts/package-safety.mjs";
import { FakeEvent, fakeChrome, enrollmentSender, tick } from "./fake-chrome.mjs";
import { BoundaryError } from "../src/protocol.js";

test("manifest has only local code and only the local transport and recovery permissions", async () => {
  const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions.toSorted(), ["alarms", "debugger", "nativeMessaging", "storage", "tabs"]);
  for (const key of ["host_permissions", "content_scripts", "externally_connectable", "web_accessible_resources", "optional_permissions"]) assert.equal(Object.hasOwn(manifest, key), false);
  assert.equal(manifest.incognito, "split");
  assert.equal(manifest.background.type, "module");
  assert.match(manifest.content_security_policy.extension_pages, /script-src 'self'/);
  assert.doesNotMatch(manifest.content_security_policy.extension_pages, /https:|unsafe-eval|unsafe-inline/);
});

test("controlled worker admits tab control only after host enrollment and restores its enabled transport on fresh worker startup", async () => {
  const chrome = fakeChrome({ saved: { familiar_browser_enabled_v1: true } });
  chrome.runtime.onMessage = new FakeEvent(); chrome.runtime.onStartup = new FakeEvent(); chrome.runtime.onInstalled = new FakeEvent();
  chrome.action = { onClicked: new FakeEvent() };
  const previous = globalThis.chrome; globalThis.chrome = chrome;
  try {
    await import(`../service-worker.js?test=${Date.now()}`); await tick();
    assert.equal(chrome.ports.length, 1);
    chrome.runtime.onStartup.emit(); await tick();
    assert.equal(chrome.ports.length, 1);
    const oldPort = chrome.ports[0];
    oldPort.receive({ type: "hello_ack", protocol: 1, host_instance: "a".repeat(64), state: "enrollment_required" });
    const create = { type: "command", protocol: 1, request_id: "production-create", binding_id: "c".repeat(64), epoch: 1, deadline_ms: 1000, deadline_at_monotonic_ms: performance.now() + 1000, command: { name: "create_tab", url: "https://example.com/", active: false } };
    oldPort.receive(create); await tick();
    assert.equal(oldPort.closed, true);
    assert.equal(chrome.calls.some(([name]) => name === "tabs_create"), false);
    const enrolling = new Promise((resolve) => chrome.runtime.onMessage.listeners[0]({ type: "enroll", challenge: "b".repeat(64) }, enrollmentSender(chrome, "b".repeat(64)), resolve));
    await tick(); const port = chrome.ports.at(-1);
    assert.notEqual(port, oldPort);
    port.receive({ type: "hello_ack", protocol: 1, host_instance: "a".repeat(64), state: "enrollment_required" });
    await enrolling;
    port.receive({ type: "enrolled", protocol: 1, binding_id: "c".repeat(64), epoch: 1 });
    port.receive(create);
    await tick();
    assert.equal(port.sent.at(-1).ok, true);
    assert.equal(port.sent.at(-1).value.id, 43);
    assert.equal(port.sent.at(-1).value.target_id, "target-43");
    assert.equal(chrome.calls.filter(([name]) => name === "tabs_create").length, 1);
    port.disconnect(); await tick();
    assert.equal(chrome.ports.length, 2);
  } finally { globalThis.chrome = previous; for (const port of chrome.ports) port.disconnect(); }
});

test("build rejects interrupted archive or receipt outputs without changing their bytes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "familiar-extension-package-"));
  try {
    await assertFreshOutput(directory);
    for (const name of ["familiar-browser-extension.zip", "build.json"]) {
      await writeFile(join(directory, name), "prior-build-bytes");
      await assert.rejects(assertFreshOutput(directory), /already contains a build artifact/);
      assert.equal(await readFile(join(directory, name), "utf8"), "prior-build-bytes");
      await rm(join(directory, name));
    }
    await mkdir(join(directory, "unpacked"));
    await assert.rejects(assertFreshOutput(directory), /already contains a build artifact/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("the production worker returns only allowlisted setup errors and redacts arbitrary exceptions", async () => {
  const marker = "private-marker https://private.example/#nonce";
  const cases = [
    { sender: "ui", expected: "ui_sender_denied" },
    { sender: "enroll", expected: "enrollment_sender_denied" },
    { targets: [], expected: "enrollment_target_unavailable" },
    { error: new Error(marker), expected: "connection_unavailable" },
    { error: new BoundaryError(marker), expected: "connection_unavailable" },
    { error: new Error("enrollment_sender_denied"), expected: "connection_unavailable" },
  ];
  for (const [index, fixture] of cases.entries()) {
    const chrome = fakeChrome();
    chrome.runtime.onMessage = new FakeEvent(); chrome.runtime.onStartup = new FakeEvent(); chrome.runtime.onInstalled = new FakeEvent();
    chrome.action = { onClicked: new FakeEvent() };
    const previous = globalThis.chrome; globalThis.chrome = chrome;
    try {
      await import(`../service-worker.js?setup-errors=${index}`); await tick();
      const send = (message, sender) => new Promise((resolve) => chrome.runtime.onMessage.listeners[0](message, sender, resolve));
      let reply;
      if (fixture.sender === "ui") reply = await send({ type: "connect" }, { id: "wrong", url: marker });
      else {
        const challenge = "b".repeat(64), sender = enrollmentSender(chrome, challenge);
        if (fixture.sender === "enroll") sender.id = "wrong";
        if (fixture.error) chrome.tabs.get = async () => { throw fixture.error; };
        if (fixture.targets) chrome.debugger.getTargets = async () => fixture.targets;
        const response = send({ type: "enroll", challenge }, sender);
        if (!fixture.sender) {
          await tick(); chrome.ports[0].receive({ type: "hello_ack", protocol: 1, host_instance: "a".repeat(64), state: "enrollment_required" });
        }
        reply = await response;
      }
      assert.deepEqual(reply, { ok: false, state: fixture.expected });
      assert.equal(JSON.stringify(reply).includes(marker), false);
      assert.equal(JSON.stringify(chrome.values).includes(marker), false);
      assert.equal(chrome.calls.some(([name]) => name === "tabs_create" || name === "debugger_send"), false);
    } finally { globalThis.chrome = previous; for (const port of chrome.ports) port.disconnect(); }
  }
});
