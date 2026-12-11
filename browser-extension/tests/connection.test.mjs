import test from "node:test";
import assert from "node:assert/strict";
import { BrowserConnection } from "../src/connection.js";
import { MAX_MESSAGE_BYTES, MAX_NATIVE_REPLY_BYTES, messageSize, validateHostMessage } from "../src/protocol.js";
import { fakeChrome, enrollmentSender, uiSender, tick } from "./fake-chrome.mjs";

const HOST = "a".repeat(64), CHALLENGE = "b".repeat(64), BINDING = "c".repeat(64);
const ACK = { type: "hello_ack", protocol: 1, host_instance: HOST, state: "enrollment_required" };

test("browser-global timers retain their receiver through hello, enrollment and disconnect", async (t) => {
  const schedule = globalThis.setTimeout;
  const cancel = globalThis.clearTimeout;
  let scheduled = 0, canceled = 0;
  t.mock.method(globalThis, "setTimeout", function (...args) {
    if (this !== globalThis) throw new TypeError("Illegal invocation");
    scheduled++;
    return Reflect.apply(schedule, globalThis, args);
  });
  t.mock.method(globalThis, "clearTimeout", function (...args) {
    if (this !== globalThis) throw new TypeError("Illegal invocation");
    canceled++;
    return Reflect.apply(cancel, globalThis, args);
  });
  const { connection, port } = await connected();
  assert.equal(connection.state, "connected");
  assert.ok(scheduled >= 2);
  connection.fence("disconnected");
  assert.equal(port.closed, true);
  assert.equal(connection.state, "disconnected");
  assert.ok(canceled >= 2);
});
function command(name, extra = {}, fields = {}) {
  return { type: "command", protocol: 1, request_id: "request-1", binding_id: BINDING, epoch: 1, deadline_ms: 1000, deadline_at_monotonic_ms: performance.now() + 1000, command: { name, ...extra }, ...fields };
}
async function connected(options = {}) {
  const chrome = fakeChrome(options);
  const connection = new BrowserConnection(chrome, { layer2: options.layer2 === true });
  await connection.connect();
  const port = chrome.ports.at(-1);
  port.receive(ACK);
  await connection.handleUI({ type: "enroll", challenge: CHALLENGE }, enrollmentSender(chrome, CHALLENGE));
  port.receive({ type: "enrolled", protocol: 1, binding_id: BINDING, epoch: 1 });
  chrome.tabValues.get(42).url = "https://example.com/";
  return { chrome, connection, port };
}

test("first connection sends only a persisted profile-local hello; native host is exact", async () => {
  const chrome = fakeChrome();
  const connection = new BrowserConnection(chrome);
  await connection.connect();
  assert.deepEqual(chrome.calls.find(([name]) => name === "connectNative"), ["connectNative", "app.tryfamiliar.browser"]);
  const hello = chrome.ports[0].sent[0];
  assert.match(hello.extension_instance, /^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(hello).sort(), ["extension_instance", "monotonic_ms", "protocol", "supports_reconnect", "type"]);
  assert.ok(Number.isFinite(hello.monotonic_ms) && hello.monotonic_ms >= 0);
  assert.equal(chrome.values.familiar_browser_installation_v1, hello.extension_instance);
  assert.equal(chrome.calls.some(([name]) => name.startsWith("tabs_") || name.startsWith("debugger_")), false);
  connection.fence("disconnected");
});

test("tab creation waits for committed metadata and target mapping without creating again", async () => {
  const { chrome, connection, port } = await connected({ layer2: true });
  const create = chrome.tabs.create;
  chrome.tabs.create = async (args) => {
    const tab = await create(args);
    chrome.tabValues.set(tab.id, { ...tab, url: "", pendingUrl: args.url });
    return { ...tab, url: "", pendingUrl: args.url };
  };
  const get = chrome.tabs.get;
  let reads = 0;
  chrome.tabs.get = async (id) => {
    if (id === 43 && ++reads >= 2) chrome.tabValues.get(id).url = "about:blank";
    return await get(id);
  };
  port.receive(command("create_tab", { url: "about:blank", active: false }));
  await connection.queue;
  const reply = port.sent.find((value) => value.type === "result");
  assert.equal(reply.ok, true);
  assert.equal(reply.value.id, 43);
  assert.equal(reply.value.url, "about:blank");
  assert.equal(reply.value.target_id, "target-43");
  assert.equal(chrome.calls.filter(([name]) => name === "tabs_create").length, 1);
  connection.fence("disconnected");
});

test("only an exact owner-launched nonprivate enroll document may forward the challenge", async () => {
  for (const mutate of [
    (sender) => { sender.id = "wrong-extension"; },
    (sender) => { sender.url = `https://example.com/#${CHALLENGE}`; },
    (sender) => { sender.url = sender.url.replace("enroll.html", "enroll.html?forged=1"); },
    (sender) => { sender.url = sender.url.replace(CHALLENGE, "d".repeat(64)); },
    (sender) => { delete sender.tab; },
    (sender) => { sender.tab.incognito = true; },
  ]) {
    const chrome = fakeChrome();
    const connection = new BrowserConnection(chrome);
    const sender = enrollmentSender(chrome, CHALLENGE); mutate(sender);
    await assert.rejects(connection.handleUI({ type: "enroll", challenge: CHALLENGE }, sender));
    assert.equal(chrome.ports.length, 0);
  }
  const { chrome, connection, port } = await connected();
  assert.deepEqual(port.sent[1], { type: "enroll", protocol: 1, extension_instance: connection.instance, challenge: CHALLENGE, tab_id: 42, target_id: "target-42" });
  assert.equal(connection.state, "connected");
  assert.equal(Object.values(chrome.values).includes(CHALLENGE), false);
  connection.fence("disconnected");
});

test("enrollment cannot arrive before hello acknowledgment or be granted unsolicited", async () => {
  const chrome = fakeChrome();
  const connection = new BrowserConnection(chrome);
  await connection.connect();
  const pending = connection.handleUI({ type: "enroll", challenge: CHALLENGE }, enrollmentSender(chrome, CHALLENGE));
  await tick();
  assert.equal(chrome.ports[0].sent.length, 1);
  chrome.ports[0].receive(ACK);
  await pending;
  assert.equal(chrome.ports[0].sent[1].type, "enroll");
  connection.fence("disconnected");
  const other = new BrowserConnection(fakeChrome());
  await other.connect();
  other.chrome.ports[0].receive({ type: "enrolled", protocol: 1, binding_id: BINDING, epoch: 1 });
  assert.equal(other.state, "protocol_denied");
});

