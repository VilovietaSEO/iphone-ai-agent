import { photoAttachment, startRecording, voiceAttachment } from "./media.js";

const byId = id => document.getElementById(id);
const signIn = byId("sign-in");
const authFeedback = byId("auth-feedback");
const workspace = byId("workspace");
const feed = byId("feed");
const message = byId("message");
const chatFeedback = byId("chat-feedback");
const reminderFeedback = byId("reminder-feedback");
const mediaFeedback = byId("media-feedback");
const authButtons = [...byId("sign-in-form").querySelectorAll("button[type=submit]")];
const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
let signedIn = false;
let after = null;
let refreshing = false;
let pendingMessage;
let pendingReminder;
let installPrompt;
let editing;
let pushPublicKey;
let pushEnabled = false;
let attachment;
let recording;
let mediaVersion = 0;
let mediaBusy = false;
let sending = false;

async function request(path, body) {
  const response = await fetch(path, body === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (response.status === 401) showSignIn();
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The request could not be completed.");
  return data;
}

function showSignIn() {
  signedIn = false;
  after = null;
  pendingMessage = undefined;
  stopEditing();
  clearMedia();
  pushPublicKey = undefined;
  showPushState(false);
  workspace.hidden = true;
  signIn.hidden = false;
  byId("logout").hidden = true;
  byId("account").textContent = "";
  byId("gmail-feedback").hidden = true;
  byId("gmail-feedback").replaceChildren();
  byId("upcoming").replaceChildren();
  byId("message-form").reset();
  byId("reminder-form").reset();
  chatFeedback.textContent = "";
  reminderFeedback.textContent = "";
  const empty = byId("empty");
  empty.hidden = false;
  feed.replaceChildren(empty);
}

async function loadSession() {
  try {
    const status = await request("/api/session");
    byId("pairing").hidden = !status.setupRequired;
    byId("pairing-code").required = status.setupRequired;
    for (const button of authButtons) {
      button.hidden = !status.providers?.includes(button.value);
      button.disabled = false;
    }
    if (!status.signedIn) {
      if (signedIn) showSignIn();
      return;
    }
    signedIn = true;
    signIn.hidden = true;
    workspace.hidden = false;
    byId("logout").hidden = false;
    byId("gmail").hidden = !status.gmailEnabled;
    byId("account").textContent = status.email ?? "";
    const voiceSupported = Boolean(status.media?.voice && window.AudioContext && window.OfflineAudioContext);
    byId("pick-photo").hidden = !status.media?.photo || !window.createImageBitmap;
    byId("record-voice").hidden = !voiceSupported || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder;
    byId("pick-voice").hidden = !voiceSupported;
    byId("media-controls").hidden = ["pick-photo", "record-voice", "pick-voice"].every(id => byId(id).hidden);
    pushPublicKey = status.pushPublicKey;
    void refreshPushStatus();
    await refreshMessages();
  } catch {
    authFeedback.textContent = "The agent is unreachable. Check your connection and reload.";
  }
}

function renderEntry(entry) {
  const bubble = document.createElement("article");
  bubble.className = "bubble " + entry.role;
  const label = document.createElement("small");
  const name = { user: "You", assistant: "Assistant", reminder: "Reminder", notice: "Assistant" }[entry.role];
  label.textContent = name + " · " + when.format(entry.at);
  const text = document.createElement("p");
  text.textContent = entry.text;
  bubble.append(label, text);
  if (entry.role === "reminder" && entry.reminder_id) {
    const actions = document.createElement("div");
    actions.className = "reminder-actions";
    actions.append(reminderButton("Snooze 10 min", button =>
      changeReminder({ id: entry.reminder_id, revision: entry.reminder_revision }, "snooze", button, chatFeedback)));
    bubble.append(actions);
  }
  return bubble;
}

async function refreshMessages() {
  if (!signedIn || refreshing) return;
  refreshing = true;
  try {
    const { entries, pending } = await request(after === null ? "/api/messages" : "/api/messages?after=" + after);
    if (!signedIn) return;
    const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 96;
    byId("empty").hidden ||= entries.length > 0;
    for (const entry of entries) {
      feed.append(renderEntry(entry));
      after = entry.id;
    }
    const excess = feed.children.length - 241;
    for (let index = 0; index < excess; index++) feed.children[1].remove();
    if (nearBottom || entries.some(entry => entry.role === "user")) feed.scrollTop = feed.scrollHeight;
    chatFeedback.textContent = pending ? "Assistant is working…" : "";
  } catch (error) {
    if (signedIn) chatFeedback.textContent = error instanceof TypeError ? "Connection lost. Reconnecting…" : error.message;
  } finally {
    refreshing = false;
  }
}

byId("sign-in-form").addEventListener("submit", async event => {
  event.preventDefault();
  const provider = event.submitter?.value;
  if (!provider) return;
  for (const button of authButtons) button.disabled = true;
  authFeedback.textContent = "";
  try {
    const code = byId("pairing").hidden ? "" : byId("pairing-code").value.trim();
    const { url } = await request(`/auth/${provider}/start`, code ? { code } : {});
    location.assign(url);
  } catch (error) {
    authFeedback.textContent = error.message;
    for (const button of authButtons) button.disabled = false;
  }
});

byId("logout").addEventListener("click", async () => {
  try {
    await request("/api/logout", {});
    showSignIn();
    void currentPushSubscription().then(subscription => subscription?.unsubscribe()).catch(() => {});
    authFeedback.textContent = "Signed out.";
  } catch (error) {
    chatFeedback.textContent = error.message;
  }
});

byId("message-form").addEventListener("submit", async event => {
  event.preventDefault();
  const text = message.value.trim();
  if ((!text && !attachment) || sending || mediaBusy || recording) return;
  sending = true;
  updateMediaControls();
  if (pendingMessage?.text !== text || pendingMessage?.media !== attachment) {
    pendingMessage = { id: crypto.randomUUID(), text, ...(attachment ? { media: attachment } : {}) };
  }
  try {
    await request("/api/messages", pendingMessage);
    pendingMessage = undefined;
    if (message.value.trim() === text) message.value = "";
    clearMedia();
    await refreshMessages();
  } catch (error) {
    if (signedIn) chatFeedback.textContent = error.message;
  } finally {
    sending = false;
    updateMediaControls();
  }
});

message.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || (!message.value.trim() && !attachment)) return;
  event.preventDefault();
  const button = byId("message-form").querySelector("button");
  if (!button.disabled) byId("message-form").requestSubmit(button);
});

