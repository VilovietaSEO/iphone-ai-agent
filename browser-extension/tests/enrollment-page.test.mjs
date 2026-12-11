import test from "node:test";
import assert from "node:assert/strict";
import { BrowserConnection } from "../src/connection.js";
import { fakeChrome } from "./fake-chrome.mjs";

test("the production #connect document sends only connect then clears its fixed fragment", async () => {
  const chrome = fakeChrome(), connection = new BrowserConnection(chrome), messages = [];
  const location = { hash: "#connect" };
  const nodes = new Map();
  const document = { getElementById(id) { if (!nodes.has(id)) nodes.set(id, { addEventListener() {}, setAttribute() {} }); return nodes.get(id); } };
  const history = { replaceState(_state, _unused, url) { assert.equal(url, "enroll.html"); location.hash = ""; } };
  chrome.runtime.sendMessage = async (message) => {
    messages.push(structuredClone(message));
    const sender = { id: chrome.runtime.id, url: `chrome-extension://${chrome.runtime.id}/enroll.html${location.hash}`, tab: { id: 42, incognito: false } };
    return { ok: true, ...await connection.handleUI(message, sender) };
  };
  const globals = { chrome, document, location, history, setInterval() {} }, previous = {};
  for (const [key, value] of Object.entries(globals)) { previous[key] = globalThis[key]; globalThis[key] = value; }
  try {
    await import(`../enrollment.js?bootstrap-test=${Date.now()}`);
    assert.deepEqual(messages, [{ type: "connect" }]);
    assert.equal(location.hash, "");
    assert.equal(nodes.get("status").textContent, "Connecting to Familiar on this Mac…");
    assert.deepEqual(chrome.ports[0].sent.map((message) => message.type), ["hello"]);
    assert.equal(connection.binding, null);
  } finally {
    connection.fence("disconnected");
    for (const key of Object.keys(globals)) globalThis[key] = previous[key];
  }
});

test("the production setup page renders fixed diagnostic categories without raw error or page content", async () => {
  const marker = "private-marker https://private.example/#nonce";
  const cases = [
    ["handshake_timed_out", /did not finish connecting in time/],
    ["host_start_failed", /could not start/],
    ["host_name_invalid", /rejected the helper registration/],
    ["host_exited", /Reconnecting/],
    ["host_not_found", /could not find/],
    ["host_access_forbidden", /denied this extension access/],
    ["host_communication_failed", /could not communicate/],
    ["ui_sender_denied", /setup page could not be verified/],
    ["enrollment_sender_denied", /confirmation page could not be verified/],
    ["enrollment_target_unavailable", /could not identify this setup tab/],
    [marker, /^Connection unavailable\./],
    ["__proto__", /^Connection unavailable\./],
  ];
  for (const [index, [state, expected]] of cases.entries()) {
    const nodes = new Map();
    const document = { getElementById(id) { if (!nodes.has(id)) nodes.set(id, { addEventListener() {}, setAttribute() {} }); return nodes.get(id); } };
    const globals = {
      chrome: { runtime: { async sendMessage() { return { ok: false, state, raw_error: marker, url: marker }; } } },
      document, location: { hash: "" }, history: { replaceState() {} }, setInterval() {},
    }, previous = {};
    for (const [key, value] of Object.entries(globals)) { previous[key] = globalThis[key]; globalThis[key] = value; }
    try {
      await import(`../enrollment.js?setup-copy=${index}`);
      assert.match(nodes.get("status").textContent, expected);
      assert.equal([...nodes.values()].some((node) => String(node.textContent).includes(marker)), false);
      assert.equal(nodes.get("connect").disabled, false);
      assert.equal(nodes.get("disconnect").disabled, true);
    } finally { for (const key of Object.keys(globals)) globalThis[key] = previous[key]; }
  }
});
