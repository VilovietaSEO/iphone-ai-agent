const byId = id => document.getElementById(id);
const signIn = byId("sign-in");
const authFeedback = byId("auth-feedback");
const workspace = byId("workspace");
const feed = byId("feed");
const message = byId("message");
const chatFeedback = byId("chat-feedback");
const reminderFeedback = byId("reminder-feedback");
const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
let signedIn = false;
let after = null;
let refreshing = false;
let pendingMessage;
let pendingReminder;
let installPrompt;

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
  pendingReminder = undefined;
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
    byId("google").disabled = false;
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
  byId("google").disabled = true;
  authFeedback.textContent = "";
  try {
    const code = byId("pairing").hidden ? "" : byId("pairing-code").value.trim();
    const { url } = await request("/auth/google/start", code ? { code } : {});
    location.assign(url);
  } catch (error) {
    authFeedback.textContent = error.message;
    byId("google").disabled = false;
  }
});

byId("logout").addEventListener("click", async () => {
  try {
    await request("/api/logout", {});
    showSignIn();
    authFeedback.textContent = "Signed out.";
  } catch (error) {
    chatFeedback.textContent = error.message;
  }
});

byId("message-form").addEventListener("submit", async event => {
  event.preventDefault();
  const text = message.value.trim();
  if (!text) return;
  const button = event.submitter ?? event.currentTarget.querySelector("button");
  button.disabled = true;
  if (pendingMessage?.text !== text) pendingMessage = { id: crypto.randomUUID(), text };
  try {
    await request("/api/messages", pendingMessage);
    pendingMessage = undefined;
    if (message.value.trim() === text) message.value = "";
    await refreshMessages();
  } catch (error) {
    if (signedIn) chatFeedback.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

message.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || !message.value.trim()) return;
  event.preventDefault();
  const button = byId("message-form").querySelector("button");
  if (!button.disabled) byId("message-form").requestSubmit(button);
});

async function loadReminders() {
  const { reminders } = await request("/api/reminders");
  if (!signedIn) return;
  byId("upcoming").replaceChildren(...reminders.map(reminder => {
    const item = document.createElement("li");
    item.textContent = when.format(reminder.dueAt) + " · " + reminder.text;
    return item;
  }));
}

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
    await request("/api/reminders", pendingReminder);
    pendingReminder = undefined;
    form.reset();
    reminderFeedback.textContent = "Reminder saved.";
    await loadReminders();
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
  failed: "Google sign-in could not be completed. Please try again.",
  owner: "Choose the Google account paired with this installation.",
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