function updateMediaControls() {
  byId("send-message").disabled = sending || mediaBusy || Boolean(recording);
  for (const id of ["pick-photo", "pick-voice", "remove-media"]) byId(id).disabled = sending || mediaBusy || Boolean(recording);
  byId("record-voice").disabled = sending || mediaBusy;
  byId("record-voice").textContent = recording ? "Stop recording" : "Record voice";
  byId("remove-media").hidden = !attachment;
}

function clearMedia() {
  mediaVersion++;
  recording?.discard();
  recording = undefined;
  attachment = undefined;
  mediaBusy = false;
  mediaFeedback.textContent = "";
  updateMediaControls();
}

async function attachFile(prepare, file, version = ++mediaVersion) {
  if (!signedIn || version !== mediaVersion) return;
  mediaBusy = true;
  recording = undefined;
  attachment = undefined;
  mediaFeedback.textContent = "Preparing attachment…";
  updateMediaControls();
  try {
    const loaded = await prepare(file);
    if (signedIn && version === mediaVersion) {
      attachment = loaded;
      mediaFeedback.textContent = `${loaded.kind === "photo" ? "Photo" : "Voice note"} ready. It will be sent to the model provider when you tap Send.`;
    }
  } catch (error) {
    if (signedIn && version === mediaVersion) mediaFeedback.textContent = error.message || "The attachment could not be prepared.";
  } finally {
    if (version === mediaVersion) {
      mediaBusy = false;
      updateMediaControls();
    }
  }
}

