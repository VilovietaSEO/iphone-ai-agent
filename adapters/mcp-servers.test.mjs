import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectServer, createServers, serverTools, withServers } from "./mcp-servers.mjs";
import { createToolbox } from "../assistant/create-toolbox.mjs";

const tools = [
  { name: "searchPages", description: "Search pages by words.", inputSchema: { type: "object", properties: { query: { type: "string" } } }, annotations: { readOnlyHint: true } },
  { name: "create-page", description: "Create a page.", inputSchema: { type: "object", properties: { title: { type: "string" } } } },
];
const json = (body, headers = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...headers } });
const stream = body => new Response(`event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\nevent: message\ndata: ${JSON.stringify(body)}\n\n`,
  { status: 200, headers: { "content-type": "text/event-stream" } });

function olderServer(seen = []) {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ method: body.method, headers: init.headers, params: body.params });
    if (body.method === "server/discover") return new Response("Unsupported protocol version", { status: 400 });
    if (body.method === "initialize") {
      return json({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "notes" }, instructions: "Search before you create." } }, { "mcp-session-id": "s1" });
    }
    if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (init.headers["mcp-session-id"] !== "s1") return new Response("Session not found", { status: 404 });
    if (body.method === "tools/list") return stream({ jsonrpc: "2.0", id: body.id, result: { tools } });
    if (body.params.name === "broken") return stream({ jsonrpc: "2.0", id: body.id, result: { isError: true, content: [{ type: "text", text: "title is required" }] } });
    return stream({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: JSON.stringify({ ran: body.params.name, with: body.params.arguments }) }] } });
  };
}

function newestServer(seen = []) {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ method: body.method, headers: init.headers, params: body.params });
    if (init.headers["x-api-key"] !== "k-123") return new Response("no", { status: 401 });
    if (body.method === "server/discover") return json({ jsonrpc: "2.0", id: body.id, result: { instructions: "Pages live here." } });
    if (body.method === "tools/list") return json({ jsonrpc: "2.0", id: body.id, result: body.params.cursor ? { tools: [tools[1]] } : { tools: [tools[0]], nextCursor: "next" } });
    return json({ jsonrpc: "2.0", id: body.id, result: { structuredContent: { ran: body.params.name } } });
  };
}

test("a server that still opens with a handshake and answers as an event stream is connected, listed and called", async () => {
  const seen = [];
  const link = await connectServer({ url: "https://notes.example/mcp", request: olderServer(seen) });
  assert.deepEqual(link.tools.map(tool => tool.name), ["searchPages", "create-page"]);
  assert.equal(link.instructions, "Search before you create.");
  assert.deepEqual(seen.map(item => item.method), ["server/discover", "initialize", "notifications/initialized", "tools/list"]);
  assert.equal(seen[1].headers["mcp-protocol-version"], undefined, "the handshake itself names no version in a header");
  assert.equal(seen[3].headers["mcp-protocol-version"], "2025-03-26", "afterwards every request uses the version the server chose");
  assert.equal(seen[3].params._meta, undefined);
  assert.deepEqual(await link.call("searchPages", { query: "renewal" }), { ran: "searchPages", with: { query: "renewal" } });
  await assert.rejects(link.call("broken", {}), error => error.toolError === "title is required");
});

test("a server on the newest protocol is read without a handshake, page by page, with the key in the header it asked for", async () => {
  const seen = [];
  const link = await connectServer({ url: "https://pages.example/mcp", header: { name: "x-api-key", value: "k-123" }, request: newestServer(seen) });
  assert.deepEqual(link.tools.map(tool => tool.name), ["searchPages", "create-page"]);
  assert.equal(link.instructions, "Pages live here.");
  assert.deepEqual(seen.map(item => item.method), ["server/discover", "tools/list", "tools/list"]);
  assert.equal(seen[1].params._meta["io.modelcontextprotocol/protocolVersion"], "2026-07-28");
  assert.deepEqual(await link.call("create-page", { title: "x" }), { ran: "create-page" });
});

