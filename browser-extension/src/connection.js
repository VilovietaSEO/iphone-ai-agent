import { PROTOCOL, HOST_NAME, HEX_ID, MAX_NATIVE_REPLY_BYTES, BoundaryError, enrollmentRequest, fail, messageSize, record, tabId, validateHostMessage } from "./protocol.js";
import { TabAdapter, factualError } from "./tab-adapter.js";

const INSTALLATION_KEY = "familiar_browser_installation_v1";
const ENABLED_KEY = "familiar_browser_enabled_v1";
const MAX_REQUESTS_PER_CONNECTION = 4096;
const HELLO_TIMEOUT_MS = 30_000;
export const RECONNECT_ALARM = "familiar_browser_reconnect_v1";
const TRANSIENT_LOSS = new Set(["host_disconnected", "host_exited", "host_unavailable", "host_start_failed", "host_not_found", "host_communication_failed", "handshake_timed_out", "command_timed_out", "connection_limit"]);
const SETUP_ERROR_STATES = new Set([
  "connection_canceled", "enrollment_already_sent", "enrollment_sender_denied",
  "enrollment_target_unavailable", "enrollment_unavailable", "handshake_timed_out",
  "host_unavailable", "host_disconnected", "host_start_failed", "host_name_invalid",
  "host_exited", "host_not_found", "host_access_forbidden", "host_communication_failed",
  "incognito_unavailable", "invalid_message", "ui_sender_denied", "unsupported_message",
  "protocol_denied", "storage_unavailable", "owner_disconnected", "enrollment_timed_out",
  "enrollment_replaced",
]);

export function setupErrorState(error) {
  return error instanceof BoundaryError && SETUP_ERROR_STATES.has(error.code) ? error.code : "connection_unavailable";
}

function nativeDisconnectState(message) {
  // Only Chrome's documented exact messages select a fixed local category.
  // The callback-scoped message is never retained, returned or logged.
  switch (message) {
    case "Failed to start native messaging host.": return "host_start_failed";
    case "Invalid native messaging host name specified.": return "host_name_invalid";
    case "Native host has exited.": return "host_exited";
    case "Specified native messaging host not found.": return "host_not_found";
    case "Access to the specified native messaging host is forbidden.": return "host_access_forbidden";
    case "Error when communicating with the native messaging host.": return "host_communication_failed";
    default: return "host_disconnected";
  }
}

