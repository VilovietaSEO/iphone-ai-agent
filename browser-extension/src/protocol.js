// Chrome owns native-messaging byte framing. This boundary accepts only bounded
// JSON objects with the same closed wire schema as the signed native host.
export const PROTOCOL = 1;
export const HOST_NAME = "app.tryfamiliar.browser";
export const MAX_MESSAGE_BYTES = 1_048_576;
export const MAX_NATIVE_REPLY_BYTES = 8_388_608;
export const HEX_ID = /^[a-f0-9]{64}$/;
export const REQUEST_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const encoder = new TextEncoder();

export class BoundaryError extends Error {
  constructor(code) { super(code); this.code = code; }
}

export function fail(code = "invalid_message") { throw new BoundaryError(code); }
export function record(value, required, optional = []) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail();
  const allowed = new Set([...required, ...optional]);
  if (required.some((key) => !Object.hasOwn(value, key)) || Object.keys(value).some((key) => !allowed.has(key))) fail();
  return value;
}
export function text(value, max = 8192) {
  if (typeof value !== "string" || value.length > max) fail();
  return value;
}
export function id(value) { if (!HEX_ID.test(text(value, 64))) fail(); return value; }
export function tabId(value) { if (!Number.isSafeInteger(value) || value < 0) fail(); return value; }
export function epoch(value) { if (!Number.isSafeInteger(value) || value < 1) fail(); return value; }
export function monotonic(value) { if (!Number.isFinite(value) || value < 0 || value > 1e15) fail("invalid_deadline"); return value; }
export function messageSize(value, limit = MAX_MESSAGE_BYTES) {
  let encoded;
  try { encoded = JSON.stringify(value); } catch { fail(); }
  if (!encoded || encoder.encode(encoded).byteLength > limit) fail("message_too_large");
  return value;
}
export function allowedURL(value) {
  text(value, 8192);
  let url;
  try { url = new URL(value); } catch { fail("restricted_url"); }
  if (value === "about:blank") return value;
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) fail("restricted_url");
  return value;
}

export const DEBUGGER_METHODS = new Set([
  "Page.enable", "Page.getFrameTree", "Page.navigate", "Page.captureScreenshot",
  "Page.getLayoutMetrics", "Page.createIsolatedWorld", "Runtime.enable", "Runtime.evaluate",
  "Runtime.callFunctionOn", "DOM.enable", "DOM.getDocument", "DOM.getBoxModel", "DOM.resolveNode",
  "Input.dispatchMouseEvent", "Input.dispatchKeyEvent", "Input.insertText",
  "Emulation.setDeviceMetricsOverride", "Emulation.clearDeviceMetricsOverride", "Emulation.setFocusEmulationEnabled", "Accessibility.getFullAXTree",
]);

// Only the authenticated Browser owner can reach this future adapter transport.
// Arbitrary CDP/JavaScript is never accepted from runtime messages or webpages.
export function validateCommand(command) {
  if (!command || typeof command !== "object") fail();
  switch (command.name) {
    case "get_tabs": record(command, ["name"]); break;
    case "create_tab":
      record(command, ["name", "url", "active"]); allowedURL(command.url);
      if (typeof command.active !== "boolean") fail();
      break;
    case "activate_tab": case "close_tab": case "attach": case "detach":
      record(command, ["name", "tab_id"]); tabId(command.tab_id); break;
    case "debugger":
      record(command, ["name", "tab_id", "method", "params"]); tabId(command.tab_id);
      if (!DEBUGGER_METHODS.has(command.method)) fail("unsupported_method");
      if (!command.params || typeof command.params !== "object" || Array.isArray(command.params)) fail();
      if (command.method === "Page.navigate") allowedURL(command.params.url);
      break;
    default: fail("unsupported_command");
  }
  return command;
}

export function validateHostMessage(value) {
  messageSize(value);
  if (value?.protocol !== PROTOCOL) fail("unsupported_protocol");
  switch (value.type) {
    case "hello_ack":
      record(value, ["type", "protocol", "host_instance", "state"]); id(value.host_instance);
      if (value.state !== "enrollment_required") fail();
      break;
    case "reconnect_challenge":
      record(value, ["type", "protocol", "challenge"]); id(value.challenge); break;
    case "enrolled":
      record(value, ["type", "protocol", "binding_id", "epoch"]); id(value.binding_id); epoch(value.epoch); break;
    case "command":
      record(value, ["type", "protocol", "request_id", "binding_id", "epoch", "deadline_ms", "deadline_at_monotonic_ms", "command"]);
      if (!REQUEST_ID.test(text(value.request_id, 128))) fail();
      id(value.binding_id); epoch(value.epoch);
      if (!Number.isInteger(value.deadline_ms) || value.deadline_ms < 1 || value.deadline_ms > 30_000) fail("invalid_deadline");
      monotonic(value.deadline_at_monotonic_ms);
      validateCommand(value.command); break;
    case "disconnected":
      record(value, ["type", "protocol", "reason"]);
      if (!/^[a-z][a-z0-9_]{0,63}$/.test(value.reason)) fail();
      break;
    default: fail("unsupported_message");
  }
  return value;
}

export function enrollmentRequest(message, sender, extensionId, inIncognito) {
  record(message, ["type", "challenge"]);
  if (message.type !== "enroll") fail("unsupported_message");
  id(message.challenge);
  if (inIncognito || sender?.incognito || sender?.tab?.incognito || sender?.id !== extensionId) fail("enrollment_sender_denied");
  tabId(sender?.tab?.id);
  const page = `chrome-extension://${extensionId}/enroll.html`;
  const pages = [page, page + "?setup=1"];
  const expected = pages.map(base => base + "#" + message.challenge);
  // Chrome can omit a fragment from the sender projection. The live tab URL
  // below still has to carry the exact owner-issued challenge.
  if (!pages.includes(sender.url) && !expected.includes(sender.url)) fail("enrollment_sender_denied");
  return { challenge: message.challenge, tab_id: sender.tab.id };
}