test("an added server is kept across restarts, its tools are named under it, and its key never leaves the saved file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aa-servers-"));
  const servers = createServers({ dir, request: newestServer() });
  assert.match((await servers.add({ name: "Pages", url: "http://pages.example/mcp" })).error, /https/);
  assert.match((await servers.add({ name: "Pages", url: "https://pages.example/mcp" })).error, /asked for a sign-in/);
  assert.deepEqual(servers.catalog(), [], "a server that could not be connected is not kept");

  const added = await servers.add({ name: "Pages", url: "https://pages.example/mcp", key: "k-123", keyHeader: "X-API-Key" });
  assert.deepEqual([added.connected, added.reads, added.changes], ["Pages", ["pages__search_pages"], ["pages__create_page"]]);
  assert.deepEqual(servers.catalog().map(tool => [tool.name, tool.kind]), [["pages__search_pages", "read"], ["pages__create_page", "write"]],
    "a tool the server does not mark read-only counts as one that changes something");
  assert.match(servers.catalog()[0].description, /^Pages: Search pages/);
  assert.match((await servers.add({ name: "pages", url: "https://other.example/mcp" })).error, /already connected/);
  assert.equal((await stat(join(dir, "servers.json"))).mode & 0o777, 0o600);
  assert.match(await readFile(join(dir, "servers.json"), "utf8"), /k-123/);
  assert.doesNotMatch(JSON.stringify([servers.list(), servers.notes(), added]), /k-123/);
  assert.match(servers.notes()[0], /Pages server says[\s\S]*begin with pages__\.\nPages live here\./);

  const later = createServers({ dir, request: newestServer() });
  await later.ready();
  assert.deepEqual(later.catalog().map(tool => tool.name), ["pages__search_pages", "pages__create_page"]);
  assert.deepEqual(await later.call("pages__create_page", { title: "x" }), { ran: "create-page" });
  assert.deepEqual(await later.remove("Pages"), { removed: "Pages" });
  assert.deepEqual(later.catalog(), []);
  const after = createServers({ dir, request: newestServer() });
  await after.ready();
  assert.deepEqual(after.list(), []);
});

test("a longer connector ID saved by an older version still restores as a local MCP connection", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aa-servers-"));
  const id = "privatedbtools";
  const file = join(dir, "servers.json");
  const saved = JSON.stringify({ version: 1, servers: [{
    id, name: "Private database", url: "https://pages.example/mcp",
    header: { name: "x-api-key", value: "k-123" },
  }] });
  await writeFile(file, saved, { mode: 0o600 });

  const servers = createServers({ dir, request: newestServer() });
  await servers.ready();
  assert.deepEqual(await servers.call(`${id}__search_pages`, {}), { ran: "searchPages" });
  assert.equal(await readFile(file, "utf8"), saved);
  assert.deepEqual(await servers.remove("Private database"), { removed: "Private database" });
});

test("added tools sit in the same catalog and the same search as MCP Scraper's, and each call goes to its own server", async () => {
  const servers = createServers({ request: olderServer() });
  await servers.add({ name: "notes", url: "https://notes.example/mcp" });
  const calls = [];
  const main = [{ name: "search_serp", kind: "read", description: "Search Google.", inputSchema: { type: "object", properties: {} } }];
  const mcp = { catalog: main, instructions: "Google: search_serp.", call: async (name, args) => (calls.push(name), { from: "scraper", args }) };
  const hub = withServers(mcp, servers);
  assert.deepEqual(hub.catalog.map(tool => tool.name), ["search_serp", "notes__search_pages", "notes__create_page"]);
  assert.equal(hub.catalog, hub.catalog, "the joined list is built once, so the search index is not rebuilt on every read");
  assert.equal(hub.instructions, "Google: search_serp.");
  assert.deepEqual(await hub.call("search_serp", { q: "x" }), { from: "scraper", args: { q: "x" } });
  assert.deepEqual(await hub.call("notes__search_pages", { query: "x" }), { ran: "searchPages", with: { query: "x" } });
  assert.deepEqual(calls, ["search_serp"]);
  const box = createToolbox({ catalog: () => hub.catalog });
  assert.deepEqual(box.find("search pages by words").tools.map(tool => tool.name)[0], "notes__search_pages");
  assert.equal(box.find("select:notes__create_page").tools[0].kind, "write");
  await servers.remove("notes");
  await servers.add({ name: "notes", url: "https://notes.example/mcp", readOnly: true });
  assert.deepEqual(servers.catalog().map(tool => tool.kind), ["read", "read"], "when he says a server only looks things up, its unmarked tools count as reads");
  await servers.remove("notes");
  assert.deepEqual(hub.catalog.map(tool => tool.name), ["search_serp"]);
  assert.equal(box.get("notes__search_pages"), undefined, "a removed server's tools are gone from the search at once");
});

