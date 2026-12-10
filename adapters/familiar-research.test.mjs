import assert from "node:assert/strict";
import { test } from "node:test";
import { createFamiliarResearch, hotelSearchUrl } from "./familiar-research.mjs";
import { createResearchServer } from "./familiar-research-server.mjs";
import { settleGoalStep } from "../autonomy/goals/settle-goal-step.mjs";

const trip = { destination: "Dallas", checkIn: "2027-01-05", checkOut: "2027-01-10", adults: 1 };
const hotelArgs = { source: "expedia", trip };

test("browser MCP exposes only dated public reads and does not surface redirected observations", async () => {
  const operations = [];
  const server = createResearchServer({
    async request(command) {
      operations.push(command);
      if (command.operation === "observe") return { observed: { url: "https://example.org/other" } };
      return { observed: {
        url: command.url + "&session=private",
        observation: "o1", title: "Hotels", stable: true,
        text: "ñ".repeat(9000), actions: [{ id: "o1:e1", role: "link", label: "Hotel" }],
      } };
    },
    close() {},
  });
  const rpc = (method, params) => server.reply({ id: 1, method, params });
  const invoke = (name, args) => rpc("tools/call", { name, arguments: args });
  assert.deepEqual((await rpc("tools/list")).result.tools.map(tool => tool.name),
    ["familiar_hotel_search", "familiar_research_observe", "familiar_research_follow"]);
  assert.equal((await invoke("submit_form", {})).error.code, -32602);
  assert.equal((await invoke("familiar_hotel_search", { ...hotelArgs, url: "http://127.0.0.1" })).error.code, -32602);
  const page = (await invoke("familiar_hotel_search", hotelArgs)).result.structuredContent.observed;
  assert.equal(page.url, hotelSearchUrl("expedia", trip));
  assert.equal(Buffer.byteLength(page.text), 6000);
  assert.deepEqual(page.links, [{ id: "o1:e1", label: "Hotel" }]);
  assert.deepEqual((await invoke("familiar_research_observe", {})).result.structuredContent, { error: "browser_source_redirected" });
  assert.deepEqual(operations.map(operation => operation.operation), ["open", "observe"]);
});

test("a failed source is checkpointed and a later step uses a different source", async () => {
  let closed = 0;
  const started = [];
  const connect = async () => ({
    tools: [{ name: "familiar_hotel_search" }],
    async call(_, { source }) {
      started.push(source);
      return source === "booking" ? { error: "browser_response_uncertain" } : { observed: { title: "Dated rooms" } };
    },
    close() { closed++; },
  });
  const goal = { steps: 0, handoff: { browser: { chatId: 3 } } };
  const first = createFamiliarResearch({ connect });
  assert.equal((await first.tools[0].run({ source: "booking", trip })).error, "browser_response_uncertain");
  settleGoalStep(goal, { status: "continue", notes: "Booking timed out. Check Expedia next.", browserSource: first.sourceAttempted() },
    { at: 2, limits: {} });
  first.close();
  const restored = JSON.parse(JSON.stringify(goal));
  const next = createFamiliarResearch({ tried: restored.handoff.browser.tried, connect });
  assert.match((await next.tools[0].run({ source: "booking", trip })).error, /earlier step/);
  assert.equal((await next.tools[0].run(hotelArgs)).observed.title, "Dated rooms");
  next.close();
  await Promise.resolve();
  assert.deepEqual(started, ["booking", "expedia"]);
  assert.equal(closed, 2);
});