test("commands before enrollment, wrong binding and wrong epoch issue no page access", async () => {
  const unboundChrome = fakeChrome(), unbound = new BrowserConnection(unboundChrome);
  await unbound.connect(); unboundChrome.ports[0].receive(ACK); unboundChrome.ports[0].receive(command("get_tabs"));
  assert.equal(unbound.state, "binding_denied");
  for (const fields of [{ binding_id: "d".repeat(64) }, { epoch: 2 }]) {
    const { chrome, connection, port } = await connected();
    port.receive(command("get_tabs", {}, fields)); await connection.queue;
    assert.equal(connection.state, "binding_denied");
    assert.equal(chrome.calls.some(([name]) => name === "tabs_query"), false);
  }
});

test("unknown version, message, command, fields, methods and invalid deadlines close the port", async () => {
  const invalid = [
    { ...ACK, protocol: 2 }, { type: "arbitrary", protocol: 1 }, { ...ACK, extra: true },
    command("execute_js", { expression: "not admitted" }), command("get_tabs", { extra: true }),
    command("debugger", { tab_id: 42, method: "Network.getAllCookies", params: {} }),
    command("get_tabs", {}, { deadline_ms: 0 }), command("get_tabs", {}, { deadline_ms: 30_001 }),
    command("get_tabs", {}, { deadline_at_monotonic_ms: -1 }), command("get_tabs", {}, { deadline_at_monotonic_ms: Infinity }),
    command("get_tabs", {}, { request_id: "" }),
  ];
  for (const value of invalid) {
    const { chrome, connection, port } = await connected();
    port.receive(value); await connection.queue;
    assert.equal(port.closed, true);
    assert.equal(connection.state, "protocol_denied");
    assert.equal(chrome.calls.some(([name]) => name === "tabs_query" || name === "debugger_send"), false);
  }
});

test("native JSON size limits count UTF-8 bytes and have separate directions", () => {
  assert.throws(() => validateHostMessage({ ...ACK, state: "é".repeat(MAX_MESSAGE_BYTES / 2) }), /message_too_large/);
  assert.throws(() => messageSize({ value: "a".repeat(MAX_MESSAGE_BYTES) }), /message_too_large/);
  assert.doesNotThrow(() => messageSize({ value: "a".repeat(2 * MAX_MESSAGE_BYTES) }, MAX_NATIVE_REPLY_BYTES));
  assert.throws(() => messageSize({ value: "a".repeat(MAX_NATIVE_REPLY_BYTES) }, MAX_NATIVE_REPLY_BYTES), /message_too_large/);
  const cycle = {}; cycle.self = cycle; assert.throws(() => messageSize(cycle), /invalid_message/);
});

test("bound Layer 1 metadata excludes private/restricted tabs and joins the actual target ID", async () => {
  const { chrome, connection, port } = await connected();
  chrome.tabValues.set(45, { id: 45, url: "https://private.example/", incognito: true });
  chrome.tabValues.set(46, { id: 46, url: "chrome://settings/", incognito: false });
  chrome.tabValues.set(47, { id: 47, url: "file:///private/document", incognito: false });
  chrome.tabValues.set(48, { id: 48, url: "https://user:secret@example.com/", incognito: false });
  chrome.debugger.getTargets = async () => [{ id: "real-chrome-target", tabId: 42, type: "page" }, { id: "wrong-tab", tabId: 999, type: "page" }];
  port.receive(command("get_tabs")); await connection.queue;
  const result = port.sent.at(-1);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, [{ id: 42, windowId: 1, url: "https://example.com/", title: "Example", active: false, incognito: false, target_id: "real-chrome-target" }]);
  connection.fence("disconnected");
});

test("missing Chrome target mapping stays missing instead of inventing an identity", async () => {
  const { chrome, connection, port } = await connected();
  chrome.debugger.getTargets = async () => [{ id: "worker", tabId: 42, type: "worker" }];
  port.receive(command("get_tabs")); await connection.queue;
  assert.equal(Object.hasOwn(port.sent.at(-1).value[0], "target_id"), false);
  connection.fence("disconnected");
});

test("Layer 2 is disabled by default, including valid typed tab actions", async () => {
  const { chrome, connection, port } = await connected();
  port.receive(command("create_tab", { url: "https://example.com/", active: false })); await connection.queue;
  assert.equal(port.sent.at(-1).error, "layer2_unavailable");
  assert.equal(chrome.calls.some(([name]) => name === "tabs_create"), false);
  await assert.rejects(connection.handleUI({ type: "debugger", method: "Runtime.evaluate", params: {} }, uiSender(chrome)));
  assert.equal(chrome.calls.some(([name]) => name === "debugger_send"), false);
  connection.fence("disconnected");
});

test("an in-flight duplicate original request executes its mutation once", async () => {
  const { chrome, connection, port } = await connected({ layer2: true });
  let release;
  chrome.tabs.update = async (...args) => { chrome.calls.push(["tabs_update", ...args]); await new Promise((resolve) => { release = resolve; }); };
  const request = command("activate_tab", { tab_id: 42 });
  port.receive(request); await tick(); port.receive(request); release(); await connection.queue;
  port.receive(request); await connection.queue;
  assert.equal(chrome.calls.filter(([name]) => name === "tabs_update").length, 1);
  assert.equal(port.sent.filter((value) => value.type === "result").length, 1);
  connection.fence("disconnected");
});

test("disconnect fences delayed commands, detaches existing debuggees and never replays", async () => {
  const { chrome, connection, port } = await connected({ layer2: true });
  port.receive(command("attach", { tab_id: 42 })); await connection.queue;
  let release;
  chrome.tabs.get = async () => { await new Promise((resolve) => { release = resolve; }); return chrome.tabValues.get(42); };
  port.receive(command("activate_tab", { tab_id: 42 }, { request_id: "late-input" })); await tick();
  port.disconnect(); release(); await connection.queue; await connection.cleanup;
  assert.equal(chrome.calls.filter(([name]) => name === "debugger_detach").length, 1);
  assert.equal(chrome.calls.filter(([name]) => name === "tabs_update").length, 0);
  assert.equal(chrome.ports.length, 1);
  await connection.connect();
  const freshPort = chrome.ports.at(-1); freshPort.receive(ACK);
  assert.deepEqual(freshPort.sent.map((value) => value.type), ["hello"]);
  freshPort.receive(command("activate_tab", { tab_id: 42 }, { request_id: "late-input" })); await connection.queue;
  assert.equal(connection.state, "binding_denied");
  assert.equal(chrome.calls.filter(([name]) => name === "tabs_update").length, 0);
});

