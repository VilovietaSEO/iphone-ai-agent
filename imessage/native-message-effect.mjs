import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";

const styles = {
  confetti: "com.apple.messages.effect.CKConfettiEffect",
  loud: "com.apple.MobileSMS.expressivesend.loud",
};

const receiptRow = `
  SELECT m.is_delivered AS delivered, m.expressive_send_style_id AS style
  FROM message m
  JOIN chat_message_join j ON j.message_id = m.ROWID
  JOIN chat c ON c.ROWID = j.chat_id
  WHERE m.ROWID = ? AND c.ROWID = ? AND c.service_name = 'iMessage' AND m.is_from_me = 1
  LIMIT 2
`;

function invoke(helper, input, signal) {
  if (signal?.aborted) return Promise.resolve("not-sent");
  return new Promise(resolve => {
    const child = spawn(helper, ["--worker"], { env: {}, stdio: ["pipe", "pipe", "ignore"] });
    let output = "";
    let interrupted = false;
    const stop = () => {
      interrupted = true;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(stop, 15_000);
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted) stop();
    child.on("error", () => {});
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", part => {
      output += part;
      if (output.length > 512) stop();
    });
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(input));
    child.once("close", (code, killed) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      if (child.pid === undefined) resolve("not-sent");
      else if (interrupted || killed) resolve("unknown");
      else if (code === 2 && /^blocked_before_send [a-z_]+\s*$/u.test(output)) resolve("not-sent");
      else resolve("unknown");
    });
  });
}

export function createNativeMessageEffectSender({ helper, readHistory,
  databasePath = join(homedir(), "Library/Messages/chat.db"), dispatch = invoke, receiptTimeoutMs = 5_000 }) {
  if (!isAbsolute(helper) || typeof readHistory !== "function") throw new TypeError("Configure a native Messages helper and history reader.");
  return async ({ owner, chatId, rowid, text, effect, signal }) => {
    const style = Object.hasOwn(styles, effect) ? styles[effect] : undefined;
    if (!style || signal?.aborted) return "not-sent";
    let db;
    let attempted = false;
    try {
      db = new DatabaseSync(databasePath, { readOnly: true, timeout: 100 });
      const watermark = db.prepare("SELECT max(ROWID) AS newest FROM message").get()?.newest;
      const lookup = db.prepare(receiptRow);
      if (!Number.isSafeInteger(watermark) || watermark < rowid || signal?.aborted) return "not-sent";
      attempted = true;
      if (await dispatch(helper, { recipient: owner, effect, text }, signal) === "not-sent") return "not-sent";

      // A consumed draft is not a delivery receipt. Read only new rows in the same chat.
      const giveUp = AbortSignal.timeout(receiptTimeoutMs);
      const deadline = signal ? AbortSignal.any([signal, giveUp]) : giveUp;
      while (!deadline.aborted) {
        const rows = await readHistory(chatId, deadline);
        const candidates = rows.filter(row => Number.isSafeInteger(row.id) && row.id > watermark &&
          row.chat_id === chatId && row.is_from_me === true && row.is_group === false && row.text === text);
        if (candidates.length > 1) return "unknown";
        if (candidates.length === 1) {
          const found = lookup.all(candidates[0].id, chatId);
          if (found.length === 1 && found[0].style === style && found[0].delivered === 1) return "accepted";
        }
        await delay(250, undefined, { signal: deadline });
      }
    } catch {
      // Inaccessible history can prevent dispatch, or leave an attempted send unresolved.
    } finally {
      db?.close();
    }
    return attempted ? "unknown" : "not-sent";
  };
}