for (const [pick, input, prepare] of [
  ["pick-photo", "photo-file", photoAttachment], ["pick-voice", "voice-file", voiceAttachment],
]) {
  byId(pick).addEventListener("click", () => byId(input).click());
  byId(input).addEventListener("change", event => {
    const file = event.currentTarget.files[0];
    event.currentTarget.value = "";
    if (file) void attachFile(prepare, file);
  });
}
byId("remove-media").addEventListener("click", clearMedia);
byId("record-voice").addEventListener("click", async () => {
  if (recording) {
    recording.stop();
    return;
  }
  const version = ++mediaVersion;
  mediaBusy = true;
  attachment = undefined;
  updateMediaControls();
  const failed = () => {
    if (version !== mediaVersion) return;
    recording = undefined;
    mediaBusy = false;
    mediaFeedback.textContent = "Recording is unavailable. Check microphone permission or upload a clip.";
    updateMediaControls();
  };
  try {
    const handle = await startRecording(file => void attachFile(voiceAttachment, file, version), failed);
    if (!signedIn || version !== mediaVersion) return handle.discard();
    recording = handle;
    mediaBusy = false;
    mediaFeedback.textContent = "Recording… up to 45 seconds.";
    updateMediaControls();
  } catch { failed(); }
});

function reminderButton(label, action) {
  const button = document.createElement("button");
  button.className = "subtle";
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", () => { void action(button); });
  return button;
}

async function loadReminders() {
  const { reminders } = await request("/api/reminders");
  if (!signedIn) return;
  byId("upcoming").replaceChildren(...reminders.map(reminder => {
    const item = document.createElement("li");
    const actions = document.createElement("div");
    actions.className = "reminder-actions";
    actions.append(
      reminderButton("Edit", () => editReminder(reminder)),
      reminderButton("Snooze 10 min", button => changeReminder(reminder, "snooze", button, reminderFeedback)),
      reminderButton("Cancel", button => changeReminder(reminder, "cancel", button, reminderFeedback)),
    );
    item.append(when.format(reminder.dueAt) + " · " + reminder.text, actions);
    return item;
  }));
}

function stopEditing() {
  editing = undefined;
  pendingReminder = undefined;
  byId("reminder-form").reset();
  byId("save-reminder").textContent = "Save reminder";
  byId("stop-editing").hidden = true;
}

