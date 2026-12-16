import assert from "node:assert/strict";
import { test } from "node:test";
import { createServers } from "../../adapters/mcp-servers.mjs";
import { CapabilityAdapterRegistry } from "../adapter-registry.mjs";
import { capabilitySettingsSchema } from "../adapter-settings.mjs";
import { calendarCapability, createCalendarReader, readCalendarAgenda } from "./calendar-window.mjs";

const window = { from: "2026-12-16T07:00:00Z", to: "2026-12-17T07:00:00Z" };
const event = { id: "review", title: "Review", start: "2026-12-16T19:00:00Z", end: "2026-12-16T20:00:00Z" };
const fixtureOutput = { calendars: [{ id: "work", label: "Work", events: [event] }] };

function configuredReader(adapter, transport, mcp, projection) {
  const settings = capabilitySettingsSchema.parse({
    version: 1, adapters: { custom: adapter },
    bindings: { [calendarCapability]: projection ? { adapter: "custom", projection } : "custom" },
  });
  return createCalendarReader({ mcp, adapterRegistry: new CapabilityAdapterRegistry(settings, transport) });
}

test("a configured HTTPS reader replaces the built-in and projects an existing API response", async () => {
  const requests = [];
  const mcp = { connections: () => assert.fail("Built-in Calendar must not be contacted") };
  const read = configuredReader({ transport: "http", url: "https://calendar.example.test/events",
    parameters: { from: "timeMin", to: "timeMax" }, bearerEnv: "CAL_TOKEN", arguments: { page: 1 } }, {
    environment: { CAL_TOKEN: "test-token" },
    request: async (url, options) => {
      requests.push({ url, options });
      return Response.json({ data: { events: [{ ...event, summary: event.title }] }, next: "continue" });
    },
  }, mcp, { id: "work", label: "Work", events: "/data/events", nextPage: "/next",
    fields: { id: "/id", title: "/summary", start: "/start", end: "/end" } });
  const agenda = readCalendarAgenda(await read({ ...window, search: "review" }));
  assert.equal(agenda.calendarsRead, 1);
  assert.equal(agenda.events[0].title, "Review");
  assert.equal(agenda.events[0].eventId, "review");
  assert.equal(agenda.events[0].connectionId, "adapter:custom:work");
  assert.equal(agenda.partial, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url.searchParams.get("timeMin"), window.from);
  assert.equal(requests[0].url.searchParams.get("search"), null);
  assert.equal(requests[0].options.headers.authorization, "Bearer test-token");
  assert.equal(requests[0].options.redirect, "error");
});

test("an MCP binding reuses the connected server and refuses a tool classified as a write", async () => {
  const requests = [];
  const servers = createServers({ connect: async () => ({
    tools: [{ name: "list_events", annotations: { readOnlyHint: true } }, { name: "change_event", annotations: { readOnlyHint: false } }],
    async call(tool, args) { requests.push({ tool, args }); return fixtureOutput; },
  }) });
  await servers.add({ name: "fixture", url: "https://calendar.example.test/mcp" });
  const transport = { callMcpRead: servers.callRead.bind(servers) };
  const read = configuredReader({ transport: "mcp", tool: "fixture__list_events" }, transport);
  const write = configuredReader({ transport: "mcp", tool: "fixture__change_event" }, transport);
  assert.equal(readCalendarAgenda(await read(window)).events[0].title, "Review");
  assert.equal((await write(window)).failure, "unavailable");
  assert.deepEqual(requests, [{ tool: "list_events", args: window }]);
  await servers.remove("fixture");
  assert.equal((await read(window)).failure, "unavailable", "a removed connector cannot service a saved binding");
});

test("a CLI reads JSON from stdin and inherits only expressly mapped environment values", async () => {
  const program = `
    let input = "";
    for await (const part of process.stdin) input += part;
    const args = JSON.parse(input);
    if (!args.from || process.env.VALUE !== "allowed" || process.env.DO_NOT_PASS) process.exit(1);
    process.stdout.write(${JSON.stringify(JSON.stringify(fixtureOutput))});
  `;
  const read = configuredReader({ transport: "cli", command: process.execPath, args: ["--input-type=module", "-e", program],
    environment: { VALUE: "TEST_CREDENTIAL" } },
  { environment: { TEST_CREDENTIAL: "allowed", DO_NOT_PASS: "private" } });
  assert.equal(readCalendarAgenda(await read(window)).events[0].title, "Review");
});