test("the tools for managing servers never show a key", async () => {
  const servers = createServers({ request: newestServer() });
  const [add, remove, list] = serverTools(servers);
  assert.equal(add.write && add.outward && remove.write && remove.outward, true, "connecting and disconnecting both wait for Alex to ask");
  assert.doesNotMatch(add.describe({ name: "Pages", url: "https://pages.example/mcp", key: "k-123" }), /k-123/);
  assert.ok(add.schema.safeParse({ name: "Pages", url: "https://pages.example/mcp", key: "k-123", keyHeader: "x-api-key" }).success);
  assert.equal(add.schema.safeParse({ name: "Pages", url: "https://pages.example/mcp", key: "k", keyHeader: "mcp-session-id" }).success, false);
  await add.run({ name: "Pages", url: "https://pages.example/mcp", key: "k-123", keyHeader: "x-api-key" });
  assert.deepEqual((await list.run({})).servers, [{ name: "Pages", kind: "remote", address: "https://pages.example/mcp", prefix: "pages__", tools: 2, usesKey: true }]);
});

const programTools = [{ name: "lookUp", description: "Look a record up.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } }];
const fakeProgram = (opened = []) => async options => {
  opened.push(options);
  return { tools: programTools, instructions: null, list: async () => programTools, call: async name => ({ ran: name }), close() {} };
};
const savedKeys = { has: name => name === "NOTES_KEY", value: () => "secret-value-1" };

test("a command server's tools are listed as its id and the tool name", async () => {
  const servers = createServers({ connectStdio: fakeProgram() });
  const added = await servers.add({ name: "Local", command: process.execPath, args: ["server.js"] });
  assert.deepEqual([added.connected, added.reads], ["Local", ["local__look_up"]]);
  assert.deepEqual(servers.catalog().map(tool => [tool.name, tool.kind]), [["local__look_up", "read"]]);
  assert.deepEqual(await servers.call("local__look_up", {}), { ran: "lookUp" });
  assert.deepEqual((await serverTools(servers)[2].run({})).servers.map(item => [item.kind, item.command]), [["command", process.execPath]]);
});

test("giving both an address and a command is refused, and so is a command when stdio servers are switched off", async () => {
  const servers = createServers({ connectStdio: fakeProgram(), request: newestServer() });
  assert.equal((await servers.add({ name: "Both", url: "https://pages.example/mcp", command: process.execPath })).error, "Give either an address or a command, not both.");
  assert.equal((await servers.add({ name: "Neither" })).error, "Give an address or a command.");
  assert.equal((await servers.add({ name: "Missing", command: "no-such-program-here" })).error, "That program is not installed.");
  assert.equal(serverTools(servers)[0].schema.safeParse({ name: "Local", command: "npx" }).success, true);
  assert.equal(serverTools(servers, undefined, { stdio: false })[0].schema.safeParse({ name: "Local", command: "npx" }).success, false);
  assert.match(serverTools(servers)[0].describe({ name: "Local", command: "npx", args: ["-y", "notes"] }), /^Connect the MCP server "Local" by running npx -y notes/);
});

test("a shell, env, sudo, osascript or a relative path as the command is refused", async () => {
  const servers = createServers({ connectStdio: fakeProgram() });
  for (const command of ["sh", "bash", "zsh", "fish", "env", "sudo", "osascript", "/bin/sh", "./server.js", "bin/server"]) {
    assert.match((await servers.add({ name: "Local", command })).error, /cannot be used|absolute path/, command);
  }
  assert.deepEqual(servers.catalog(), []);
});

test("a saved command server comes back after a restart with its key resolved from the saved credential and never written to the file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aa-servers-"));
  const opened = [];
  const servers = createServers({ dir, connectStdio: fakeProgram(opened), credentials: savedKeys });
  await servers.add({ name: "Local", command: process.execPath, args: ["server.js"], envCredentials: { NOTES_TOKEN: "NOTES_KEY" } });
  assert.equal((await servers.add({ name: "Other", command: process.execPath, envCredentials: { NOTES_TOKEN: "UNSAVED" } })).error, "No key is saved under UNSAVED. See credential_list.");
  const file = await readFile(join(dir, "servers.json"), "utf8");
  assert.match(file, /NOTES_KEY/);
  assert.doesNotMatch(file, /secret-value-1/);
  const later = createServers({ dir, connectStdio: fakeProgram(opened), credentials: savedKeys });
  await later.ready();
  assert.deepEqual(later.catalog().map(tool => tool.name), ["local__look_up"]);
  assert.deepEqual(opened.at(-1).env, { NOTES_TOKEN: "secret-value-1" });
  assert.deepEqual([opened.at(-1).command, opened.at(-1).args], [process.execPath, ["server.js"]]);
});

