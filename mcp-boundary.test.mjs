import assert from "node:assert/strict";
import test from "node:test";
import {
  connectionIsReady, connectScraper, gmailConnectionInventory, gmailConnections, listGmailConnections,
} from "./integrations.mjs";

const key = "fixture-key";
const memory = [{ name: "memory-get" }, { name: "memory-put" }];
const envelope = (id, result) => ({ jsonrpc: "2.0", id, result });
const rpcFixture = handler => async (url, options) => {
  const { id, method, params } = JSON.parse(options.body);
  assert.equal(url, "https://mcpscraper.dev/mcp");
  assert.equal(options.headers["mcp-method"], method);
  assert.equal(options.headers["mcp-name"], params.name);
  const reply = await handler(method, params, id);
  return typeof reply?.json === "function" ? reply : Response.json(envelope(id, reply));
};

test("initial discovery classifies invalid envelopes, tools, metadata, and cursors", async () => {
  const initial = result => rpcFixture(() => result);
  for (const [request, reason] of [
    [initial(new Response("private body")), "protocol"],
    [initial(Response.json(null)), "protocol"],
    [initial(Response.json([])), "protocol"],
    [initial(null), "protocol"],
    [initial([]), "protocol"],
    [initial({ tools: {} }), "tools"],
    [initial({ tools: [...memory, null] }), "tools"],
    [initial({ tools: [...memory, []] }), "tools"],
    [initial({ tools: [...memory, { name: " " }] }), "tools"],
    [initial({ tools: memory.slice(0, 1) }), "tools"],
    [initial({ tools: memory, ttlMs: "120000" }), "metadata"],
    [initial({ tools: memory, nextCursor: false }), "cursor"],
    [initial({ tools: memory, nextCursor: { cursor: "hidden" } }), "cursor"],
    [initial(new Response("private body", { status: 503 })), "http"],
    [rpcFixture(() => { throw new Error("hidden transport text"); }), "unavailable"],
    [rpcFixture(() => { throw new DOMException("hidden timeout text", "TimeoutError"); }), "timeout"],
  ]) {
    await assert.rejects(connectScraper(key, request), { message: "MCP tool discovery incomplete.", reason });
  }
  for (const extra of [
    { title: false }, { description: 7 }, { inputSchema: [] }, { annotations: [] },
    { annotations: { title: {} } }, { annotations: { readOnlyHint: "true" } }, { annotations: { destructiveHint: 0 } },
  ]) {
    await assert.rejects(connectScraper(key, initial({ tools: [...memory, { name: "extra", ...extra }] })), { reason: "metadata" });
  }
  await assert.rejects(connectScraper(key, rpcFixture((_method, _params, id) =>
    Response.json({ jsonrpc: "2.0", id, error: { code: -32603, message: "private detail" } }))),
  error => error.reason === "protocol" && error.toolError === undefined);
});

test("the discovery page bound allows page 25 to finish and rejects page 26", async () => {
  let pages = 0;
  let lastPage = 25;
  const request = rpcFixture((method, params) => {
    if (method !== "tools/list") return {};
    assert.equal(params.cursor, pages ? String(pages) : undefined);
    pages++;
    return { tools: pages === 1 ? memory : [], nextCursor: pages === lastPage ? "" : String(pages) };
  });
  const mcp = await connectScraper(key, request);
  assert.equal(pages, 25);
  assert.equal(mcp.has("memory_get"), true);
  pages = 0;
  lastPage = 26;
  await assert.rejects(connectScraper(key, request), { reason: "cursor" });
  assert.equal(pages, 25);
});

