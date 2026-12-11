import { BrowserConnection, RECONNECT_ALARM, setupErrorState } from "./src/connection.js";

// Controlled local qualification artifact. The native owner admits no tab
// command before explicit profile proof; T-E01/T-E02 and customer delivery remain
// unqualified. Only that authenticated, bound owner can reach this adapter.
const connection = new BrowserConnection(chrome, { layer2: true });

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  connection.handleUI(message, sender)
    .then((status) => sendResponse({ ok: true, ...status }))
    .catch((error) => sendResponse({ ok: false, state: setupErrorState(error) }));
  return true;
});
chrome.action.onClicked.addListener(() => { void chrome.runtime.openOptionsPage(); });
chrome.runtime.onStartup.addListener(() => { void connection.startup().catch(() => connection.fence("host_unavailable")); });
chrome.runtime.onInstalled.addListener(() => { void connection.initialize().catch(() => connection.fence("storage_unavailable")); });
// Any fresh worker restores only the enabled native transport. The Mac owner
// must independently rebind the exact saved installation with a fresh nonce.
chrome.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name === RECONNECT_ALARM) void connection.startup().catch(() => connection.scheduleReconnect());
});
void connection.startup().catch(() => connection.fence("host_unavailable"));