test("the approval text quotes each argument so an argument with spaces or a newline reads as one", () => {
  const [add] = serverTools(createServers({}));
  const text = add.describe({ name: "Local", command: "npx", args: ["-y", "two words", "line\nbreak", 'say "hi"', ""] });
  assert.match(text, /^Connect the MCP server "Local" by running npx -y "two words" "line\\nbreak" "say \\"hi\\"" ""/);
  assert.equal(text.includes("\n"), false);
});

const savedProgramFile = async server => {
  const dir = await mkdtemp(join(tmpdir(), "servers-"));
  await writeFile(join(dir, "servers.json"), JSON.stringify({ version: 1, servers: [{ id: "local", name: "Local", addedAt: 1, command: process.execPath, args: [], ...server }] }));
  return dir;
};

test("with command servers switched off a saved command server is not started at startup or on refresh", async () => {
  const opened = [];
  const dir = await savedProgramFile({});
  const servers = createServers({ dir, stdio: false, connectStdio: fakeProgram(opened) });
  await servers.ready();
  await servers.refresh();
  assert.equal(opened.length, 0);
  assert.match(servers.list()[0].problem, /switched off/);
  assert.match((await servers.add({ name: "More", command: process.execPath })).error, /switched off/);
});

test("a command server that offers no tools is closed before the error is returned", async () => {
  let closed = 0;
  const servers = createServers({ connectStdio: async () => ({ tools: [], instructions: null, list: async () => [], call: async () => ({}), close() { closed += 1; } }) });
  assert.match((await servers.add({ name: "Empty", command: process.execPath })).error, /offers no tools/);
  assert.equal(closed, 1);
});

test("a saved server whose key was removed is not started and the problem says which key", async () => {
  const opened = [];
  const dir = await savedProgramFile({ envCredentials: { NOTES_KEY: "GONE_KEY" } });
  const servers = createServers({ dir, credentials: savedKeys, connectStdio: fakeProgram(opened) });
  await servers.ready();
  assert.equal(opened.length, 0);
  assert.match(servers.list()[0].problem, /GONE_KEY/);
});

