import { runProgram } from "./voice-messages.mjs";

export const presenceLevel = Object.freeze({ read: "read", full: "full" });

const ownerNumber = /^\+[1-9][0-9]{7,14}$/;
const typeOneCharacter = ["-e", "tell application \"Messages\" to activate",
  "-e", "tell application \"System Events\" to tell process \"Messages\" to keystroke \".\""];
const clearMessageBox = ["-e", "tell application \"Messages\" to activate",
  "-e", "tell application \"System Events\" to tell process \"Messages\"",
  "-e", "keystroke \"a\" using command down", "-e", "key code 51", "-e", "end tell"];

export function createPresence({
  owner, level = presenceLevel.full, run = runProgram, log = () => {}, recordFailure = () => {}, settleMs = 1_500, refreshMs = 8_000,
  canUseConsole,
  wait = ms => new Promise(resolve => setTimeout(resolve, ms)),
} = {}) {
  if (!ownerNumber.test(owner ?? "")) throw new Error("Invalid assistant owner number.");
  let conversationFailed = false;
  let consoleUnavailable = false;
  let typingFailed = false;
  let typingTimer;
  let refreshing;
  let typedSomething = false;

  async function openConversation() {
    if (conversationFailed) return false;
    if (canUseConsole && !(await canUseConsole())) {
      if (!consoleUnavailable) log("Messages presence is unavailable while the assistant account is away from the active Mac console.");
      consoleUnavailable = true;
      return false;
    }
    consoleUnavailable = false;
    const opened = await run("/usr/bin/open", ["imessage://" + owner], { timeout: 10_000 });
    if (opened.code !== 0) {
      conversationFailed = true;
      recordFailure("presence_open_failed");
      log("The owner's conversation could not be opened in Messages, so read receipts and reactions are off until the assistant restarts.");
      return false;
    }
    await wait(settleMs);
    return true;
  }

  async function typeIntoMessageBox() {
    if (typingFailed || canUseConsole && !(await canUseConsole())) return;
    const typed = await run("/usr/bin/osascript", typeOneCharacter, { timeout: 10_000 });
    if (typed.code === 0) {
      typedSomething = true;
      return;
    }
    typingFailed = true;
    recordFailure("typing_start_failed");
    log("The typing dots could not be shown, so they are off until the assistant restarts. The Messages window has to be on an unlocked screen.");
  }

  async function startTyping(shouldType) {
    if (level !== presenceLevel.full || typingTimer || !shouldType()) return;
    await typeIntoMessageBox();
    if (typingFailed || !shouldType()) return;
    typingTimer = setInterval(() => {
      if (!refreshing && shouldType()) {
        refreshing = typeIntoMessageBox().finally(() => { refreshing = undefined; });
      }
    }, refreshMs);
    typingTimer.unref?.();
  }

  async function stopTyping() {
    clearInterval(typingTimer);
    typingTimer = undefined;
    if (refreshing) await refreshing;
    if (!typedSomething || canUseConsole && !(await canUseConsole())) return;
    typedSomething = false;
    const cleared = await run("/usr/bin/osascript", clearMessageBox, { timeout: 10_000 });
    if (cleared.code !== 0) {
      recordFailure("typing_clear_failed");
      log("The placeholder typed for the typing dots could not be cleared from the Messages box. It was not sent.");
    }
  }

  return {
    async noticeOwnerText(shouldType = () => true) {
      const opened = await openConversation();
      if (opened) await startTyping(shouldType);
      return opened;
    },
    openConversation,
    stopTyping,
  };
}