test("deadline expiration produces unknown disconnected state, with no late reply or action retry", async () => {
  const { chrome, connection, port } = await connected({ layer2: true });
  let timeout, release;
  connection.setTimer = (callback) => { timeout = callback; return 1; };
  connection.clearTimer = () => {};
  chrome.tabs.update = async (...args) => { chrome.calls.push(["tabs_update", ...args]); await new Promise((resolve) => { release = resolve; }); };
  port.receive(command("activate_tab", { tab_id: 42 })); await tick(); timeout(); release(); await connection.queue;
  assert.equal(connection.state, "command_timed_out");
  assert.equal(chrome.calls.filter(([name]) => name === "tabs_update").length, 1);
  assert.equal(port.sent.filter((value) => value.type === "result").length, 0);
  assert.equal(chrome.ports.length, 1);
});

test("Chrome errors return bounded factual codes without raw diagnostic values", async () => {
  const { chrome, connection, port } = await connected();
  chrome.tabs.query = async () => { throw new Error("SYNTHETIC_PRIVATE_DIAGNOSTIC"); };
  port.receive(command("get_tabs")); await connection.queue;
  assert.equal(port.sent.at(-1).error, "chrome_operation_unavailable");
  assert.equal(JSON.stringify(port.sent).includes("SYNTHETIC_PRIVATE_DIAGNOSTIC"), false);
  assert.equal(JSON.stringify(chrome.values).includes("SYNTHETIC_PRIVATE_DIAGNOSTIC"), false);
  connection.fence("disconnected");
});

test("an external debugger detach is reported and cannot silently reattach in that binding", async () => {
  const { chrome, connection, port } = await connected({ layer2: true });
  port.receive(command("attach", { tab_id: 42 })); await connection.queue;
  chrome.debugger.onDetach.emit({ tabId: 42 }, "canceled_by_user");
  assert.equal(port.sent.at(-1).event.name, "debugger_detached");
  port.receive(command("attach", { tab_id: 42 }, { request_id: "reattach" })); await connection.queue;
  assert.equal(port.sent.at(-1).error, "debugger_detached");
  assert.equal(chrome.calls.filter(([name]) => name === "debugger_attach").length, 1);
  connection.fence("disconnected");
});

test("restricted current or pending URLs and private tabs cannot become control targets", async () => {
  for (const change of [
    { url: "chrome://version/" }, { url: "chrome-extension://other/options.html" }, { url: "file:///etc/passwd" },
    { url: "data:text/html,fixture" }, { url: "javascript:alert(1)" }, { pendingUrl: "chrome://settings/" }, { incognito: true },
  ]) {
    const { chrome, connection, port } = await connected({ layer2: true });
    Object.assign(chrome.tabValues.get(42), change);
    port.receive(command("attach", { tab_id: 42 })); await connection.queue;
    assert.equal(port.sent.at(-1).ok, false);
    assert.equal(chrome.calls.some(([name]) => name === "debugger_attach"), false);
    connection.fence("disconnected");
  }
});

test("private context does not share regular installation metadata or native connection", async () => {
  const chrome = fakeChrome({ incognito: true, saved: { familiar_browser_enabled_v1: true, familiar_browser_installation_v1: BINDING } });
  const connection = new BrowserConnection(chrome);
  await connection.startup();
  assert.equal(connection.state, "incognito_unavailable");
  assert.equal(chrome.calls.length, 0);
  assert.notEqual(connection.instance, BINDING);
  const sender = uiSender(chrome); sender.tab.incognito = true;
  assert.deepEqual(await connection.handleUI({ type: "status" }, sender), { state: "incognito_unavailable", incognito: true, layer2_available: false });
  assert.equal(chrome.calls.length, 0);
  await assert.rejects(connection.connect(), /incognito_unavailable/);
});

test("restart retains only installation choice and requires new profile enrollment", async () => {
  const first = await connected();
  const previousInstance = first.connection.instance;
  first.connection.fence("host_disconnected");
  const chrome = fakeChrome({ saved: first.chrome.values });
  const restarted = new BrowserConnection(chrome);
  await restarted.startup();
  assert.equal(restarted.instance, previousInstance);
  chrome.ports[0].receive(ACK);
  assert.equal(restarted.state, "enrollment_required");
  assert.equal(restarted.binding, null);
  assert.deepEqual(chrome.ports[0].sent.map((value) => value.type), ["hello"]);
  await restarted.handleUI({ type: "disconnect" }, uiSender(chrome));
  assert.equal(chrome.values.familiar_browser_enabled_v1, false);
});

async function reEnroll(chrome, connection, binding = "d".repeat(64)) {
  await connection.connect();
  const port = chrome.ports.at(-1); port.receive(ACK);
  await connection.handleUI({ type: "enroll", challenge: CHALLENGE }, enrollmentSender(chrome, CHALLENGE));
  port.receive({ type: "enrolled", protocol: 1, binding_id: binding, epoch: 1 });
  chrome.tabValues.get(42).url = "https://example.com/";
  return port;
}

test("a stale command deadline cannot disconnect a fresh re-enrolled binding", async () => {
  const { chrome, connection, port } = await connected();
  const oldQuery = chrome.tabs.query;
  let release, oldTimeout;
  connection.setTimer = (callback) => { oldTimeout = callback; return 1; };
  connection.clearTimer = () => {};
  chrome.tabs.query = async () => await new Promise((resolve) => { release = resolve; });
  port.receive(command("get_tabs")); await tick();
  const staleTimeout = oldTimeout;
  const oldQueue = connection.queue;
  port.disconnect();
  const fresh = await reEnroll(chrome, connection);
  staleTimeout();
  assert.equal(connection.state, "connected");
  assert.equal(fresh.closed, false);
  chrome.tabs.query = oldQuery; release([]); await oldQueue;
  connection.fence("disconnected");
});

test("a hung old metadata read cannot block metadata on a fresh binding", async () => {
  const { chrome, connection, port } = await connected();
  const query = chrome.tabs.query;
  let release;
  chrome.tabs.query = async () => await new Promise((resolve) => { release = resolve; });
  port.receive(command("get_tabs")); await tick();
  const oldQueue = connection.queue;
  port.disconnect();
  const fresh = await reEnroll(chrome, connection);
  chrome.tabs.query = query;
  fresh.receive(command("get_tabs", {}, { binding_id: "d".repeat(64), request_id: "fresh-metadata" }));
  await connection.queue;
  assert.equal(fresh.sent.at(-1).request_id, "fresh-metadata");
  assert.equal(fresh.sent.at(-1).ok, true);
  release([]); await oldQueue;
  connection.fence("disconnected");
});