test("malformed or timed-out adapters return unavailable without exposing output or falling back", async () => {
  const logs = [];
  const mcp = { connections: () => assert.fail("Unexpected fallback") };
  const read = configuredReader({ transport: "http", url: "https://calendar.example.test/events" },
    { request: async () => Response.json({ sensitiveProviderDetail: "private" }), log: line => logs.push(line) }, mcp);
  assert.equal((await read(window)).failure, "unavailable");
  assert.match(logs[0], /invalid response/u);
  assert.ok(logs.every(line => !line.includes("private")));
  const hung = configuredReader({ transport: "mcp", tool: "fixture__list_events" },
    { callMcpRead: () => new Promise(() => {}) }, mcp);
  assert.equal((await hung(window, { timeoutMs: 15 })).failure, "unavailable");
  const disabled = new CapabilityAdapterRegistry(capabilitySettingsSchema.parse({ version: 1, bindings: { [calendarCapability]: null } }));
  assert.equal(createCalendarReader({ mcp, adapterRegistry: disabled }), undefined);
});

test("the built-in reads each discovered Calendar contract with its advertised arguments", async () => {
  const calls = [];
  const accounts = ["direct", "older"].map(connectionId => ({
    provider: "google-calendar", connectionId, status: "connected", readTools: ["list-events"],
  }));
  const mcp = {
    reads: [{ name: "describe_service_connection_tool" }],
    connections: async () => accounts,
    async call(name, { connectionId, args }) {
      const fields = connectionId === "direct" ? ["calendarId", "startTime", "endTime", "pageSize"]
        : ["calendarId", "timeMin", "timeMax", "maxResults", "singleEvents"];
      if (name === "describe_service_connection_tool") return { ok: true, tool: { callable: true,
        inputSchema: { properties: Object.fromEntries(fields.map(field => [field, {}])) } } };
      calls.push({ connectionId, fields: Object.keys(args).sort() });
      return { events: [] };
    },
  };
  assert.equal(readCalendarAgenda(await createCalendarReader({ mcp })(window)).calendarsRead, 2);
  assert.deepEqual(calls.sort((a, b) => a.connectionId.localeCompare(b.connectionId)), [
    { connectionId: "direct", fields: ["calendarId", "endTime", "pageSize", "startTime"] },
    { connectionId: "older", fields: ["calendarId", "maxResults", "singleEvents", "timeMax", "timeMin"] },
  ]);
});

test("the Messages assistant offers the selected Calendar without a Scraper connection", async () => {
  const { createAssistant } = await import("../../assistant/create-assistant.mjs");
  const mcp = { connected: false, reads: [{ name: "google_calendar_list_events" }] };
  const calendarReader = configuredReader({ transport: "http", url: "https://calendar.example.test/events" },
    { request: async () => Response.json(fixtureOutput) }, mcp);
  let agenda;
  const assistant = createAssistant({ mcp, calendarReader, statePath: "fixture/state", async complete(messages, tools) {
    const toolResponse = messages.findLast(message => message.tool_call_id === "calendar-fixture");
    if (toolResponse) {
      agenda = JSON.parse(toolResponse.content);
      return { content: "Review at noon." };
    }
    assert.ok(tools.some(tool => tool.function.name === "calendar_events"));
    assert.ok(!tools.some(tool => tool.function.name === "google_calendar_list_events"));
    return { tool_calls: [{ id: "calendar-fixture", type: "function", function: {
      name: "calendar_events", arguments: JSON.stringify(window),
    } }] };
  } });
  await assistant.reply({ version: 1, owner: "Owner", zone: "America/Denver", cursor: null, tasks: [], history: [] },
    "What is on the calendar?");
  assert.equal(agenda.events[0].title, "Review");
  assert.match(agenda.evidenceId, /^calendar:/u);
});

test("removal during an MCP reconnect prevents dispatch on the old server", async () => {
  let isOpen = true;
  let openings = 0;
  const reconnectEntered = Promise.withResolvers();
  const connectAgain = Promise.withResolvers();
  const servers = createServers({ connect: async () => {
    if (++openings === 2) {
      reconnectEntered.resolve();
      await connectAgain.promise;
    }
    return {
      isOpen: () => isOpen,
      tools: [{ name: "list_events", annotations: { readOnlyHint: true } }],
      call: () => assert.fail("A removed MCP server must not be called"),
    };
  } });
  await servers.add({ name: "fixture", url: "https://calendar.example.test/mcp" });
  isOpen = false;
  const read = configuredReader({ transport: "mcp", tool: "fixture__list_events" },
    { callMcpRead: servers.callRead.bind(servers) });
  const pendingRead = read(window);
  await reconnectEntered.promise;
  await servers.remove("fixture");
  connectAgain.resolve();
  assert.equal((await pendingRead).failure, "unavailable");
  assert.deepEqual(servers.catalog(), []);
});

test("a local HTTP API can be bound directly while remote HTTP is rejected", async t => {
  const { createServer } = await import("node:http");
  const server = createServer((request, response) => {
    assert.match(request.url, /from=2026-12-16/u);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(fixtureOutput));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const local = configuredReader({ transport: "http", url: `http://127.0.0.1:${server.address().port}/events` });
  assert.equal(readCalendarAgenda(await local(window)).events[0].title, "Review");
  assert.throws(() => configuredReader({ transport: "http", url: "http://calendar.example.test/events" }), /HTTPS/u);
});
