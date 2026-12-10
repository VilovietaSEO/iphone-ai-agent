import { credentialEntry } from "./credential-intake.mjs";
import { execFile, spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { writeMessageAttachment } from "./write-message-attachment.mjs";
import { effectText } from "./message-effect.mjs";
import { createNativeMessageEffectSender } from "./native-message-effect.mjs";

import {
  directSendArgs, executiveTextPrefix, imessagePhonePattern,
} from "./routing.mjs";
const run = promisify(execFile);
const forceStopDelayMs = 250;
const childSettlementTimeoutMs = 2_000;
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const isRowId = value => Number.isSafeInteger(value) && value > 0;

export function decodeWatchFrame(line) {
  let row;
  try {
    row = JSON.parse(line);
  } catch {
    return { kind: "malformed" };
  }
  if (!isRecord(row)) return { kind: "malformed" };
  // A named stream record other than "message" is outside the message feed.
  if (row.type && typeof row.type === "string" && row.type !== "message") return { kind: "irrelevant" };
  if ((row.type && row.type !== "message") || !isRowId(row.id) || !isRowId(row.chat_id) ||
      typeof row.sender !== "string" || typeof row.text !== "string" ||
      typeof row.is_from_me !== "boolean" || typeof row.is_group !== "boolean") return { kind: "malformed" };
  return { kind: "message", row };
}

export function assistantText(row, owner, directAfter = 0) {
  if (!isRecord(row) || !isRowId(row.id) || !isRowId(row.chat_id) ||
      (row.type && row.type !== "message") || row.is_from_me !== false || row.is_group !== false || row.sender !== owner ||
      typeof row.text !== "string") return null;
  const text = row.text.replaceAll("\uFFFC", "").trim();
  if (!text || (row.id <= directAfter && !executiveTextPrefix.test(text))) return null;
  const body = text.replace(executiveTextPrefix, "").trim();
  return (body.length <= 12_000 ? body : `${body.slice(0, 12_000)}\n[The runtime cut this text off here at 12,000 characters.]`) ||
    "Briefly explain how to text the executive assistant and give two examples.";
}

export function emptyOwnerMessage(row, owner, directAfter = 0) {
  return isRecord(row) && isRowId(row.id) && isRowId(row.chat_id) && !(row.type && row.type !== "message") &&
    row.is_from_me === false && row.is_group === false && row.sender === owner && typeof row.text === "string" &&
    row.id > directAfter && !row.text.replaceAll("￼", "").trim();
}

export function ownerRoute(watchEvent, { owner, directAfter = 0, voice, media, signal } = {}) {
  const body = assistantText(watchEvent, owner, directAfter);
  if (body !== null) {
    if (credentialEntry(body)) return body;
    return media ? { ownerText: body, find: async () => (await media.find(watchEvent, body, { signal }).catch(() => null)) ?? { text: async () => body } } : body;
  }
  if (!(voice || media) || !emptyOwnerMessage(watchEvent, owner, directAfter)) return null;
  return { find: async () => (voice ? await voice.find(watchEvent, { signal }).catch(() => null) : null) ??
    (media ? await media.find(watchEvent, "", { signal }) : null) };
}

export const tapbacks =["like", "love", "laugh", "emphasis", "question", "dislike"];

export function tapbackFailureReason(failure) {
  const reported = `${failure?.stderr ?? ""}\n${failure?.stdout ?? ""}\n${failure?.message ?? ""}`;
  if (reported.includes("-1743")) return "macOS has not allowed this program to control Messages. Check Automation in Privacy & Security";
  if (reported.includes("-1728") || /assistive access/i.test(reported)) return "macOS has not allowed this program assistive access. Check Accessibility in Privacy & Security";
  if (failure?.name === "AbortError") return "the assistant was stopping";
  if (failure?.killed || failure?.signal || failure?.code === "ETIMEDOUT") {
    return "the Messages window did not respond in time, which usually means this Mac's screen is locked or another user is on screen";
  }
  return "the Messages tool reported an error";
}

export function macMessages(binary, owner, { intakeSignal, effectSignal, nativeEffectHelper, sendNativeEffect, log = () => {} } = {}) {
  if (!imessagePhonePattern.test(owner)) throw new Error("Invalid assistant owner number.");
  const pending = new Set();

  function track(operation) {
    pending.add(operation);
    const release = () => pending.delete(operation);
    void operation.then(release, release);
    return operation;
  }

  function trackChildClose(child, signal, timeout) {
    const isRunning = () => child.pid !== undefined && child.exitCode === null && child.signalCode === null;
    const forceStop = () => {
      if (isRunning()) child.kill("SIGKILL");
    };
    let forceTimer;
    if (timeout !== undefined) forceTimer = setTimeout(forceStop, timeout + forceStopDelayMs);
    const escalate = () => {
      clearTimeout(forceTimer);
      if (isRunning()) forceTimer = setTimeout(forceStop, forceStopDelayMs);
    };
    signal?.addEventListener("abort", escalate, { once: true });
    const closed = track(new Promise(resolve => {
      child.once("close", () => {
        clearTimeout(forceTimer);
        signal?.removeEventListener("abort", escalate);
        resolve();
      });
    }));
    return { closed, escalate };
  }

  async function runCommand(args, timeout, signal) {
    signal?.throwIfAborted();
    const result = run(binary, args, {
      signal, timeout, maxBuffer: 65_536, env: { PATH: process.env.PATH, HOME: process.env.HOME },
    });
    const { closed } = trackChildClose(result.child, signal, timeout);
    try {
      return await result;
    } finally {
      // execFile can reject on abort before the process has exited.
      await closed;
    }
  }

  async function directChat(chatId, signal) {
    const { stdout } = await runCommand(["group", "--chat-id", String(chatId), "--json"], 10_000, signal);
    const chat = JSON.parse(stdout);
    if (!isRecord(chat) || typeof chat.service !== "string" || typeof chat.is_group !== "boolean") {
      throw new Error("Messages chat verification returned an invalid response.");
    }
    return chat.service === "iMessage" && chat.is_group === false;
  }

  async function latestIsOwnerMessage(chatId, rowid, signal) {
    const latest = await runCommand(["history", "--chat-id", String(chatId), "--limit", "1", "--no-contacts", "--json"], 4_000, signal);
    const candidate = JSON.parse(latest.stdout.trim());
    return candidate.id === rowid && candidate.chat_id === chatId && candidate.is_from_me === false &&
      candidate.is_group === false && candidate.sender === owner;
  }

  const nativeEffect = sendNativeEffect ?? (nativeEffectHelper ? createNativeMessageEffectSender({
    helper: nativeEffectHelper,
    async readHistory(chatId, signal) {
      const result = await runCommand(["history", "--chat-id", String(chatId), "--limit", "12", "--no-contacts", "--json"], 3_000, signal);
      return result.stdout.trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
    },
  }) : undefined);

  return {
    ...(typeof nativeEffect === "function" ? {
      async sendEffect({ chatId, rowid, text, effect, signal }) {
        const composed = effectText({ text, effect });
        if (!isRowId(chatId) || !isRowId(rowid) || !composed) return "not-sent";
        const signals = [effectSignal, signal].filter(Boolean);
        const deadline = signals.length ? AbortSignal.any(signals) : undefined;
        try {
          if (deadline?.aborted || !await directChat(chatId, deadline) ||
              !await latestIsOwnerMessage(chatId, rowid, deadline) || deadline?.aborted) return "not-sent";
        } catch {
          return "not-sent";
        }
        try {
          const result = await track(Promise.resolve(nativeEffect({ ...composed, owner, chatId, rowid, signal: deadline })));
          return result === "accepted" || result === "not-sent" ? result : "unknown";
        } catch {
          return "unknown";
        }
      },
    } : {}),
    async react(chatId, reaction, rowid) {
      if (!isRowId(chatId) || !isRowId(rowid) || !tapbacks.includes(reaction)) return false;
      try {
        if (!await latestIsOwnerMessage(chatId, rowid, effectSignal)) return "unavailable";
        await runCommand(["react", "--chat-id", String(chatId), "--reaction", reaction, "--json"], 20_000, effectSignal);
        return true;
      } catch (tapbackFailure) {
        log(`A tapback was not sent: ${tapbackFailureReason(tapbackFailure)}.`);
        return false;
      }
    },
    async verifyChat(id) {
      return directChat(id, intakeSignal);
    },
    async send(text, attachment, { chatId } = {}) {
      effectSignal?.throwIfAborted();
      let directory;
      let finishCleanup;
      try {
        let file;
        if (attachment) {
          directory = await mkdtemp(join(tmpdir(), "aa-assistant-"));
          effectSignal?.throwIfAborted();
          try {
            file = await writeMessageAttachment(directory, attachment);
          } catch (error) {
            effectSignal?.throwIfAborted();
            if (typeof attachment.markdown !== "string") throw error;
            file = join(directory, "iPhone AI Agent.md");
            await writeFile(file, attachment.markdown, { mode: 0o600 });
            if (text) text = "I couldn't format the document. I attached the Markdown.";
          }
        }
        const args = directSendArgs(owner, text).filter(arg => arg !== "--text=");
        if (chatId !== undefined) {
          if (!isRowId(chatId)) throw new Error("Invalid verified Messages chat.");
          args.splice(1, 2, "--chat-id", String(chatId));
        }
        if (file) {
          args.push("--file", file);
          // Keep the offered file until the child closes, then wait for its cleanup at shutdown.
          track(new Promise(resolve => { finishCleanup = resolve; }));
        }
        const { stdout } = await runCommand(args, 40_000, effectSignal);
        const response = JSON.parse(stdout);
        if (response.status !== "sent") throw new Error("Message send unconfirmed.");
      } finally {
        if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {});
        finishCleanup?.();
      }
    },
    async settleChildren() {
      let timer;
      try {
        await Promise.race([
          Promise.allSettled([...pending]),
          new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(new Error("Messages subprocess cleanup timed out.")), childSettlementTimeoutMs);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    async watch(cursor, handler, signal, onMalformed = () => {}) {
      if (signal.aborted) return;
      const since = cursor === null ? [] : ["--since-rowid", String(cursor || -1)];
      const watcher = spawn(binary, ["watch", "--json", ...since], {
        stdio: ["ignore", "pipe", "ignore"], signal,
        env: { PATH: process.env.PATH, HOME: process.env.HOME },
      });
      const { closed, escalate } = trackChildClose(watcher, signal);
      // Spawn failure and abort can emit "error" before the stdio closes.
      watcher.on("error", () => {});
      const lines = createInterface({ input: watcher.stdout });
      let reportedMalformed = false;
      try {
        for await (const line of lines) {
          if (signal.aborted) break;
          const decodedWatchFrame = decodeWatchFrame(line);
          if (decodedWatchFrame.kind === "message") {
            await handler(decodedWatchFrame.row);
          } else if (decodedWatchFrame.kind === "malformed" && !reportedMalformed) {
            reportedMalformed = true;
            onMalformed();
          }
        }
        if (!signal.aborted) throw new Error("Messages watcher stopped unexpectedly.");
      } finally {
        lines.close();
        if (!watcher.killed) {
          watcher.kill();
          escalate();
        }
        await closed;
      }
    },
  };
}