test("an unresolved old mutation blocks new mutations while fresh metadata stays available", async () => {
  const { chrome, connection, port } = await connected({ layer2: true });
  let release;
  chrome.tabs.update = async (...args) => { chrome.calls.push(["tabs_update", ...args]); await new Promise((resolve) => { release = resolve; }); };
  port.receive(command("activate_tab", { tab_id: 42 })); await tick();
  const oldQueue = connection.queue; port.disconnect();
  const fresh = await reEnroll(chrome, connection);
  fresh.receive(command("activate_tab", { tab_id: 42 }, { binding_id: "d".repeat(64), request_id: "new-mutation" }));
  await connection.queue;
  assert.equal(fresh.sent.at(-1).error, "previous_operation_unresolved");
  assert.equal(chrome.calls.filter(([name]) => name === "tabs_update").length, 1);
  fresh.receive(command("get_tabs", {}, { binding_id: "d".repeat(64), request_id: "fresh-metadata" }));
  await connection.queue; assert.equal(fresh.sent.at(-1).ok, true);
  release(); await oldQueue;
  connection.fence("disconnected");
});

test("explicit disconnect cancels connect waiting for old debugger cleanup", async () => {
  const chrome = fakeChrome(), connection = new BrowserConnection(chrome);
  await connection.initialize();
  let release;
  connection.cleanup = new Promise((resolve) => { release = resolve; });
  const pending = connection.connect();
  await tick();
  await connection.handleUI({ type: "disconnect" }, uiSender(chrome));
  release();
  await assert.rejects(pending, /connection_canceled/);
  assert.equal(chrome.ports.length, 0);
  assert.equal(chrome.values.familiar_browser_enabled_v1, false);
  assert.equal(connection.state, "disconnected");
});

test("a silent native host and an unanswered enrollment both have bounded local deadlines", async () => {
  const chrome = fakeChrome();
  const scheduled = [];
  const connection = new BrowserConnection(chrome, { now: () => 0, setTimer: (callback, ms) => { scheduled.push({ callback, ms }); return scheduled.length; }, clearTimer() {} });
  await connection.connect();
  assert.equal(scheduled[0].ms, 30_000);
  scheduled[0].callback();
  assert.equal(connection.state, "handshake_timed_out");
  await connection.connect();
  chrome.ports.at(-1).receive(ACK);
  await connection.handleUI({ type: "enroll", challenge: CHALLENGE }, enrollmentSender(chrome, CHALLENGE));
  assert.equal(scheduled.at(-1).ms, 60_000);
  scheduled.at(-1).callback();
  assert.equal(connection.state, "enrollment_timed_out");
});

test("loading metadata stays truthful and an uncommitted created tab is never reported ready", async () => {
  const { chrome, connection, port } = await connected({ layer2: true });
  chrome.tabValues.get(42).url = "";
  chrome.tabValues.get(42).pendingUrl = "https://example.com/loading";
  port.receive(command("get_tabs")); await connection.queue;
  const result = port.sent.at(-1).value[0];
  assert.equal(result.id, 42);
  assert.equal(result.target_id, "target-42");
  assert.equal(Object.hasOwn(result, "url"), false);
  let creates = 0;
  chrome.tabs.create = async (value) => { creates++; const tab = { id: 43, url: "", pendingUrl: value.url, incognito: false }; chrome.tabValues.set(43, tab); return tab; };
  port.receive(command("create_tab", { url: "https://example.com/loading", active: false }, { request_id: "create-loading", deadline_ms: 100, deadline_at_monotonic_ms: performance.now() + 100 })); await connection.queue;
  assert.equal(creates, 1);
  assert.equal(port.sent.some((value) => value.type === "result" && value.request_id === "create-loading"), false);
  assert.equal(connection.state, "command_timed_out");
  connection.fence("disconnected");
});

test("startup cannot reopen a stale enabled snapshot after explicit disconnect", async () => {
  const chrome = fakeChrome({ saved: { familiar_browser_enabled_v1: true } });
  const saved = structuredClone(chrome.values);
  let release;
  chrome.storage.local.get = async () => await new Promise((resolve) => { release = () => resolve(saved); });
  const connection = new BrowserConnection(chrome);
  const startup = connection.startup(); await tick();
  await connection.handleUI({ type: "disconnect" }, uiSender(chrome));
  release(); await startup;
  assert.equal(chrome.ports.length, 0);
  assert.equal(chrome.values.familiar_browser_enabled_v1, false);
  assert.equal(connection.state, "disconnected");
});

test("repeated fences preserve unresolved debugger cleanup before a new native connection", async () => {
  const { chrome, connection, port } = await connected({ layer2: true });
  port.receive(command("attach", { tab_id: 42 })); await connection.queue;
  let release;
  chrome.debugger.detach = async () => await new Promise((resolve) => { release = resolve; });
  connection.fence("host_disconnected");
  connection.fence("disconnected");
  const next = connection.connect(); await tick();
  assert.equal(chrome.ports.length, 1);
  release(); await next;
  assert.equal(chrome.ports.length, 2);
  connection.fence("disconnected");
});

test("a command delivered after its owner deadline performs zero Chrome work", async () => {
  const { chrome, connection, port } = await connected({ layer2: true });
  const priorCalls = chrome.calls.length;
  port.receive(command("activate_tab", { tab_id: 42 }, { deadline_at_monotonic_ms: performance.now() - 1 }));
  await connection.queue;
  assert.equal(connection.state, "command_timed_out");
  assert.equal(chrome.calls.length, priorCalls);
  assert.equal(port.sent.filter((message) => message.type === "result").length, 0);
});

test("enrollment requires a unique actual Chrome target and the still-current exact owner document", async () => {
  for (const change of ["missing", "ambiguous", "changed_document"]) {
    const chrome = fakeChrome(), connection = new BrowserConnection(chrome);
    await connection.connect(); chrome.ports[0].receive(ACK);
    const sender = enrollmentSender(chrome, CHALLENGE);
    if (change === "missing") chrome.debugger.getTargets = async () => [];
    if (change === "ambiguous") chrome.debugger.getTargets = async () => [{ id: "first", type: "page", tabId: 42 }, { id: "second", type: "page", tabId: 42 }];
    if (change === "changed_document") chrome.tabValues.get(42).url = "https://example.com/";
    await assert.rejects(connection.handleUI({ type: "enroll", challenge: CHALLENGE }, sender));
    assert.deepEqual(chrome.ports[0].sent.map((message) => message.type), ["hello"]);
    connection.fence("disconnected");
  }
});

