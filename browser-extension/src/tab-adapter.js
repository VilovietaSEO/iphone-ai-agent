import { allowedURL, BoundaryError, fail, tabId } from "./protocol.js";

export function publicTab(tab) {
  if (!tab || tab.incognito === true) fail("incognito_unavailable");
  tabId(tab.id);
  allowedURL(tab.url || tab.pendingUrl);
  const result = { id: tab.id };
  for (const key of ["windowId", "url", "title", "active", "incognito"]) {
    if (tab[key] !== undefined && !(key === "url" && tab[key] === "")) result[key] = typeof tab[key] === "string" ? tab[key].slice(0, key === "title" ? 512 : 8192) : tab[key];
  }
  return result;
}

export class TabAdapter {
  constructor(chrome, { layer2 = false } = {}) {
    this.chrome = chrome;
    this.layer2 = layer2;
    this.attached = new Set();
    this.touched = new Set();
    this.detached = new Set();
  }
  async target(id, check) {
    check();
    const tab = await this.chrome.tabs.get(id);
    check();
    publicTab(tab);
    if (tab.pendingUrl) allowedURL(tab.pendingUrl);
    return tab;
  }
  async targetIds(check) {
    const targets = await this.chrome.debugger.getTargets();
    check();
    const result = new Map(), ambiguous = new Set();
    for (const target of targets) {
      if (target.type !== "page" || !Number.isSafeInteger(target.tabId) || typeof target.id !== "string" || !/^[A-Za-z0-9_-]{1,256}$/.test(target.id)) continue;
      if (result.has(target.tabId)) ambiguous.add(target.tabId);
      result.set(target.tabId, target.id);
    }
    for (const id of ambiguous) result.delete(id);
    return result;
  }
  async execute(command, check) {
    check();
    if (command.name === "get_tabs") {
      const tabs = await this.chrome.tabs.query({});
      check();
      const targets = await this.targetIds(check);
      return tabs.flatMap((tab) => {
        try {
          const result = publicTab(tab);
          if (targets.has(tab.id)) result.target_id = targets.get(tab.id);
          return [result];
        } catch { return []; }
      });
    }
    if (!this.layer2) fail("layer2_unavailable");
    if (command.name === "detach") {
      // Cleanup must remain possible after a human navigates to a restricted
      // page or closes the target. It neither reads nor controls that page.
      await this.detachOne(command.tab_id);
      check();
      return {};
    }
    if (command.name === "create_tab") {
      allowedURL(command.url);
      const tab = await this.chrome.tabs.create({ url: command.url, active: command.active });
      check();
      this.touched.add(tab.id);
      // Chrome may acknowledge creation before the URL commits or its target
      // appears. Reconcile this exact tab; never repeat the create operation.
      let result;
      for (let attempt = 0; attempt < 40; attempt++) {
        check();
        const current = await this.chrome.tabs.get(tab.id);
        check();
        result = publicTab(current);
        const targets = await this.targetIds(check);
        if (targets.has(tab.id)) result.target_id = targets.get(tab.id);
        if (result.url && result.target_id) return result;
        if (attempt < 39) await new Promise((resolve) => globalThis.setTimeout(resolve, 50));
      }
      check();
      return result;
    }
    await this.target(command.tab_id, check);
    this.touched.add(command.tab_id);
    switch (command.name) {
      case "activate_tab": await this.chrome.tabs.update(command.tab_id, { active: true }); break;
      case "close_tab": await this.chrome.tabs.remove(command.tab_id); break;
      case "attach":
        if (this.detached.has(command.tab_id)) fail("debugger_detached");
        if (this.attached.has(command.tab_id)) return {};
        await this.chrome.debugger.attach({ tabId: command.tab_id }, "1.3");
        this.attached.add(command.tab_id);
        try { check(); } catch (error) { await this.detachOne(command.tab_id); throw error; }
        break;
      case "debugger":
        if (!this.attached.has(command.tab_id) || this.detached.has(command.tab_id)) fail("debugger_detached");
        if (command.method === "Page.navigate") allowedURL(command.params.url);
        return await this.chrome.debugger.sendCommand({ tabId: command.tab_id }, command.method, command.params) ?? {};
      default: fail("unsupported_command");
    }
    check();
    return {};
  }
  async detachOne(id) {
    if (!this.attached.delete(id)) return;
    try { await this.chrome.debugger.detach({ tabId: id }); } catch { /* Already closed or detached. */ }
  }
  onDetach(id) {
    if (!this.attached.delete(id)) return false;
    this.detached.add(id);
    return true;
  }
  async reset() {
    this.touched.clear();
    const ids = [...this.attached];
    await Promise.allSettled(ids.map((id) => this.detachOne(id)));
    this.detached.clear();
  }
}

export function factualError(error) {
  return error instanceof BoundaryError ? error.code : "chrome_operation_unavailable";
}