test("refresh only publishes the catalog and TTL after all pages have decoded", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  let mode = "initial";
  let calls = 0;
  const failures = [];
  const request = rpcFixture((method, params) => {
    if (method !== "tools/list") return {};
    calls++;
    if (mode === "initial") return {
      tools: [...memory, { name: "old-read", annotations: { title: "Old read", readOnlyHint: true } }], ttlMs: 120_000,
    };
    if (!params.cursor) return { tools: memory, nextCursor: "following-page", ttlMs: 0 };
    assert.equal(params.cursor, "following-page");
    if (mode === "bad") return { tools: [{ name: "new-read", description: [] }] };
    if (mode === "timeout") throw new DOMException("private timeout detail", "TimeoutError");
    return { tools: [{ name: "new-read", annotations: { readOnlyHint: true } }], nextCursor: null };
  });
  const mcp = await connectScraper(key, request, { onDiscoveryFailure(reason) {
    failures.push(reason);
    if (reason === "metadata") throw new Error("logger unavailable");
    return Promise.reject(new Error("async logger unavailable"));
  } });
  const original = mcp.catalog;
  assert.equal(original.find(tool => tool.name === "old_read").title, "Old read");
  assert.equal(await mcp.refresh(), false);
  assert.equal(calls, 1);
  assert.deepEqual(failures, []);

  mode = "bad";
  const forced = mcp.refresh(0);
  assert.equal(mcp.refresh(0), forced);
  assert.equal(await forced, false);
  assert.equal(await mcp.refresh(0), false);
  assert.deepEqual(failures, ["metadata"]);
  assert.equal(mcp.catalog, original);
  assert.equal(mcp.has("new_read"), false);
  t.mock.timers.tick(90_000);
  const priorCalls = calls;
  assert.equal(await mcp.refresh(), false);
  assert.equal(calls, priorCalls);

  mode = "timeout";
  assert.equal(await mcp.refresh(0), false);
  assert.equal(mcp.catalog, original);
  assert.deepEqual(failures, ["metadata", "timeout"]);
  mode = "recover";
  t.mock.timers.tick(31_000);
  assert.equal(await mcp.refresh(), true);
  assert.notEqual(mcp.catalog, original);
  assert.equal(mcp.has("old_read"), false);
  assert.equal(mcp.has("new_read"), true);
  mode = "timeout";
  t.mock.timers.tick(61_000);
  assert.equal(await mcp.refresh(), false);
  assert.deepEqual(failures, ["metadata", "timeout", "timeout"]);
});

test("tool calls validate the RPC envelope and wrapper while preserving tool-owner payloads", async () => {
  let reply;
  const mcp = await connectScraper(key, rpcFixture((method, params, id) => {
    if (method === "tools/list") return { tools: memory };
    if (method === "server/discover") return { instructions: " Fixture instructions. " };
    assert.equal(params.name, "memory-get");
    return reply(id);
  }));
  assert.equal(mcp.instructions, "Fixture instructions.");
  const call = () => mcp.call("memory_get", {});
  const raw = value => () => Response.json(value);
  for (const invalid of [
    raw({ jsonrpc: "2.0", result: {} }),
    id => Response.json(envelope(String(id), {})),
    id => Response.json({ ...envelope(id, {}), error: { code: -1, message: "private detail" } }),
    id => Response.json({ jsonrpc: "2.0", id, error: { message: "private detail" } }),
    id => ({ ok: true, json: async () => Object.assign(Object.create({ id }), { jsonrpc: "2.0", result: {} }) }),
  ]) {
    reply = invalid;
    await assert.rejects(call(), { reason: "protocol", message: "MCP Scraper request failed." });
  }
  reply = id => Response.json({ jsonrpc: "2.0", id, error: { code: -32603, message: "x".repeat(600) } });
  await assert.rejects(call(), { reason: "protocol", toolError: "x".repeat(500) });
  for (const value of [{ isError: "false" }, { content: {} }, { content: [null] }, { content: [{ type: "text", text: {} }] }, {}]) {
    reply = () => value;
    await assert.rejects(call(), { reason: "protocol", message: "MCP tool result is invalid." });
  }
  reply = () => ({ isError: true, content: [{ type: "text", text: "x".repeat(2100) }] });
  await assert.rejects(call(), { toolError: "x".repeat(2000) });
  reply = () => ({ isError: true });
  await assert.rejects(call(), { toolError: "The tool reported an error and did not say why." });
  for (const value of [false, 0, "", null, [null], { ok: false, error: "Provider declined the request." }]) {
    reply = () => ({ structuredContent: value });
    assert.deepEqual(await call(), value);
  }
  const image = [{ type: "image", data: "c3ludGhldGlj", mimeType: "image/png" }];
  reply = () => ({ content: image });
  assert.deepEqual(await call(), image);
  reply = () => ({ structuredContent: [{ type: "text", text: '{"ok":false}' }] });
  assert.deepEqual(await call(), { ok: false });
  reply = () => ({ structuredContent: null, content: [{ type: "text", text: "plain text" }] });
  assert.equal(await call(), "plain text");
});

