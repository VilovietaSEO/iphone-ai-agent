import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { lstat, realpath } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createConnection } from "node:net";
import { createInterface } from "node:readline";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const limit = 10;
const clean = (text, max) => (typeof text === "string" ? text.trim().slice(0, max) : "");
const idPattern = /^[a-z0-9][a-z0-9_-]{5,100}$/i;
class ChatProblem extends Error {}
const briefError = error => { throw new ChatProblem(error); };

const bridge = join(homedir(), ".aa-personal-assistant", "coding-chats");

function codexStdio(queue) {
  const appBinary = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";
  const command = queue && existsSync(appBinary) ? appBinary : "codex";
  const child = spawn(command, ["app-server", "--listen", "stdio://"],
    { stdio: ["pipe", "pipe", "ignore"] });
  const stream = createInterface({ input: child.stdout });
  return {
    listen(receive, closed) {
      child.once("error", closed);
      child.stdin.once("error", closed);
      stream.once("close", closed);
      stream.on("line", receive);
    },
    write(line) { child.stdin.write(line + "\n"); },
    close() { child.stdin.end(); stream.close(); child.kill(); },
  };
}

async function withCodex(queue, use) {
  const transport = codexStdio(queue);
  const waiting = new Map();
  let count = 0;
  let failed = false;
  const closed = () => {
    failed = true;
    for (const settle of waiting.values()) settle(null);
  };
  const write = data => { if (!failed) transport.write(JSON.stringify(data)); };
  transport.listen(line => {
    if (line.length > 1_000_000) return closed();
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const settle = waiting.get(message.id);
    if (settle && (message.error || Object.hasOwn(message, "result"))) settle(message.result ?? null);
    else if (message.id !== undefined && message.method) {
      write({ id: message.id, error: { code: -32601, message: "This client cannot approve actions." } });
    }
  }, closed);
  const call = (method, params = {}, timeout = 7000) => {
    if (failed) return Promise.resolve(null);
    const id = ++count;
    return new Promise(resolve => {
      const finish = result => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve(result);
      };
      const timer = setTimeout(() => finish(null), timeout);
      waiting.set(id, finish);
      write({ id, method, params });
    });
  };
  try {
    const initialized = await call("initialize", { clientInfo: { name: "iphone_agent", version: "0.1.0" },
      ...(queue ? { capabilities: { experimentalApi: true } } : {}) });
    if (!initialized) briefError("The local Codex App Server did not answer.");
    write({ method: "initialized" });
    return await use(call);
  } finally {
    transport.close();
  }
}

function metadata(id, title, project, updated, status) {
  return { id, title: clean(title, 160) || "Untitled", project: clean(project, 240),
    updated: Number.isFinite(updated) ? updated : 0, status: clean(status, 40) };
}

function excerpts(items) {
  let budget = 5000;
  const messages = [];
  for (const item of items.slice(-12).reverse()) {
    const text = clean(item.text, Math.min(1800, budget));
    if (!text) continue;
    messages.unshift({ role: item.role, text });
    budget -= text.length;
    if (!budget) break;
  }
  return messages;
}

const textBlocks = blocks => Array.isArray(blocks) ? blocks.filter(item => item.type === "text").map(item => item.text).join("\n")
  : typeof blocks === "string" ? blocks : "";

async function codex(request) {
  return withCodex(request.operation === "send", async call => {
    if (request.operation === "list") {
      const page = await call("thread/list", { limit, sortKey: "recency_at", modelProviders: [],
        sourceKinds: ["appServer", "cli", "vscode", "unknown"], archived: request.archived,
        ...(request.project ? { cwd: request.project } : {}),
        ...(request.query ? { searchTerm: request.query } : {}),
        ...(request.cursor ? { cursor: request.cursor } : {}) });
      if (!Array.isArray(page?.data)) briefError("Codex did not return a chat listing.");
      return { chats: page.data.filter(row => idPattern.test(row.id)).slice(0, limit).map(row =>
        metadata(row.id, row.name, row.cwd, row.updatedAt * 1000, row.status?.type)), next: page.nextCursor ?? null };
    }
    const thread = (await call("thread/read", { threadId: request.id, includeTurns: false }))?.thread;
    if (thread?.id !== request.id) briefError("Codex could not find that exact chat.");
    if (request.operation === "read") {
      const page = await call("thread/turns/list", { threadId: request.id, limit: 3, itemsView: "summary",
        ...(request.cursor ? { cursor: request.cursor } : {}) });
      if (!Array.isArray(page?.data)) briefError("This Codex store could not page the selected chat history.");
      const items = page.data.slice().reverse().flatMap(turn => turn.items ?? []).flatMap(item =>
        item.type === "userMessage" ? [{ role: "user", text: textBlocks(item.content) }]
          : item.type === "agentMessage" ? [{ role: "assistant", text: item.text }] : []);
      return { messages: excerpts(items), next: page.nextCursor ?? null };
    }
    // The queue is shared with the process that owns the thread. Never resume
    // the thread here or set a model, sandbox, working directory or approval policy.
    const queued = await call("thread/queue/add", { threadId: request.id, clientUserMessageId: request.messageId,
      input: [{ type: "text", text: request.message, text_elements: [] }],
    });
    if (!idPattern.test(queued?.queuedSubmission?.id ?? "")) {
      briefError("Codex did not confirm a queue receipt. Check the original chat before trying again.");
    }
    return { accepted: true, queued: true, receipt: queued.queuedSubmission.id };
  });
}

