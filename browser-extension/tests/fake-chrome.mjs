export class FakeEvent {
  listeners = [];
  addListener(callback) { this.listeners.push(callback); }
  emit(...args) { for (const callback of this.listeners) callback(...args); }
}
export class FakePort {
  onMessage = new FakeEvent();
  onDisconnect = new FakeEvent();
  sent = [];
  closed = false;
  postMessage(value) { if (this.closed) throw new Error("closed"); this.sent.push(structuredClone(value)); }
  disconnect() { if (!this.closed) { this.closed = true; this.onDisconnect.emit(); } }
  receive(value) { this.onMessage.emit(structuredClone(value)); }
}
export function fakeChrome({ incognito = false, saved = {} } = {}) {
  const calls = [];
  const values = structuredClone(saved);
  const ports = [];
  const tabs = new Map([[42, { id: 42, windowId: 1, url: "https://example.com/", title: "Example", active: false, incognito: false }]]);
  const chrome = {
    calls, values, ports, tabValues: tabs,
    extension: { inIncognitoContext: incognito },
    runtime: { id: "abcdefghijklmnopabcdefghijklmnop", connectNative(name) { calls.push(["connectNative", name]); const port = new FakePort(); ports.push(port); return port; } },
    storage: { local: {
      async setAccessLevel(value) { calls.push(["storage_access", value]); },
      async get() { calls.push(["storage_get"]); return structuredClone(values); },
      async set(value) { calls.push(["storage_set", value]); Object.assign(values, value); },
    } },
    tabs: {
      onRemoved: new FakeEvent(), onUpdated: new FakeEvent(),
      async query(query) { calls.push(["tabs_query", query]); return structuredClone([...tabs.values()]); },
      async get(id) { calls.push(["tabs_get", id]); if (!tabs.has(id)) throw new Error("tab missing"); return structuredClone(tabs.get(id)); },
      async create(value) { calls.push(["tabs_create", value]); const tab = { id: 43, windowId: 1, incognito: false, ...value }; tabs.set(43, tab); return structuredClone(tab); },
      async update(id, value) { calls.push(["tabs_update", id, value]); Object.assign(tabs.get(id), value); return structuredClone(tabs.get(id)); },
      async remove(id) { calls.push(["tabs_remove", id]); tabs.delete(id); },
    },
    debugger: {
      onDetach: new FakeEvent(),
      async getTargets() { calls.push(["debugger_targets"]); return [...tabs.values()].map((tab) => ({ id: `target-${tab.id}`, tabId: tab.id, type: "page" })); },
      async attach(target, version) { calls.push(["debugger_attach", target, version]); },
      async detach(target) { calls.push(["debugger_detach", target]); },
      async sendCommand(target, method, params) { calls.push(["debugger_send", target, method, params]); return { fixture: true }; },
    },
  };
  return chrome;
}
export function enrollmentSender(chrome, challenge) {
  const tab = chrome.tabValues.get(42);
  if (tab) tab.url = `chrome-extension://${chrome.runtime.id}/enroll.html#${challenge}`;
  return { id: chrome.runtime.id, url: `chrome-extension://${chrome.runtime.id}/enroll.html#${challenge}`, tab: { id: 42, incognito: false } };
}
export function uiSender(chrome) { return { id: chrome.runtime.id, url: `chrome-extension://${chrome.runtime.id}/enroll.html`, tab: { id: 42, incognito: false } }; }
export function tick() { return new Promise((resolve) => setImmediate(resolve)); }