function editReminder(reminder) {
  editing = reminder;
  pendingReminder = undefined;
  const due = new Date(reminder.dueAt);
  byId("reminder-time").value = new Date(reminder.dueAt - due.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  byId("reminder-text").value = reminder.text;
  byId("save-reminder").textContent = "Save changes";
  byId("stop-editing").hidden = false;
  byId("reminder-text").focus();
}

async function changeReminder(reminder, action, button, feedback) {
  button.disabled = true;
  try {
    await request("/api/reminders/change", { id: reminder.id, revision: reminder.revision, action });
    if (editing?.id === reminder.id) stopEditing();
    feedback.textContent = action === "snooze" ? "Snoozed for 10 minutes." : "Reminder canceled.";
    if (!byId("reminders").hidden) await loadReminders();
  } catch (error) {
    feedback.textContent = error.message;
    button.disabled = false;
  }
}

byId("stop-editing").addEventListener("click", stopEditing);

byId("show-reminders").addEventListener("click", async event => {
  const panel = byId("reminders");
  panel.hidden = !panel.hidden;
  event.currentTarget.setAttribute("aria-expanded", String(!panel.hidden));
  if (panel.hidden) return;
  try { await loadReminders(); } catch (error) { reminderFeedback.textContent = error.message; }
});

byId("reminder-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = event.submitter ?? form.querySelector("button");
  const text = byId("reminder-text").value.trim();
  const dueAt = new Date(byId("reminder-time").value).getTime();
  if (!text || !Number.isFinite(dueAt)) return;
  if (pendingReminder?.text !== text || pendingReminder.dueAt !== dueAt) pendingReminder = { id: crypto.randomUUID(), text, dueAt };
  button.disabled = true;
  try {
    if (editing) {
      await request("/api/reminders/change", { id: editing.id, revision: editing.revision, action: "edit", text, dueAt });
    } else await request("/api/reminders", pendingReminder);
    reminderFeedback.textContent = editing ? "Reminder updated." : "Reminder saved.";
    stopEditing();
    await loadReminders();
  } catch (error) {
    if (signedIn) reminderFeedback.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

function pushSupported() {
  return Boolean(pushPublicKey && navigator.serviceWorker && window.PushManager && window.Notification);
}

function showPushState(subscribed) {
  pushEnabled = subscribed;
  const button = byId("push-toggle");
  button.hidden = !pushSupported();
  button.textContent = subscribed ? "Turn off reminder notifications" : "Enable reminder notifications";
  button.setAttribute("aria-pressed", String(subscribed));
}

async function currentPushSubscription() {
  const registration = await navigator.serviceWorker?.getRegistration();
  return registration?.pushManager?.getSubscription();
}

async function refreshPushStatus() {
  showPushState(false);
  if (!pushSupported()) return;
  try {
    const subscription = await currentPushSubscription();
    if (!subscription || !signedIn) return;
    const { subscribed } = await request("/api/push/status", { endpoint: subscription.endpoint });
    if (signedIn) showPushState(subscribed);
  } catch { /* The owner can retry from the notifications button. */ }
}

byId("push-toggle").addEventListener("click", async event => {
  if (!pushSupported()) return;
  const button = event.currentTarget;
  button.disabled = true;
  try {
    if (pushEnabled) {
      const subscription = await currentPushSubscription();
      if (subscription) {
        await request("/api/push/unsubscribe", { endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      showPushState(false);
      reminderFeedback.textContent = "Notifications are off for this device.";
    } else {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Allow notifications in Chrome to receive reminder alerts.");
      const registration = await navigator.serviceWorker.ready;
      const key = Uint8Array.from(atob(pushPublicKey.replace(/-/g, "+").replace(/_/g, "/")), character => character.charCodeAt(0));
      let subscription = await registration.pushManager.getSubscription();
      const previous = subscription?.options.applicationServerKey;
      if (subscription && (!previous || new Uint8Array(previous).join(",") !== key.join(","))) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      if (!signedIn) return;
      const { endpoint, keys } = subscription.toJSON();
      await request("/api/push/subscribe", { endpoint, keys });
      showPushState(true);
      reminderFeedback.textContent = "Notifications are enabled for this device.";
    }
  } catch (error) {
    if (signedIn) reminderFeedback.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

byId("gmail").addEventListener("click", async () => {
  const feedback = byId("gmail-feedback");
  feedback.hidden = false;
  feedback.textContent = "Getting the Gmail consent link…";
  try {
    const { url } = await request("/api/gmail/connect", {});
    if (!signedIn) return;
    const target = new URL(url);
    const googleConsent = target.origin === "https://accounts.google.com" && target.pathname.startsWith("/o/oauth2/");
    if (!googleConsent && target.href !== "https://mcpscraper.dev/dashboard/integrations/google-mail") {
      throw new Error("Gmail returned an unexpected link.");
    }
    const link = document.createElement("a");
    link.href = target.href;
    link.rel = "noopener noreferrer";
    link.target = "_blank";
    link.textContent = "Open Gmail consent";
    feedback.replaceChildren(link);
  } catch (error) {
    if (signedIn) feedback.textContent = error.message;
  }
});

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener("appinstalled", () => { byId("install").hidden = true; });
byId("install").addEventListener("click", async () => {
  if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = undefined;
    await prompt.prompt();
  } else {
    byId("install-help").hidden = !byId("install-help").hidden;
  }
});
if (matchMedia("(display-mode: standalone)").matches) byId("install").hidden = true;
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

const error = new URLSearchParams(location.search).get("sign-in");
const authMessages = {
  expired: "The sign-in attempt expired. Please try again.",
  failed: "Sign-in could not be completed. Please try again.",
  owner: "Choose the account paired with this installation.",
};
authFeedback.textContent = authMessages[error] ?? "";
if (error) history.replaceState(null, "", "/");
void loadSession();
setInterval(() => { if (!document.hidden) void refreshMessages(); }, 3_000);
window.addEventListener("online", () => { void loadSession(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !signedIn) return;
  void refreshMessages();
  if (!byId("reminders").hidden) void loadReminders().catch(() => {});
});