async function claudeChannel(request) {
  const directory = join(homedir(), ".aa-personal-assistant", "coding-chats", "claude");
  const path = join(directory, createHash("sha256").update(request.id).digest("hex").slice(0, 20) + ".sock");
  const [folder, socketFile] = await Promise.all([lstat(directory).catch(() => null), lstat(path).catch(() => null)]);
  if (!folder?.isDirectory() || folder.uid !== process.getuid() || (folder.mode & 0o077) ||
      !socketFile?.isSocket() || socketFile.uid !== process.getuid() || (socketFile.mode & 0o077)) {
    briefError("This Claude Code chat has not enabled an owner-local iPhone Agent channel.");
  }
  const receipt = await new Promise(resolve => {
    const socket = createConnection(path);
    let buffer = "";
    const finish = value => { resolve(value); socket.destroy(); };
    socket.setEncoding("utf8");
    socket.setTimeout(7000, () => finish(null));
    socket.on("error", () => finish(null));
    socket.on("end", () => finish(null));
    socket.once("connect", () => socket.write(JSON.stringify({
      session: request.id, id: request.messageId, message: request.message,
    }) + "\n"));
    socket.on("data", chunk => {
      buffer += chunk;
      if (buffer.length > 1024) return finish(null);
      if (!buffer.includes("\n")) return;
      try {
        const answer = JSON.parse(buffer);
        finish(answer?.accepted === true && answer?.receipt === request.messageId ? answer.receipt : null);
      } catch { finish(null); }
    });
  });
  if (!receipt) briefError("Claude Code did not confirm channel acceptance. Check the chosen chat before retrying.");
  return { accepted: true, receipt };
}

async function claude(request) {
  let sdk;
  try {
    const channel = join(bridge, "claude-chat-channel.mjs");
    const runtime = existsSync(channel) ? dirname(await realpath(channel)) : bridge;
    sdk = await import(pathToFileURL(join(runtime, "node_modules",
      "@anthropic-ai", "claude-agent-sdk", "sdk.mjs")).href);
  } catch {
    briefError("Run iphone-ai-agent setup-claude-chat on the computer running Claude Code to restore its chat dependencies.");
  }
  const scope = request.project ? { dir: request.project } : {};
  if (request.operation === "list") {
    const offset = Number(request.cursor ?? "0");
    if (!Number.isSafeInteger(offset) || offset < 0) briefError("Invalid Claude history page.");
    const inspected = request.query ? 50 : limit;
    const rows = await sdk.listSessions({ ...scope, limit: inspected, offset });
    const query = request.query?.toLowerCase();
    const matches = rows.flatMap((row, index) => {
      if (!idPattern.test(row.sessionId)) return [];
      const title = row.customTitle ?? row.summary;
      return !query || (title ?? "").toLowerCase().includes(query) ? [{ index, row, title }] : [];
    });
    const page = matches.slice(0, limit);
    const next = matches.length > page.length ? offset + page.at(-1).index + 1
      : rows.length === inspected ? offset + inspected : null;
    return { chats: page.map(({ row, title }) => metadata(row.sessionId, title, row.cwd, row.lastModified)),
      next: next === null ? null : String(next) };
  }
  if (request.operation === "send") {
    const found = await sdk.getSessionInfo(request.id, scope);
    if (found?.sessionId !== request.id) briefError("Claude could not find that exact session.");
    return claudeChannel(request);
  }
  const offset = Number(request.cursor ?? "0");
  if (!Number.isSafeInteger(offset) || offset < 0) briefError("Invalid Claude message page.");
  const found = await sdk.getSessionInfo(request.id, scope);
  if (found?.sessionId !== request.id) briefError("Claude could not find that exact session.");
  const rows = await sdk.getSessionMessages(request.id, { ...scope, limit: 12, offset });
  return { messages: excerpts(rows.filter(row => row.type === "user" || row.type === "assistant").map(row =>
    ({ role: row.type, text: textBlocks(row.message?.content) }))), next: rows.length === 12 ? String(offset + 12) : null,
    order: "oldest-first" };
}

const request = JSON.parse(Buffer.from(codingChatPayload, "base64").toString("utf8"));
try {
  const result = await (request.agent === "codex" ? codex(request) : claude(request));
  console.log("AA_CHAT " + JSON.stringify(result));
} catch (error) {
  // Provider error details can contain private paths or message fragments.
  console.log("AA_CHAT " + JSON.stringify({ error: error instanceof ChatProblem
    ? error.message : "The coding chat request failed on that computer." }));
}