test("ambiguous actual target mappings stay unavailable in tab metadata", async () => {
  const { chrome, connection, port } = await connected();
  chrome.debugger.getTargets = async () => [{ id: "first", type: "page", tabId: 42 }, { id: "second", type: "page", tabId: 42 }];
  port.receive(command("get_tabs")); await connection.queue;
  assert.equal(Object.hasOwn(port.sent.at(-1).value[0], "target_id"), false);
  connection.fence("disconnected");
});

test("a fresh owner challenge replaces a retained bound native port before its delayed disconnect", async () => {
  const { chrome, connection, port: oldPort } = await connected();
  const timers = [];
  connection.setTimer = (callback) => { timers.push(callback); return timers.length; };
  connection.clearTimer = () => {};
  let release;
  chrome.tabs.query = async () => await new Promise((resolve) => { release = resolve; });
  oldPort.receive(command("get_tabs", {}, { request_id: "old-pending-read" })); await tick();
  const oldTimer = timers.at(-1), oldQueue = connection.queue;
  oldPort.disconnect = () => { oldPort.closed = true; }; // Chrome delivers onDisconnect later.
  const freshChallenge = "e".repeat(64);
  const enrollment = connection.handleUI({ type: "enroll", challenge: freshChallenge }, enrollmentSender(chrome, freshChallenge));
  await tick();
  assert.equal(oldPort.closed, true);
  assert.equal(chrome.ports.length, 2);
  const freshPort = chrome.ports.at(-1);
  assert.equal(connection.state, "connecting");
  assert.equal(connection.binding, null);
  assert.deepEqual(freshPort.sent.map((message) => message.type), ["hello"]);
  assert.equal(freshPort.sent[0].extension_instance, oldPort.sent[0].extension_instance);
  oldPort.onDisconnect.emit();
  oldPort.receive({ type: "disconnected", protocol: 1, reason: "old_lease_closed" });
  oldTimer();
  assert.equal(freshPort.closed, false);
  assert.equal(connection.state, "connecting");
  freshPort.receive(ACK); await enrollment;
  assert.deepEqual(freshPort.sent.map((message) => message.type), ["hello", "enroll"]);
  assert.equal(freshPort.sent[1].challenge, freshChallenge);
  freshPort.receive({ type: "enrolled", protocol: 1, binding_id: "d".repeat(64), epoch: 1 });
  oldPort.onDisconnect.emit(); oldTimer(); release([]); await oldQueue;
  assert.equal(connection.state, "connected");
  assert.deepEqual(connection.binding, { id: "d".repeat(64), epoch: 1 });
  assert.equal(freshPort.sent.filter((message) => message.type === "result").length, 0);
  connection.fence("disconnected");
});

test("a new challenge replaces pending enrollment while a duplicate challenge preserves its port", async () => {
  const chrome = fakeChrome(), timers = [];
  const connection = new BrowserConnection(chrome, { setTimer(callback) { timers.push(callback); return timers.length; }, clearTimer() {} });
  await connection.connect(); const oldPort = chrome.ports[0]; oldPort.receive(ACK);
  await connection.handleUI({ type: "enroll", challenge: CHALLENGE }, enrollmentSender(chrome, CHALLENGE));
  const oldEnrollmentTimeout = timers.at(-1);
  await assert.rejects(connection.handleUI({ type: "enroll", challenge: CHALLENGE }, enrollmentSender(chrome, CHALLENGE)), /enrollment_already_sent/);
  assert.equal(chrome.ports.length, 1); assert.equal(oldPort.closed, false);
  oldPort.disconnect = () => { oldPort.closed = true; };
  const freshChallenge = "e".repeat(64);
  const enrollment = connection.handleUI({ type: "enroll", challenge: freshChallenge }, enrollmentSender(chrome, freshChallenge));
  await tick(); const freshPort = chrome.ports.at(-1);
  assert.equal(chrome.ports.length, 2);
  freshPort.receive(ACK); await enrollment;
  freshPort.receive({ type: "enrolled", protocol: 1, binding_id: "d".repeat(64), epoch: 1 });
  oldEnrollmentTimeout(); oldPort.onDisconnect.emit();
  assert.equal(connection.state, "connected"); assert.equal(freshPort.closed, false);
  connection.fence("disconnected");
});

test("a canceled old hello waiter cannot time out a new challenge connection", async () => {
  const chrome = fakeChrome(), timers = [];
  const connection = new BrowserConnection(chrome, { setTimer(callback) { timers.push(callback); return timers.length; }, clearTimer() {} });
  await connection.connect();
  const canceled = connection.handleUI({ type: "enroll", challenge: CHALLENGE }, enrollmentSender(chrome, CHALLENGE)).catch((error) => error);
  await tick(); const oldWaiterTimer = timers.at(-1);
  await connection.handleUI({ type: "disconnect" }, uiSender(chrome));
  assert.match((await canceled).message, /disconnected/);
  const freshChallenge = "e".repeat(64);
  const sender = enrollmentSender(chrome, freshChallenge);
  await assert.rejects(connection.handleUI({ type: "enroll", challenge: freshChallenge }, sender), /connection_canceled/);
  sender.url = sender.url.replace("enroll.html#", "enroll.html?setup=1#");
  chrome.tabValues.get(sender.tab.id).url = sender.url;
  const enrollment = connection.handleUI({ type: "enroll", challenge: freshChallenge }, sender);
  await tick(); const freshPort = chrome.ports.at(-1);
  oldWaiterTimer(); assert.equal(connection.state, "connecting"); assert.equal(freshPort.closed, false);
  freshPort.receive(ACK); await enrollment;
  freshPort.receive({ type: "enrolled", protocol: 1, binding_id: "d".repeat(64), epoch: 1 });
  assert.equal(connection.state, "connected");
  connection.fence("disconnected");
});

test("an invalid enrollment sender cannot replace an existing binding", async () => {
  const { chrome, connection, port } = await connected();
  const sender = enrollmentSender(chrome, "e".repeat(64)); sender.id = "wrong-extension";
  await assert.rejects(connection.handleUI({ type: "enroll", challenge: "e".repeat(64) }, sender), /enrollment_sender_denied/);
  assert.equal(connection.state, "connected"); assert.equal(port.closed, false); assert.equal(chrome.ports.length, 1);
  connection.fence("disconnected");
});

