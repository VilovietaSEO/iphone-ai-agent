import { spawn as nodeSpawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { createSecretHider } from "./hide-secrets.mjs";
import { clientInfo, handshakeVersion } from "./mcp-client-info.mjs";
import { readJsonRpcLines } from "./read-json-rpc-lines.mjs";
import { readToolResult } from "./read-tool-result.mjs";

const largest = 8_000_000;
const startMs = 20_000;

export async function connectStdioServer({ command, args = [], env = {}, cwd, spawn = nodeSpawn, log = () => {} }) {
  const base = Object.fromEntries(["PATH", "HOME"].filter(name => process.env[name]).map(name => [name, process.env[name]]));
  const child = spawn(command, args, { shell: false, cwd, env: { ...base, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  log("An MCP server program was started.");
  const { hide, longest } = createSecretHider(Object.values(env));
  const tailBytes = 2000;
  const pending = new Map();
  const decoder = new StringDecoder("utf8");
  let buffer = "";
  let said = Buffer.alloc(0);
  let ended = null;
  let id = 0;
  let changed = false;

  const failure = message => {
    const heard = said.toString("utf8");
    const whole = said.length >= tailBytes + longest ? heard.slice(longest) : heard;
    const tail = hide(whole).slice(-tailBytes).trim();
    const shown = hide(message);
    return Object.assign(new Error(shown), { toolError: (tail ? `${shown} ${tail}` : shown).slice(0, 2000) });
  };
  const onParentExit = () => { try { child.kill(); } catch {} };
  process.once("exit", onParentExit);
  const finish = error => {
    process.removeListener("exit", onParentExit);
    if (ended) return;
    ended = error;
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
    try { child.kill(); } catch {}
  };
  const write = message => {
    if (ended) throw ended;
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  };
  const receive = message => {
    if (message.method === "notifications/tools/list_changed") changed = true;
    if (message.method && message.id !== undefined) {
      write(message.method === "ping" ? { id: message.id, result: {} } : { id: message.id, error: { code: -32601, message: "Not supported." } });
      return;
    }
    const entry = pending.get(message.id);
    if (!entry || message.method) return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.error || message.result === undefined) entry.reject(failure(String(message.error?.message ?? "The server did not answer the request.")));
    else entry.resolve(message.result);
  };

  child.stdin?.on?.("error", () => {});
  child.stderr?.on?.("data", chunk => { said = Buffer.concat([said, Buffer.from(chunk)]).subarray(-(tailBytes + longest)); });
  child.stdout.on("data", chunk => {
    buffer += decoder.write(Buffer.from(chunk));
    const read = readJsonRpcLines(buffer);
    buffer = read.rest;
    read.messages.forEach(receive);
    if (buffer.length > largest) finish(failure("The server sent a message that was too large."));
  });
  child.on("error", () => finish(failure("The program could not be started.")));
  child.on("exit", code => {
    log(`An MCP server program exited with code ${code}.`);
    finish(failure(`The program exited with code ${code}.`));
  });

  function send(method, params, timeoutMs) {
    return new Promise((resolve, reject) => {
      const requestId = ++id;
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(Object.assign(new Error("The server did not answer in time."), { name: "TimeoutError" }));
        finish(failure("The program did not answer in time."));
      }, timeoutMs);
      pending.set(requestId, { resolve, reject, timer });
      try { write({ id: requestId, method, params }); } catch (error) {
        pending.delete(requestId);
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  async function list() {
    changed = false;
    const found = [];
    let cursor;
    for (let page = 0; page < 25; page++) {
      const result = await send("tools/list", cursor ? { cursor } : {}, startMs);
      if (!Array.isArray(result.tools)) throw new Error("The server did not list its tools.");
      found.push(...result.tools.filter(tool => tool && typeof tool.name === "string"));
      cursor = result.nextCursor;
      if (!cursor || found.length >= 400) break;
    }
    return found.slice(0, 400);
  }

  try {
    const opened = await send("initialize", { protocolVersion: handshakeVersion, capabilities: {}, clientInfo }, startMs);
    write({ method: "notifications/initialized", params: {} });
    const tools = await list();
    return {
      tools,
      instructions: typeof opened.instructions === "string" && opened.instructions.trim() ? opened.instructions.trim().slice(0, 1500) : null,
      list,
      toolsChanged: () => changed,
      call: async (name, input, timeoutMs = 120_000) => readToolResult(await send("tools/call", { name, arguments: input }, timeoutMs), hide),
      isOpen: () => ended === null,
      close: () => finish(new Error("The program was stopped.")),
    };
  } catch (error) {
    finish(error);
    throw error;
  }
}
