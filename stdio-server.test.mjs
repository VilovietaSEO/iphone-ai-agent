import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { connectStdioServer } from "./adapters/connect-stdio-server.mjs";
import { createServers } from "./adapters/mcp-servers.mjs";
import { readJsonRpcLines } from "./adapters/read-json-rpc-lines.mjs";

const tools = [{ name: "lookup", description: "Look something up." }, { name: "change", description: "Change something." }];

function fakeProgram(answer) {
  const child = new EventEmitter();
  const sent = [];
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.killed = 0;
  child.kill = () => { child.killed++; };
  child.stdin = { on() {}, write(line) {
    const message = JSON.parse(line);
    sent.push(message);
    for (const reply of answer(message) ?? []) setImmediate(() => child.stdout.emit("data", Buffer.from(`${JSON.stringify({ jsonrpc: "2.0", ...reply })}\n`)));
  } };
  return { child, sent };
}

const standard = message => {
  if (message.method === "initialize") return [{ id: message.id, result: { protocolVersion: "2025-06-18", instructions: "Look before you change." } }];
  if (message.method === "tools/list") return [{ id: message.id, result: message.params.cursor ? { tools: [tools[1]] } : { tools: [tools[0]], nextCursor: "more" } }];
  if (message.method === "tools/call" && message.params.name === "change") return [{ id: message.id, result: { isError: true, content: [{ type: "text", text: "no such record" }] } }];
  if (message.method === "tools/call") return [{ id: message.id, result: { content: [{ type: "text", text: JSON.stringify({ found: message.params.arguments.q }) }] } }];
  return [];
};

const open = (answer = standard, options = {}) => {
  const made = fakeProgram(answer);
  const calls = [];
  return connectStdioServer({ command: "fake-server", args: ["--quiet"], env: { FAKE_KEY: "secret-value" }, spawn: (...call) => (calls.push(call), made.child), ...options })
    .then(link => ({ link, ...made, calls }));
};

test("readJsonRpcLines splits two messages and keeps the unfinished remainder", () => {
  const read = readJsonRpcLines('{"jsonrpc":"2.0","id":1,"result":{}}\n{"jsonrpc":"2.0","method":"ping"}\n{"jsonrpc":"2.0","id":');
  assert.deepEqual(read.messages.map(message => message.id ?? message.method), [1, "ping"]);
  assert.equal(read.rest, '{"jsonrpc":"2.0","id":');
  assert.equal(read.skipped, 0);
});

test("a malformed line or a message that is not JSON-RPC is skipped and counted", () => {
  const read = readJsonRpcLines('not json\n{"id":1}\n{"jsonrpc":"2.0","id":2,"result":{}}\n');
  assert.deepEqual(read.messages.map(message => message.id), [2]);
  assert.equal(read.skipped, 2);
  assert.equal(read.rest, "");
});

test("the handshake goes initialize, initialized, then tools/list, and the program runs with no shell and a minimal environment", async () => {
  const { link, sent, calls } = await open();
  assert.deepEqual(sent.map(message => message.method), ["initialize", "notifications/initialized", "tools/list", "tools/list"]);
  assert.equal(sent[1].id, undefined, "the initialized message is a notification");
  assert.equal(sent[0].params.clientInfo.name, "executive-text");
  assert.equal(link.instructions, "Look before you change.");
  const [command, args, options] = calls[0];
  assert.deepEqual([command, args, options.shell], ["fake-server", ["--quiet"], false]);
  assert.deepEqual(Object.keys(options.env).sort(), ["FAKE_KEY", "HOME", "PATH"]);
  assert.equal(options.env.FAKE_KEY, "secret-value");
});

test("tools are listed page by page by following the cursor", async () => {
  const { link } = await open();
  assert.deepEqual(link.tools.map(tool => tool.name), ["lookup", "change"]);
  assert.deepEqual((await link.list()).map(tool => tool.name), ["lookup", "change"]);
});

test("a successful call returns the parsed result", async () => {
  const { link, sent } = await open();
  assert.deepEqual(await link.call("lookup", { q: "renewal" }), { found: "renewal" });
  assert.deepEqual(sent.at(-1).params, { name: "lookup", arguments: { q: "renewal" } });
});

test("an isError result becomes a toolError", async () => {
  const { link } = await open();
  await assert.rejects(link.call("change", {}), error => error.toolError === "no such record");
});

test("a call that is not answered in time rejects and kills the program", async () => {
  const { link, child } = await open(message => (message.method === "tools/call" ? [] : standard(message)));
  await assert.rejects(link.call("lookup", {}, 30), error => error.name === "TimeoutError");
  assert.equal(child.killed >= 1, true);
});

test("a link reports that it has ended after the program crashes", async () => {
  const { link, child } = await open();
  assert.equal(link.isOpen(), true);
  child.emit("exit", 1);
  assert.equal(link.isOpen(), false);
});

test("a saved command server is connected again on the next call after its program crashed", async () => {
  const made = [];
  const spawn = () => {
    const program = fakeProgram(message => (message.method === "tools/call" && made.length === 1 ? (setImmediate(() => program.child.emit("exit", 1)), []) : standard(message)));
    made.push(program);
    return program.child;
  };
  const servers = createServers({ connectStdio: options => connectStdioServer({ ...options, spawn }), findExecutable: async () => true });
  assert.equal((await servers.add({ name: "notes", command: "fake-server" })).tools, 2);
  await assert.rejects(servers.call("notes__lookup", { q: "one" }, 5000));
  assert.deepEqual(await servers.call("notes__lookup", { q: "two" }, 5000), { found: "two" });
  assert.equal(made.length, 2);
});