test("fixed own #connect page starts only an unbound hello before initial setup", async () => {
  const chrome = fakeChrome(), connection = new BrowserConnection(chrome);
  const sender = { id: chrome.runtime.id, url: `chrome-extension://${chrome.runtime.id}/enroll.html#connect`, tab: { id: 42, incognito: false } };
  const status = await connection.handleUI({ type: "connect" }, sender);
  assert.equal(status.state, "connecting");
  assert.equal(connection.binding, null);
  assert.deepEqual(chrome.ports[0].sent.map((message) => message.type), ["hello"]);
  assert.equal(chrome.calls.some(([name]) => name.startsWith("tabs_") || name.startsWith("debugger_")), false);
  chrome.ports[0].receive(ACK);
  assert.equal(connection.state, "enrollment_required");
  assert.equal(connection.binding, null);
  connection.fence("disconnected");
});

test("bootstrap denies other senders, private windows, payloads and owner actions", async () => {
  for (const mutate of [
    (sender) => { sender.id = "wrong-extension"; },
    (sender) => { sender.url = "https://example.com/enroll.html#connect"; },
    (sender) => { sender.url = sender.url.replace("#connect", "?forged=1#connect"); },
    (sender) => { sender.tab.incognito = true; },
    (sender) => { delete sender.tab; },
  ]) {
    const chrome = fakeChrome(), connection = new BrowserConnection(chrome);
    const sender = { id: chrome.runtime.id, url: `chrome-extension://${chrome.runtime.id}/enroll.html#connect`, tab: { id: 42, incognito: false } }; mutate(sender);
    await assert.rejects(connection.handleUI({ type: "connect" }, sender));
    assert.equal(chrome.ports.length, 0);
  }
  const chrome = fakeChrome(), connection = new BrowserConnection(chrome);
  const sender = { id: chrome.runtime.id, url: `chrome-extension://${chrome.runtime.id}/enroll.html#connect`, tab: { id: 42, incognito: false } };
  await assert.rejects(connection.handleUI({ type: "connect", profile: "forged" }, sender));
  await assert.rejects(connection.handleUI({ type: "get_tabs" }, sender));
  await assert.rejects(connection.handleUI({ type: "enroll", challenge: CHALLENGE }, sender));
  assert.equal(chrome.ports.length, 0);
});

test("original setup document URLs may read status after fragment clearing without gaining commands", async () => {
  const chrome = fakeChrome(), connection = new BrowserConnection(chrome);
  const page = `chrome-extension://${chrome.runtime.id}/enroll.html`;
  for (const hash of ["connect", CHALLENGE]) {
    const sender = { id: chrome.runtime.id, url: `${page}#${hash}`, tab: { id: 42, incognito: false } };
    assert.equal((await connection.handleUI({ type: "status" }, sender)).state, "disconnected");
    await assert.rejects(connection.handleUI({ type: "disconnect" }, sender), /ui_sender_denied/);
  }
  for (const url of [`${page}#forged`, `${page}?x=1#connect`, `https://example.com/#connect`]) {
    await assert.rejects(connection.handleUI({ type: "status" }, { id: chrome.runtime.id, url }), /ui_sender_denied/);
  }
  await assert.rejects(connection.handleUI({ type: "status" }, { id: "other", url: `${page}#connect` }), /ui_sender_denied/);
  assert.equal(chrome.ports.length, 0);
  assert.equal(chrome.calls.some(([name]) => name.startsWith("tabs_") || name.startsWith("debugger_")), false);
});

test("a fresh challenge supersedes an older valid enrollment document still awaiting hello", async () => {
  const chrome = fakeChrome(), connection = new BrowserConnection(chrome);
  const oldSender = enrollmentSender(chrome, CHALLENGE);
  const oldEnrollment = connection.handleUI({ type: "enroll", challenge: CHALLENGE }, oldSender).catch((error) => error);
  await tick(); const oldPort = chrome.ports[0];
  assert.equal(connection.state, "connecting");
  oldPort.disconnect = () => { oldPort.closed = true; };
  const freshChallenge = "e".repeat(64), freshURL = `chrome-extension://${chrome.runtime.id}/enroll.html#${freshChallenge}`;
  chrome.tabValues.set(44, { id: 44, url: freshURL, incognito: false });
  const freshSender = { id: chrome.runtime.id, url: freshURL, tab: { id: 44, incognito: false } };
  const freshEnrollment = connection.handleUI({ type: "enroll", challenge: freshChallenge }, freshSender);
  await tick();
  assert.equal(chrome.ports.length, 2);
  const freshPort = chrome.ports[1];
  assert.equal(oldPort.closed, true);
  oldPort.receive(ACK); oldPort.onDisconnect.emit();
  assert.equal(connection.state, "connecting"); assert.equal(freshPort.closed, false);
  freshPort.receive(ACK); await freshEnrollment;
  assert.match((await oldEnrollment).message, /enrollment_replaced|connection_canceled/);
  assert.equal(chrome.tabValues.get(42).url, oldSender.url); // Old document remains valid in its own tab.
  assert.deepEqual(oldPort.sent.map((message) => message.type), ["hello"]);
  assert.equal(freshPort.sent[1].challenge, freshChallenge);
  assert.equal(freshPort.sent[1].tab_id, 44);
  assert.equal(freshPort.sent[1].target_id, "target-44");
  freshPort.receive({ type: "enrolled", protocol: 1, binding_id: "d".repeat(64), epoch: 1 });
  assert.equal(connection.state, "connected");
  connection.fence("disconnected");
});

test("a fresh challenge supersedes old target lookup without letting its late continuation enroll", async () => {
  const chrome = fakeChrome(), connection = new BrowserConnection(chrome);
  await connection.connect(); const oldPort = chrome.ports[0]; oldPort.receive(ACK);
  const oldSender = enrollmentSender(chrome, CHALLENGE), getTab = chrome.tabs.get;
  let release;
  chrome.tabs.get = async (id) => id === 42 ? await new Promise((resolve) => { release = () => resolve(structuredClone(chrome.tabValues.get(42))); }) : await getTab(id);
  const oldEnrollment = connection.handleUI({ type: "enroll", challenge: CHALLENGE }, oldSender).catch((error) => error);
  await tick();
  const freshChallenge = "e".repeat(64), freshURL = `chrome-extension://${chrome.runtime.id}/enroll.html#${freshChallenge}`;
  chrome.tabValues.set(44, { id: 44, url: freshURL, incognito: false });
  const freshEnrollment = connection.handleUI({ type: "enroll", challenge: freshChallenge }, { id: chrome.runtime.id, url: freshURL, tab: { id: 44, incognito: false } });
  await tick(); const freshPort = chrome.ports[1]; freshPort.receive(ACK); await freshEnrollment;
  freshPort.receive({ type: "enrolled", protocol: 1, binding_id: "d".repeat(64), epoch: 1 });
  const targetsBefore = chrome.calls.filter(([name]) => name === "debugger_targets").length;
  release(); assert.match((await oldEnrollment).message, /enrollment_unavailable/);
  assert.equal(chrome.calls.filter(([name]) => name === "debugger_targets").length, targetsBefore);
  assert.deepEqual(oldPort.sent.map((message) => message.type), ["hello"]);
  assert.equal(freshPort.sent[1].challenge, freshChallenge);
  assert.equal(connection.state, "connected");
  assert.deepEqual(connection.binding, { id: "d".repeat(64), epoch: 1 });
  connection.fence("disconnected");
});