function randomId(crypto) {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export class BrowserConnection {
  constructor(chrome, { crypto = globalThis.crypto, layer2 = false, setTimer = (callback, delay) => globalThis.setTimeout(callback, delay), clearTimer = (timer) => globalThis.clearTimeout(timer), now = () => performance.now() } = {}) {
    this.chrome = chrome;
    this.crypto = crypto;
    this.inIncognito = chrome.extension?.inIncognitoContext === true;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.now = now;
    this.adapter = new TabAdapter(chrome, { layer2 });
    this.state = "disconnected";
    this.port = null;
    this.connection = 0;
    this.intent = 0;
    this.binding = null;
    this.hostInstance = null;
    this.pendingEnrollment = false;
    this.enrollmentChallenge = null;
    this.enrollmentAttempt = null;
    this.seen = new Set();
    this.queue = Promise.resolve();
    this.cleanup = Promise.resolve();
    this.activeMutations = new Set();
    this.helloWaiters = [];
    this.enabled = false;
    this.disabledByUser = false;
    this.retryTimer = undefined;
    this.retryDelay = 500;
    this.initialization = null;
    this.connecting = null;
    this.handshakeTimer = undefined;
    this.helloDeadline = undefined;
    this.enrollmentTimer = undefined;
    chrome.debugger.onDetach.addListener((source, reason) => {
      if (this.adapter.onDetach(source.tabId)) this.event("debugger_detached", source.tabId, { reason: reason === "target_closed" ? "target_closed" : "canceled_by_user" });
    });
    chrome.tabs.onRemoved.addListener((id) => {
      if (this.adapter.touched.delete(id)) this.event("tab_removed", id, {});
    });
    chrome.tabs.onUpdated.addListener((id, change, tab) => {
      if (!this.binding || !this.adapter.touched.has(id)) return;
      if (change.url || change.status === "complete") this.event("tab_updated", id, { status: change.status === "complete" ? "complete" : "loading" });
    });
  }

  async initialize() {
    if (!this.initialization) this.initialization = this.initializeOnce();
    try { return await this.initialization; }
    catch (error) { this.initialization = null; throw error; }
  }
  async initializeOnce() {
    // Incognito is deliberately unsupported in Layer 1. Never read or persist its
    // installation metadata in storage.local, which can be shared with regular.
    if (this.inIncognito) { this.instance = randomId(this.crypto); this.state = "incognito_unavailable"; return false; }
    await this.chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
    const intent = this.intent;
    const saved = await this.chrome.storage.local.get([INSTALLATION_KEY, ENABLED_KEY]);
    this.instance = typeof saved[INSTALLATION_KEY] === "string" && HEX_ID.test(saved[INSTALLATION_KEY]) ? saved[INSTALLATION_KEY] : randomId(this.crypto);
    if (this.instance !== saved[INSTALLATION_KEY]) await this.chrome.storage.local.set({ [INSTALLATION_KEY]: this.instance });
    if (intent === this.intent) {
      this.enabled = saved[ENABLED_KEY] === true;
      this.disabledByUser = saved[ENABLED_KEY] === false;
    }
    return this.enabled;
  }

  status() { return { state: this.state, incognito: this.inIncognito, layer2_available: this.adapter.layer2 }; }
  async startup() {
    const intent = this.intent;
    await this.initialize();
    if (this.enabled && intent === this.intent) await this.connect(false);
  }

  async connect(enable = true) {
    const intent = this.intent;
    await this.initialize();
    if (intent !== this.intent) fail("connection_canceled");
    if (this.inIncognito) fail("incognito_unavailable");
    if (enable) {
      this.enabled = true;
      this.disabledByUser = false;
      await this.chrome.storage.local.set({ [ENABLED_KEY]: true });
    }
    if (!this.enabled) fail("connection_canceled");
    this.clearTimer(this.retryTimer);
    this.retryTimer = undefined;
    if (intent !== this.intent) fail("connection_canceled");
    if (this.port) return this.status();
    if (this.connecting) return await this.connecting;
    const connecting = this.connectOnce(intent);
    this.connecting = connecting;
    try { return await connecting; } finally { if (this.connecting === connecting) this.connecting = null; }
  }
  async connectOnce(intent) {
    await this.cleanup;
    if (intent !== this.intent) fail("connection_canceled");
    const incarnation = ++this.connection;
    this.state = "connecting";
    this.binding = null;
    this.pendingEnrollment = false;
    this.hostInstance = null;
    this.seen.clear();
    this.queue = Promise.resolve();
    // One absolute startup budget covers native security checks and hello_ack.
    // Joining this attempt never gives it a fresh budget or retries the port.
    this.helloDeadline = this.now() + HELLO_TIMEOUT_MS;
    try {
      const port = this.chrome.runtime.connectNative(HOST_NAME);
      this.port = port;
      port.onMessage.addListener((value) => {
        if (incarnation === this.connection && port === this.port) this.receive(value, incarnation);
      });
      port.onDisconnect.addListener(() => {
        const reason = nativeDisconnectState(this.chrome.runtime.lastError?.message);
        if (incarnation === this.connection && port === this.port) this.fence(reason);
      });
      if (this.now() >= this.helloDeadline) { this.fence("handshake_timed_out"); return this.status(); }
      this.handshakeTimer = this.setTimer(() => {
        if (incarnation === this.connection && this.state === "connecting") this.fence("handshake_timed_out");
      }, this.helloDeadline - this.now());
      this.post({ type: "hello", protocol: PROTOCOL, extension_instance: this.instance, monotonic_ms: performance.now(), supports_reconnect: true });
    } catch { this.fence("host_unavailable"); }
    return this.status();
  }

  post(value) {
    messageSize(value, MAX_NATIVE_REPLY_BYTES);
    if (!this.port) fail("host_disconnected");
    this.port.postMessage(value);
  }

  receive(raw, incarnation) {
    let value;
    try { value = validateHostMessage(raw); } catch { this.fence("protocol_denied"); return; }
    if (value.type === "disconnected") {
      if (value.reason === "user_disconnected") {
        this.enabled = false;
        this.disabledByUser = true;
        void this.chrome.storage.local.set({ [ENABLED_KEY]: false });
        void this.chrome.alarms?.clear(RECONNECT_ALARM);
      }
      this.fence("owner_disconnected"); return;
    }
    if (value.type === "hello_ack") {
      if (this.state !== "connecting") { this.fence("protocol_denied"); return; }
      // A delayed event-loop timer cannot make a late acknowledgement valid.
      if (this.helloDeadline === undefined || this.now() >= this.helloDeadline) { this.fence("handshake_timed_out"); return; }
      this.hostInstance = value.host_instance;
      this.clearTimer(this.handshakeTimer);
      this.handshakeTimer = undefined;
      this.helloDeadline = undefined;
      this.state = "enrollment_required";
      this.resolveHello();
      return;
    }
    if (value.type === "reconnect_challenge") {
      if (this.state !== "enrollment_required" || this.pendingEnrollment || this.enrollmentAttempt || !this.enabled) {
        this.fence("protocol_denied"); return;
      }
      this.pendingEnrollment = true;
      this.enrollmentChallenge = value.challenge;
      this.enrollmentTimer = this.setTimer(() => {
        if (incarnation === this.connection && this.pendingEnrollment) this.fence("host_disconnected");
      }, 5000);
      try { this.post({ type: "reconnect_echo", protocol: PROTOCOL, extension_instance: this.instance, challenge: value.challenge }); }
      catch { this.fence("host_disconnected"); }
      return;
    }
    if (value.type === "enrolled") {
      if (this.state !== "enrollment_required" || !this.pendingEnrollment) { this.fence("protocol_denied"); return; }
      this.pendingEnrollment = false;
      this.clearTimer(this.enrollmentTimer);
      this.enrollmentTimer = undefined;
      this.binding = { id: value.binding_id, epoch: value.epoch };
      this.state = "connected";
      this.retryDelay = 500;
      void this.chrome.alarms?.clear(RECONNECT_ALARM);
      return;
    }
    if (this.state !== "connected" || !this.binding || value.binding_id !== this.binding.id || value.epoch !== this.binding.epoch) {
      this.fence("binding_denied"); return;
    }
    // Keep original request identities for this whole connection. Never evict
    // them and accidentally make an earlier mutation executable again.
    if (this.seen.has(value.request_id)) return;
    if (this.seen.size >= MAX_REQUESTS_PER_CONNECTION) { this.fence("connection_limit"); return; }
    this.seen.add(value.request_id);
    const receivedAt = performance.now();
    this.queue = this.queue.then(() => this.execute(value, incarnation, receivedAt)).catch(() => {
      if (incarnation === this.connection) this.fence("operation_unavailable");
    });
  }

  async execute(message, incarnation, receivedAt) {
    const check = () => {
      if (!this.port || incarnation !== this.connection || !this.binding || message.binding_id !== this.binding.id || message.epoch !== this.binding.epoch) fail("binding_denied");
      if (performance.now() >= message.deadline_at_monotonic_ms || performance.now() - receivedAt >= message.deadline_ms) fail("command_timed_out");
    };
    let timer;
    let mutation;
    try {
      check();
      if (message.command.name !== "get_tabs") {
        if ([...this.activeMutations].some((active) => active.incarnation !== incarnation)) fail("previous_operation_unresolved");
        mutation = { incarnation };
        this.activeMutations.add(mutation);
      }
      timer = this.setTimer(() => {
        if (incarnation === this.connection) this.fence("command_timed_out");
      }, Math.max(1, Math.min(message.deadline_at_monotonic_ms - performance.now(), message.deadline_ms - (performance.now() - receivedAt))));
      const value = await this.adapter.execute(message.command, check);
      check();
      this.post({ type: "result", protocol: PROTOCOL, request_id: message.request_id, binding_id: message.binding_id, epoch: message.epoch, ok: true, value, error: null });
    } catch (error) {
      if (incarnation !== this.connection || !this.port) return;
      if (error instanceof BoundaryError && error.code === "command_timed_out") { this.fence("command_timed_out"); return; }
      try { this.post({ type: "result", protocol: PROTOCOL, request_id: message.request_id, binding_id: message.binding_id, epoch: message.epoch, ok: false, value: null, error: factualError(error) }); }
      catch { this.fence("result_unavailable"); }
    } finally {
      if (timer !== undefined) this.clearTimer(timer);
      if (mutation) this.activeMutations.delete(mutation);
    }
  }

  event(name, tabId, value) {
    if (!this.port || !this.binding) return;
    try { this.post({ type: "event", protocol: PROTOCOL, binding_id: this.binding.id, epoch: this.binding.epoch, event: { name, tab_id: tabId, value } }); }
    catch { this.fence("event_unavailable"); }
  }

  resolveHello(error) {
    for (const waiter of this.helloWaiters.splice(0)) {
      error ? waiter.reject(new BoundaryError(error)) : waiter.resolve();
    }
  }
  async waitForHello() {
    if (this.state === "enrollment_required") return;
    if (this.state !== "connecting") fail(SETUP_ERROR_STATES.has(this.state) ? this.state : "host_unavailable");
    if (this.helloDeadline === undefined || this.now() >= this.helloDeadline) { this.fence("handshake_timed_out"); fail("handshake_timed_out"); }
    await new Promise((resolve, reject) => {
      this.helloWaiters.push({ resolve, reject });
    });
  }

  async handleUI(message, sender) {
    if (message?.type === "enroll") {
      const enrollment = enrollmentRequest(message, sender, this.chrome.runtime.id, this.inIncognito);
      await this.initialize();
      const initialSetup = new URL(sender.url).search === "?setup=1";
      if (this.disabledByUser && !initialSetup) fail("connection_canceled");
      if (this.binding || this.pendingEnrollment || this.enrollmentAttempt) {
        if ((this.enrollmentAttempt?.challenge ?? this.enrollmentChallenge) === enrollment.challenge) fail("enrollment_already_sent");
        // Explicit owner Connect replaces its old profile lease before opening
        // this new challenge document. Chrome may retain the old native port
        // until onDisconnect arrives; fence it locally before a fresh hello.
        this.fence("enrollment_replaced");
      }
      const attempt = { challenge: enrollment.challenge };
      this.enrollmentAttempt = attempt;
      try {
        await this.connect();
        if (this.enrollmentAttempt !== attempt) fail("enrollment_unavailable");
        await this.waitForHello();
        if (this.enrollmentAttempt !== attempt) fail("enrollment_unavailable");
        if (this.pendingEnrollment || this.binding) fail("enrollment_already_sent");
        const incarnation = this.connection;
        const currentTab = await this.chrome.tabs.get(enrollment.tab_id);
        if (this.enrollmentAttempt !== attempt || incarnation !== this.connection) fail("enrollment_unavailable");
        const targets = await this.chrome.debugger.getTargets();
        if (this.enrollmentAttempt !== attempt || incarnation !== this.connection || this.state !== "enrollment_required" || this.pendingEnrollment || this.binding) fail("enrollment_unavailable");
        const setupPage = `chrome-extension://${this.chrome.runtime.id}/enroll.html`;
        const expectedURLs = [setupPage, setupPage + "?setup=1"].map(base => base + "#" + enrollment.challenge);
        if (currentTab.incognito || !expectedURLs.includes(currentTab.url) ||
            (currentTab.pendingUrl && currentTab.pendingUrl !== currentTab.url)) fail("enrollment_sender_denied");
        const matches = targets.filter((target) => target.type === "page" && target.tabId === enrollment.tab_id && typeof target.id === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(target.id));
        if (matches.length !== 1) fail("enrollment_target_unavailable");
        this.pendingEnrollment = true;
        this.enrollmentChallenge = enrollment.challenge;
        try {
          this.enrollmentTimer = this.setTimer(() => {
            if (incarnation === this.connection && this.pendingEnrollment) this.fence("enrollment_timed_out");
          }, 60_000);
          this.post({ type: "enroll", protocol: PROTOCOL, extension_instance: this.instance, ...enrollment, target_id: matches[0].id });
        }
        catch { this.pendingEnrollment = false; this.fence("enrollment_unavailable"); fail("enrollment_unavailable"); }
        return this.status();
      } finally {
        if (this.enrollmentAttempt === attempt) this.enrollmentAttempt = null;
      }
    }
    record(message, ["type"]);
    const page = `chrome-extension://${this.chrome.runtime.id}/enroll.html`;
    const initialPage = page + "?setup=1";
    const bootstrap = message.type === "connect" && sender?.url === `${page}#connect`;
    // Chrome retains a document's original sender URL after replaceState clears
    // its fragment. Permit status reads from those exact setup documents only;
    // this grants no connect, enrollment, disconnect or page-command authority.
    const setupStatus = message.type === "status" && typeof sender?.url === "string"
      && (sender.url === `${page}#connect` || [page, initialPage].some((base) => sender.url === base || sender.url.startsWith(base + "#") && HEX_ID.test(sender.url.slice(base.length + 1))));
    if (sender?.id !== this.chrome.runtime.id || (sender?.url !== page && sender?.url !== initialPage && !bootstrap && !setupStatus) || (!this.inIncognito && sender?.tab?.incognito)) fail("ui_sender_denied");
    if (bootstrap) tabId(sender?.tab?.id);
    if (this.inIncognito) {
      if (message.type !== "status") fail("incognito_unavailable");
      await this.initialize();
      return this.status();
    }
    switch (message.type) {
      case "status": await this.initialize(); return this.status();
      case "connect": return await this.connect();
      case "disconnect":
        this.enabled = false;
        this.disabledByUser = true;
        void this.chrome.alarms?.clear(RECONNECT_ALARM);
        this.fence("disconnected");
        await this.chrome.storage.local.set({ [ENABLED_KEY]: false });
        return this.status();
      default: fail("unsupported_message");
    }
  }

  scheduleReconnect() {
    if (!this.chrome.alarms || !this.enabled || this.inIncognito || this.port || this.retryTimer !== undefined) return;
    const intent = this.intent;
    const delay = this.retryDelay;
    this.retryDelay = Math.min(this.retryDelay * 2, 30_000);
    // A suspended worker loses timers; Chrome's alarm wakes it using the same
    // persisted enabled flag. Native messages are never replayed by either path.
    void this.chrome.alarms?.create(RECONNECT_ALARM, { delayInMinutes: 0.5 });
    this.retryTimer = this.setTimer(() => {
      this.retryTimer = undefined;
      if (intent !== this.intent || !this.enabled || this.port) return;
      void this.connect(false).catch(() => this.scheduleReconnect());
    }, delay);
  }

  fence(reason) {
    ++this.intent;
    this.clearTimer(this.retryTimer);
    this.retryTimer = undefined;
    const port = this.port;
    this.port = null;
    ++this.connection;
    this.binding = null;
    this.hostInstance = null;
    this.pendingEnrollment = false;
    this.enrollmentChallenge = null;
    this.enrollmentAttempt = null;
    this.connecting = null;
    this.clearTimer(this.handshakeTimer);
    this.clearTimer(this.enrollmentTimer);
    this.handshakeTimer = undefined;
    this.helloDeadline = undefined;
    this.enrollmentTimer = undefined;
    this.state = this.inIncognito ? "incognito_unavailable" : reason;
    this.resolveHello(reason);
    try { port?.disconnect(); } catch { /* Already closed. */ }
    this.cleanup = Promise.allSettled([this.cleanup, this.adapter.reset()]).then(() => {});
    if (TRANSIENT_LOSS.has(reason)) this.scheduleReconnect();
  }
}