test("artifact reads apply the same tool wrapper validation on chunks and stored replies", async () => {
  let chunk;
  const mcp = await connectScraper(key, rpcFixture((method, params) => {
    if (method === "tools/list") return { tools: [...memory, { name: "artifact_read" }] };
    if (method === "server/discover") return {};
    if (params.name === "artifact_read") return chunk;
    return { structuredContent: { delivery: { mode: "artifact", artifacts: [{ artifactId: "fixture", contentType: "application/json" }] } } };
  }));
  const read = () => mcp.callWhole("memory_get", {});
  chunk = { structuredContent: { text: '{}' }, isError: "false" };
  await assert.rejects(read(), { reason: "protocol", message: "MCP tool result is invalid." });
  chunk = { structuredContent: { text: '{"content":[null]}' } };
  await assert.rejects(read(), { reason: "protocol", message: "MCP tool result is invalid." });
  chunk = { structuredContent: { text: '{"structuredContent":{"ok":false}}' } };
  assert.deepEqual(await read(), { ok: false });
});

test("Gmail and general inventory share projection and preserve valid sibling accounts", async () => {
  const first = { connectionId: "fixture-1", providerConfigKey: "google-mail", status: "connected", readTools: ["list-messages"] };
  const second = { connectionId: "fixture-2", provider: "gmail", status: "connected", providerAccountEmail: "fixture@example.test",
    readTools: [{ name: "list-messages" }], actionTools: ["reply", { name: "draft" }], actionsEnabled: false };
  const reconnect = { ...first, connectionId: "fixture-3", reconnectRequired: true };
  const inactive = { ...first, connectionId: "fixture-4", status: "needs_reauth" };
  const slack = { connectionId: "fixture-5", provider: "slack", status: "connected", providerAccountId: "fixture-user", label: "Fixture Slack" };
  const noCapability = { ...first, connectionId: "fixture-6", readTools: [] };
  const rows = [
    first, null, { ...first, connectionId: undefined }, { ...first, connectionId: "  " },
    { ...first, providerConfigKey: [] }, { ...first, status: true }, { ...first, reconnectRequired: "false" },
    { ...second, readTools: [null, { name: 17 }, ...second.readTools], actionTools: ["reply", { name: "draft", private: true }], private: true },
    reconnect, inactive, slack, { ...noCapability, readTools: [{ name: "" }] },
  ];
  const rpc = rpcFixture(method => method === "tools/list" ? { tools: memory } : {});
  const request = (url, options) => {
    if (url === "https://mcpscraper.dev/mcp") return rpc(url, options);
    assert.equal(url, "https://mcpscraper.dev/connections");
    assert.equal(options.headers["x-api-key"], key);
    return Response.json({ ok: true, connections: rows });
  };
  const mcp = await connectScraper(key, request);
  const connections = [first, second, reconnect, inactive, slack, noCapability];
  assert.deepEqual(await mcp.connectionInventory(), { connections, omittedConnections: 6 });
  assert.deepEqual(await mcp.connections(), connections);
  assert.deepEqual(await gmailConnectionInventory(key, request), { connections: [first, second], omittedConnections: 6 });
  assert.deepEqual(await gmailConnections(key, request), [first, second]);
  assert.equal(await listGmailConnections(key, request), 2);
  for (const invalid of [null, [], {}, reconnect, inactive, { connectionId: " ", status: "connected" }, { ...first, reconnectRequired: {} }]) {
    assert.equal(connectionIsReady(invalid), false);
  }
  assert.equal(connectionIsReady(first), true);
  assert.equal(connectionIsReady({ ...second, reconnectRequired: false }), true);

  for (const response of [Response.json(null), Response.json({ ok: true, connections: {} }), new Response("private body")]) {
    await assert.rejects(gmailConnectionInventory(key, async () => response), { message: "Invalid connection list." });
  }
});

test("checking on a running site job is a read, while starting one changes something", async () => {
  const labels = { readOnlyHint: false, destructiveHint: false };
  const request = rpcFixture(method => (method === "tools/list"
    ? { tools: [...memory, { name: "check_site_export", annotations: labels }, { name: "audit_site", annotations: labels }], ttlMs: 120_000 } : {}));
  const mcp = await connectScraper(key, request);
  const kinds = Object.fromEntries(mcp.catalog.map(tool => [tool.name, tool.kind]));
  assert.equal(kinds.check_site_export, "read", "a status check can run in any run, including one nobody is watching");
  assert.equal(kinds.audit_site, "write");
});