test("explicit debugger cleanup remains available after a target becomes restricted", async () => {
  const { chrome, connection, port } = await connected({ layer2: true });
  port.receive(command("attach", { tab_id: 42 })); await connection.queue;
  chrome.tabValues.get(42).url = "chrome://settings/";
  const reads = chrome.calls.filter(([name]) => name === "tabs_get").length;
  port.receive(command("detach", { tab_id: 42 }, { request_id: "cleanup-restricted" })); await connection.queue;
  assert.equal(port.sent.at(-1).ok, true);
  assert.equal(chrome.calls.filter(([name]) => name === "debugger_detach").length, 1);
  assert.equal(chrome.calls.filter(([name]) => name === "tabs_get").length, reads);
  connection.fence("disconnected");
});

function helloClock() {
  let time = 0;
  const timers = [];
  return {
    timers,
    at(value) { time = value; },
    options: {
      now: () => time,
      setTimer(callback, ms) { timers.push({ callback, ms, cleared: false }); return timers.length; },
      clearTimer(id) { if (timers[id - 1]) timers[id - 1].cleared = true; },
    },
  };
}

test("security startup beyond five seconds can finish inside the one hello deadline", async () => {
  const chrome = fakeChrome(), clock = helloClock();
  const connection = new BrowserConnection(chrome, clock.options);
  await connection.connect(); const port = chrome.ports[0];
  assert.equal(clock.timers[0].ms, 30_000);
  clock.at(6000);
  const enrollment = connection.handleUI({ type: "enroll", challenge: CHALLENGE }, enrollmentSender(chrome, CHALLENGE));
  await tick();
  assert.equal(clock.timers.length, 1); // The waiter joins the existing deadline.
  assert.deepEqual(port.sent.map((message) => message.type), ["hello"]);
  assert.equal(chrome.calls.some(([name]) => name.startsWith("tabs_") || name.startsWith("debugger_")), false);
  port.receive(ACK); await enrollment;
  assert.equal(connection.state, "enrollment_required");
  assert.equal(connection.binding, null);
  assert.deepEqual(port.sent.map((message) => message.type), ["hello", "enroll"]);
  assert.equal(clock.timers[0].cleared, true);
  assert.equal(clock.timers[1].ms, 60_000); // The separate nonce deadline is unchanged.
  connection.fence("disconnected");
});

test("late hello waiters share the original deadline and timely acknowledgement settles all", async () => {
  const chrome = fakeChrome(), clock = helloClock();
  const connection = new BrowserConnection(chrome, clock.options);
  await connection.connect();
  clock.at(25_000);
  const first = connection.waitForHello(), second = connection.waitForHello();
  assert.equal(clock.timers.length, 1);
  clock.at(29_999); chrome.ports[0].receive(ACK);
  await Promise.all([first, second]);
  clock.at(30_001); clock.timers[0].callback();
  assert.equal(connection.state, "enrollment_required");
  assert.equal(chrome.ports[0].closed, false);
  assert.equal(connection.binding, null);
  connection.fence("disconnected");
});

test("a late hello acknowledgement cannot revive startup even before its delayed timer runs", async () => {
  for (const elapsed of [30_000, 30_001]) {
    const chrome = fakeChrome(), clock = helloClock();
    const connection = new BrowserConnection(chrome, clock.options);
    await connection.connect(); const port = chrome.ports[0];
    clock.at(25_000);
    const waiter = connection.waitForHello().catch((error) => error);
    clock.at(elapsed); port.receive(ACK);
    assert.equal((await waiter).code, "handshake_timed_out");
    assert.equal(connection.state, "handshake_timed_out");
    assert.equal(connection.binding, null); assert.equal(port.closed, true);
    port.receive(ACK); clock.timers[0].callback(); await tick();
    assert.equal(chrome.ports.length, 1); // Timeout never reconnects automatically.
    assert.deepEqual(port.sent.map((message) => message.type), ["hello"]);
    assert.equal(chrome.calls.some(([name]) => name.startsWith("tabs_") || name.startsWith("debugger_")), false);
  }
});

test("waiting after the absolute hello deadline fails without a new timer or enrollment", async () => {
  const chrome = fakeChrome(), clock = helloClock();
  const connection = new BrowserConnection(chrome, clock.options);
  await connection.connect(); clock.at(30_000);
  await assert.rejects(connection.waitForHello(), /handshake_timed_out/);
  assert.equal(clock.timers.length, 1);
  assert.equal(chrome.ports[0].closed, true);
  assert.deepEqual(chrome.ports[0].sent.map((message) => message.type), ["hello"]);
});

test("an expired startup's timer, acknowledgement and diagnostic cannot fence a fresh explicit port", async () => {
  const chrome = fakeChrome(), clock = helloClock();
  const connection = new BrowserConnection(chrome, clock.options);
  await connection.connect(); const oldPort = chrome.ports[0];
  clock.at(30_000); clock.timers[0].callback();
  await connection.connect(); const freshPort = chrome.ports[1];
  const deadline = connection.helloDeadline;
  chrome.runtime.lastError = { message: "Access to the specified native messaging host is forbidden." };
  oldPort.receive(ACK); oldPort.onDisconnect.emit(); clock.timers[0].callback();
  delete chrome.runtime.lastError;
  assert.equal(connection.state, "connecting"); assert.equal(connection.helloDeadline, deadline);
  assert.equal(freshPort.closed, false); assert.deepEqual(freshPort.sent.map((message) => message.type), ["hello"]);
  clock.at(36_000); freshPort.receive(ACK);
  assert.equal(connection.state, "enrollment_required"); assert.equal(connection.binding, null);
  assert.equal(chrome.calls.some(([name]) => name.startsWith("tabs_") || name.startsWith("debugger_")), false);
  connection.fence("disconnected");
});

