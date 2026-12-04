import assert from "node:assert/strict";
import test from "node:test";
import { createNullMcpClient } from "./adapters/create-null-mcp-client.mjs";
import { connectScraper } from "./adapters/mcp-client.mjs";
import { createServers, withServers } from "./adapters/mcp-servers.mjs";

const reply = (id, result) => Response.json({ jsonrpc: "2.0", id, result });

const connectFake = () => connectScraper("fixture-key", async (_url, { body }) => {
  const { id, method } = JSON.parse(body);
  if (method === "tools/list") return reply(id, { tools: [{ name: "memory-get" }, { name: "memory-put" }] });
  return reply(id, {});
});

const pagesServer = async (_url, { body }) => {
  const { id, method } = JSON.parse(body);
  if (method === "server/discover") return reply(id, {});
  return reply(id, { tools: [{ name: "searchPages", description: "Search pages.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } }] });
};

test("the null client has every property name of the real client, so the two cannot drift", async () => {
  const real = Object.keys(await connectFake());
  const none = Object.keys(createNullMcpClient());
  assert.deepEqual(real.filter(name => !none.includes(name)), []);
  assert.deepEqual(none.filter(name => !real.includes(name)).sort(), ["connected"]);
  assert.equal(createNullMcpClient().connected, false);
});

test("a hub over the null client lists the added servers' tools and has none of MCP Scraper's", async () => {
  const servers = createServers({ request: pagesServer });
  await servers.add({ name: "pages", url: "https://pages.example/mcp" });
  const hub = withServers(createNullMcpClient(), servers);
  assert.deepEqual(hub.catalog, servers.catalog());
  assert.equal(hub.catalog.length, 1);
  assert.equal(hub.has("search_serp"), false);
});

test("calling a memory tool on the null client rejects with the plain sentence", async () => {
  const client = createNullMcpClient();
  await assert.rejects(client.call("memory_get", {}), /^Error: MCP tool unavailable\.$/);
  await assert.rejects(client.callWhole("memory_put", {}), /MCP tool unavailable\./);
});

test("the null client's connection list resolves empty without throwing", async () => {
  const client = createNullMcpClient();
  assert.deepEqual(await client.connections(), []);
  assert.deepEqual(await client.connectionInventory(), { connections: [], omittedConnections: 0 });
  assert.equal(await client.refresh(), false);
});
