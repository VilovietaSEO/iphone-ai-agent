const status = document.getElementById("status");
const connect = document.getElementById("connect");
const disconnect = document.getElementById("disconnect");
const contextNote = document.getElementById("context-note");
const copy = {
  disconnected: "This Chrome profile is disconnected.",
  connecting: "Connecting to Familiar on this Mac…",
  enrollment_required: "Connecting…",
  connected: "Connected.",
  incognito_unavailable: "Private windows are unavailable for this setup connection.",
  host_disconnected: "Reconnecting…",
  owner_disconnected: "Familiar ended this connection. Open browser setup to reconnect.",
  handshake_timed_out: "Familiar's Chrome helper did not finish connecting in time. Start a fresh verification in Familiar.",
  host_unavailable: "Chrome could not open Familiar's helper. Check that Familiar is installed and open, then retry setup.",
  host_start_failed: "Chrome could not start Familiar's helper. Open Familiar on this Mac and retry setup.",
  host_name_invalid: "Chrome rejected the helper registration. Return to Familiar's browser setup.",
  host_exited: "Reconnecting…",
  host_not_found: "Chrome could not find Familiar's helper. Open Familiar on this Mac and retry setup.",
  host_access_forbidden: "Chrome denied this extension access to Familiar's helper. Check the extension installed for this profile.",
  host_communication_failed: "Chrome could not communicate with Familiar's helper. Return to Familiar's browser setup.",
  ui_sender_denied: "This setup page could not be verified. Open a fresh setup page from Familiar.",
  enrollment_sender_denied: "This profile confirmation page could not be verified. Start a fresh verification in Familiar.",
  enrollment_target_unavailable: "Chrome could not identify this setup tab. Start a fresh verification in Familiar.",
  enrollment_already_sent: "This confirmation request was already sent. Check Familiar for its result.",
  enrollment_unavailable: "Profile confirmation did not complete. Start a fresh verification in Familiar.",
  enrollment_timed_out: "Profile confirmation timed out. Start a fresh verification in Familiar.",
  enrollment_replaced: "Familiar started a new setup request. Use its latest setup page.",
  connection_canceled: "Setup was canceled. Start again in Familiar when ready.",
  invalid_message: "The setup request was not recognized. Open a fresh setup page from Familiar.",
  unsupported_message: "The setup request was not recognized. Open a fresh setup page from Familiar.",
  protocol_denied: "The local connection response could not be verified. Return to Familiar's browser setup.",
  storage_unavailable: "Chrome could not read Familiar's setup data. Return to Familiar's browser setup.",
};
function render(result) {
  status.setAttribute("data-connected", String(result.state === "connected"));
  status.textContent = Object.hasOwn(copy, result.state) ? copy[result.state] : "Connection unavailable. Open Familiar on this Mac and try browser setup again.";
  contextNote.textContent = result.incognito ? "Open Chrome settings in a regular profile." : "";
  connect.disabled = result.incognito || ["connecting", "enrollment_required", "connected"].includes(result.state);
  disconnect.disabled = result.incognito || !["connecting", "enrollment_required", "connected"].includes(result.state);
}
const initialSetup = new URLSearchParams(location.search).get("setup") === "1";
const challenge = location.hash.slice(1);
let pendingChallenge = /^[a-f0-9]{64}$/.test(challenge) ? challenge : null;
const basePage = initialSetup ? "enroll.html?setup=1" : "enroll.html";
async function request(type, nonce) {
  try {
    const result = await chrome.runtime.sendMessage(nonce ? { type, challenge: nonce } : { type });
    render(result);
    if (type === "enroll" && result.ok) { pendingChallenge = null; history.replaceState(null, "", basePage); }
    return result;
  } catch { render({ state: "connection_unavailable" }); }
}
connect.addEventListener("click", () => { void request("connect"); });
disconnect.addEventListener("click", () => { void request("disconnect"); });
if (challenge === "connect" && !initialSetup) {
  await request("connect"); history.replaceState(null, "", basePage);
} else if (pendingChallenge) {
  // The explicit Connect in Familiar already authorized this one-time pairing.
  await request("enroll", pendingChallenge);
} else {
  history.replaceState(null, "", basePage); await request("status");
}
setInterval(() => { void request("status"); }, 1500);