test("native disconnect messages select exact fixed categories and never escape into stored or returned data", async () => {
  const cases = [
    ["Failed to start native messaging host.", "host_start_failed"],
    ["Invalid native messaging host name specified.", "host_name_invalid"],
    ["Native host has exited.", "host_exited"],
    ["Specified native messaging host not found.", "host_not_found"],
    ["Access to the specified native messaging host is forbidden.", "host_access_forbidden"],
    ["Error when communicating with the native messaging host.", "host_communication_failed"],
    ["Native host has exited. private-marker https://private.example/#nonce", "host_disconnected"],
    ["private-marker", "host_disconnected"],
    [undefined, "host_disconnected"],
  ];
  for (const [message, state] of cases) {
    const chrome = fakeChrome(), connection = new BrowserConnection(chrome);
    await connection.connect(); const port = chrome.ports[0];
    const waiter = connection.waitForHello().catch((error) => error);
    let reads = 0;
    Object.defineProperty(chrome.runtime, "lastError", { configurable: true, get() { reads += 1; return message === undefined ? undefined : { message }; } });
    port.disconnect(); delete chrome.runtime.lastError;
    assert.equal(reads, 1); assert.equal((await waiter).code, state);
    assert.equal(connection.state, state); assert.equal(port.closed, true);
    const retained = JSON.stringify({ status: connection.status(), saved: chrome.values, calls: chrome.calls, sent: port.sent });
    assert.equal(retained.includes("private-marker"), false);
    if (message !== undefined) assert.equal(retained.includes(message), false);
    assert.equal(chrome.ports.length, 1); assert.equal(connection.binding, null);
  }
});

function recoveryAlarms(chrome) {
  const alarms = new Map();
  chrome.alarms = {
    async create(name, options) { alarms.set(name, options); },
    async clear(name) { return alarms.delete(name); },
  };
  return alarms;
}

test("a native crash reconnects with the same installation, fresh binding and zero action replay", async () => {
  const chrome = fakeChrome(), clock = helloClock();
  const alarms = recoveryAlarms(chrome);
  const connection = new BrowserConnection(chrome, { ...clock.options, layer2: true });
  await connection.connect();
  const first = chrome.ports[0], installation = first.sent[0].extension_instance;
  first.receive(ACK);
  first.receive({ type: "reconnect_challenge", protocol: 1, challenge: CHALLENGE });
  assert.deepEqual(first.sent.at(-1), { type: "reconnect_echo", protocol: 1, extension_instance: installation, challenge: CHALLENGE });
  first.receive({ type: "enrolled", protocol: 1, binding_id: BINDING, epoch: 1 });
  first.receive(command("create_tab", { url: "about:blank", active: false }));
  await connection.queue;
  assert.equal(chrome.calls.filter(([name]) => name === "tabs_create").length, 1);
  first.disconnect();
  assert.equal(connection.binding, null);
  assert.equal(alarms.size, 1);
  assert.equal(clock.timers.at(-1).ms, 500);
  clock.timers.at(-1).callback(); await tick();
  const second = chrome.ports[1];
  assert.equal(second.sent[0].extension_instance, installation);
  assert.deepEqual(second.sent.map(m => m.type), ["hello"]);
  second.receive(ACK);
  second.receive({ type: "reconnect_challenge", protocol: 1, challenge: "d".repeat(64) });
  second.receive({ type: "enrolled", protocol: 1, binding_id: "e".repeat(64), epoch: 1 });
  assert.equal(connection.state, "connected");
  assert.equal(alarms.size, 0);
  assert.equal(chrome.calls.filter(([name]) => name === "tabs_create").length, 1);
  first.receive(command("create_tab", { url: "about:blank", active: false }, { request_id: "late-old-call" }));
  await tick();
  assert.equal(chrome.calls.filter(([name]) => name === "tabs_create").length, 1);
  await connection.handleUI({ type: "disconnect" }, uiSender(chrome));
});

test("explicit disconnect cancels pending recovery and stale timers cannot re-enable it", async () => {
  const chrome = fakeChrome(), clock = helloClock();
  const alarms = recoveryAlarms(chrome);
  const connection = new BrowserConnection(chrome, clock.options);
  await connection.connect(); chrome.ports[0].disconnect();
  const retry = clock.timers.at(-1);
  await connection.handleUI({ type: "disconnect" }, uiSender(chrome));
  retry.callback(); await connection.startup(); await tick();
  assert.equal(chrome.ports.length, 1);
  assert.equal(chrome.values.familiar_browser_enabled_v1, false);
  assert.equal(alarms.size, 0);
  assert.equal(connection.state, "disconnected");
});

test("native explicit disconnect disables restoration while a transient crash preserves it", async () => {
  const chrome = fakeChrome(), clock = helloClock(); recoveryAlarms(chrome);
  const connection = new BrowserConnection(chrome, clock.options);
  await connection.connect(); const port = chrome.ports[0]; port.receive(ACK);
  port.receive({ type: "disconnected", protocol: 1, reason: "user_disconnected" });
  await tick(); await connection.startup();
  assert.equal(chrome.ports.length, 1);
  assert.equal(chrome.values.familiar_browser_enabled_v1, false);
});

test("pairing accepts Chrome’s fragmentless sender only when the live tab has the exact challenge", async () => {
  const chrome = fakeChrome(), connection = new BrowserConnection(chrome);
  await connection.connect(); const port = chrome.ports[0]; port.receive(ACK);
  const sender = enrollmentSender(chrome, CHALLENGE);
  const fullURL = sender.url;
  sender.url = fullURL.split("#")[0];
  chrome.tabValues.get(42).url = sender.url;
  await assert.rejects(connection.handleUI({ type: "enroll", challenge: CHALLENGE }, sender), /enrollment_sender_denied/);
  chrome.tabValues.get(42).url = fullURL;
  await connection.handleUI({ type: "enroll", challenge: CHALLENGE }, sender);
  assert.equal(port.sent.at(-1).type, "enroll");
  connection.fence("disconnected");
});

test("initial app pairing requires neither a Google account nor an extra extension approval", async () => {
  const chrome = fakeChrome(), connection = new BrowserConnection(chrome);
  await connection.connect(); const port = chrome.ports[0]; port.receive(ACK);
  const sender = enrollmentSender(chrome, CHALLENGE);
  sender.url = sender.url.replace('enroll.html#', 'enroll.html?setup=1#');
  chrome.tabValues.get(42).url = sender.url;
  await connection.handleUI({ type: "enroll", challenge: CHALLENGE }, sender);
  assert.equal(port.sent.at(-1).type, "enroll");
  assert.equal(chrome.calls.some(([name]) => name === "tabs_create" || name === "debugger_attach"), false);
  port.receive({ type: "enrolled", protocol: 1, binding_id: BINDING, epoch: 1 });
  connection.fence("disconnected");
});