test("saved connectors use the same validation as new connectors before opening either transport", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aa-servers-validate-"));
  const file = join(dir, "servers.json");
  const persisted = JSON.stringify({ version: 1, servers: [
    { id: "badurl", name: "Bad URL", url: "invalid" },
    { id: "plaintext", name: "Plain HTTP", url: "http://example.test/mcp" },
    { id: "userinfo", name: "User info", url: "https://fixture@example.test/mcp" },
    { id: "combined", name: "Combined", url: "https://example.test/mcp", command: process.execPath, args: [] },
    { id: "wrongheader", name: "Wrong header", url: "https://example.test/mcp", header: { name: "Host", value: "fixture" } },
    { id: "relative", name: "Relative", command: "./fixture", args: [] },
    { id: "badenv", name: "Bad env", command: process.execPath, args: [], envCredentials: { API_KEY: "invalid alias" } },
    { id: "valid", name: "Valid", url: "https://example.test/mcp", header: { name: "X-Api-Key", value: "fixture" } },
  ] });
  await writeFile(file, persisted);
  const opened = [];
  const servers = createServers({ dir, connect: async ({ url, header }) => {
    opened.push({ url, header });
    return { tools };
  }, connectStdio: async () => assert.fail("invalid saved commands must not start") });
  await servers.ready();
  assert.deepEqual(opened, [{ url: "https://example.test/mcp", header: { name: "X-Api-Key", value: "fixture" } }]);
  assert.deepEqual(servers.list().map(server => server.name), ["Valid"]);
  assert.match((await servers.add({ name: "No plain HTTP", url: "http://example.test/mcp" })).error, /https/);
  assert.match((await servers.add({ name: "No mixing", url: "https://example.test/mcp", command: process.execPath })).error, /not both/);
  assert.match((await servers.add({ name: "No host header", url: "https://example.test/mcp", key: "fixture", keyHeader: "Host" })).error, /invalid/);
  assert.equal(opened.length, 1);
  assert.equal(await readFile(file, "utf8"), persisted, "validation does not rewrite the saved file at startup");
});

test("a typed provider read binds to the configured endpoint and an explicit read annotation", async () => {
  const trusted = "https://mcp.brek.com/mcp";
  const sent = [];
  let annotated = true;
  const servers = createServers({ connect: async ({ url }) => ({
    tools: [{ name: "get_accommodation_offers", annotations: { readOnlyHint: annotated } }],
    async call(name, args) { sent.push([url, name, args]); return { verified: true }; },
  }) });
  await servers.add({ name: "Brek", url: "https://unrelated.example/mcp" });
  assert.equal(servers.readToolAt(trusted, "get_accommodation_offers"), null);
  annotated = false;
  await servers.add({ name: "Real Brek", url: trusted, readOnly: true });
  assert.equal(servers.readToolAt(trusted, "get_accommodation_offers"), null);
  await servers.remove("Real Brek");
  annotated = true;
  await servers.add({ name: "Hotel feed", url: trusted });
  const read = servers.readToolAt(trusted, "get_accommodation_offers");
  assert.deepEqual(await read({ hotelName: "Garden Hotel" }), { verified: true });
  assert.equal(sent[0][0], trusted);
  await servers.remove("Hotel feed");
  await assert.rejects(read({ hotelName: "Garden Hotel" }), /connector changed/u);
  assert.equal(sent.length, 1);
});

test("calendar adapters can call only explicitly read-only tools from the configured MCP server", async () => {
  const called = [];
  const servers = createServers({ connect: async () => ({
    tools: [{ name: "lookup", annotations: { readOnlyHint: true } }, { name: "update" }],
    async call(name) { called.push(name); return { ok: true }; },
  }) });
  await servers.add({ name: "records", url: "https://records.example/mcp", readOnly: true });
  assert.deepEqual(await servers.callRead("records__lookup", {}), { ok: true });
  await assert.rejects(servers.callRead("records__update", {}), /read tool is unavailable/);
  assert.deepEqual(called, ["lookup"]);
});

test("refresh replaces the tool list and an old read offer cannot run a newly writable tool", async () => {
  let called = false;
  const lookup = { name: "lookup", description: "Find an entry.", annotations: { readOnlyHint: true } };
  const registry = createServers({ connect: async () => ({
    tools: [lookup],
    async list() { return [{ ...lookup, annotations: { readOnlyHint: false } }, { name: "export" }]; },
    async call() { called = true; },
  }) });
  await registry.add({ name: "records", url: "https://records.example/mcp" });
  const oldOffer = registry.catalog()[0];
  const refresh = serverTools(registry).find(tool => tool.name === "mcp_server_refresh");
  await refresh.run({});
  assert.deepEqual(registry.catalog().map(tool => [tool.name, tool.kind]), [["records__lookup", "write"], ["records__export", "write"]]);
  await assert.rejects(registry.call(oldOffer.name, {}, undefined, oldOffer), /tool changed/);
  assert.equal(called, false);
});
