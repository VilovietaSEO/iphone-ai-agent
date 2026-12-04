import assert from "node:assert/strict";
import test from "node:test";
import { openRouter, openRouterAccountUsage } from "./adapters/openrouter-client.mjs";

const key = "fixture-key";
const model = "fixture-model";
const messages = [{ role: "user", content: "fixture question" }];
const tools = [{ type: "function", function: { name: "fixture_tool", parameters: { type: "object" } } }];
const toolCall = { id: "fixture-call", type: "function", function: { name: "fixture_tool", arguments: "{}" } };
const stop = { finish_reason: "stop", message: { role: "assistant", content: "Fixture answer." } };
const response = (choice, usage) => ({ choices: [choice], usage });
const jsonReply = value => ({ ok: true, json: async () => value });

test("OpenRouter preserves text and tool call messages with projected usage", async () => {
  const toolMessage = { role: "assistant", content: null, tool_calls: [toolCall] };
  const usage = {
    prompt_tokens: 10, input_tokens: 0, output_tokens: 7, completion_tokens: 7, cost: 0.002,
    prompt_tokens_details: { cached_tokens: 0 }, input_tokens_details: { cached_tokens: 1 },
    completion_tokens_details: { reasoning_tokens: 2 }, output_tokens_details: { reasoning_tokens: 3 },
  };
  const values = [
    response(stop, { ...usage, metadata: { ignored: true }, completion_tokens_details: { ...usage.completion_tokens_details, other: 8 } }),
    response({ finish_reason: "tool_calls", message: toolMessage }, { cost: 0 }),
    response({ finish_reason: "tool_calls", message: { tool_calls: [toolCall] } }),
    response({ finish_reason: "stop", message: { content: null, tool_calls: [] } }, { prompt_tokens: 0 }),
  ];
  const seen = [];
  const complete = openRouter(key, model, async (url, options) => {
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.authorization, "Bearer " + key);
    assert.ok(options.signal instanceof AbortSignal);
    const body = JSON.parse(options.body);
    assert.deepEqual(body.messages, messages);
    assert.equal(body.model, model);
    if (values.length < 4) {
      assert.deepEqual(body.tools, tools);
      assert.deepEqual(body.provider, { require_parameters: true });
    }
    return jsonReply(values.shift());
  }, (observed, elapsed) => {
    assert.ok(elapsed >= 0);
    seen.push(observed);
  });
  assert.deepEqual(await complete(messages, []), { ...stop.message, usage });
  assert.deepEqual(await complete(messages, tools), { ...toolMessage, usage: { cost: 0 } });
  assert.deepEqual(await complete(messages, tools), { tool_calls: [toolCall], usage: undefined });
  assert.deepEqual(await complete(messages, tools), { content: null, tool_calls: [], usage: { prompt_tokens: 0 } });
  assert.deepEqual(seen, [usage, { cost: 0 }, undefined, { prompt_tokens: 0 }]);
});

test("OpenRouter rejects malformed primary completions with a fixed error", async () => {
  const validChoice = stop;
  const malformed = [
    null, [], {}, { choices: { 0: validChoice } }, { choices: [] }, { choices: [null, validChoice] }, { choices: [[]] },
    response({ finish_reason: "hidden-provider-value", message: stop.message }),
    ...[undefined, null, [], "private text", {}, { content: [] }, { content: 9 },
      { content: "text", tool_calls: null }, { content: null, tool_calls: {} }].map(message => response({ finish_reason: "stop", message })),
  ];
  for (const value of malformed) {
    const complete = openRouter(key, model, async () => jsonReply(value));
    await assert.rejects(complete(messages, []), { message: "Assistant model did not complete its turn." });
  }
  const badJson = openRouter(key, model, async () => new Response("private response contents"));
  await assert.rejects(badJson(messages, []), { message: "Assistant model did not complete its turn." });
  const denied = openRouter(key, model, async () => new Response("private provider error", { status: 429 }));
  await assert.rejects(denied(messages, []), { message: "Assistant model unavailable (HTTP 429).", status: 429 });
  const timeout = new DOMException("The operation timed out.", "TimeoutError");
  const timedOut = openRouter(key, model, async () => ({ ok: true, json: async () => { throw timeout; } }));
  await assert.rejects(timedOut(messages, []), error => error === timeout);
});

test("OpenRouter reports billed usage once before rejecting an empty choices array", async () => {
  const billed = { prompt_tokens: 300, completion_tokens: 2, cost: 0.025 };
  const observed = [];
  const complete = openRouter(key, model, async () => Response.json({
    choices: [], usage: { ...billed, input_tokens: "300" },
  }, { status: 200 }), usage => observed.push(usage), () => assert.fail("Unexpected length retry"));

  await assert.rejects(complete(messages, []), { message: "Assistant model did not complete its turn." });
  assert.deepEqual(observed, [billed]);
});

test("OpenRouter accounts for length retries without requiring a complete message", async () => {
  const usage = {
    prompt_tokens: "10", input_tokens: 0, output_tokens: Number.MAX_SAFE_INTEGER + 1,
    completion_tokens: 2.5, cost: -1,
    prompt_tokens_details: { cached_tokens: Infinity },
    input_tokens_details: { cached_tokens: 0 },
    completion_tokens_details: { reasoning_tokens: {} },
    output_tokens_details: { reasoning_tokens: 4, extra: "not measured" },
  };
  const measured = { input_tokens: 0, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 4 } };
  const bodies = [];
  const observed = [];
  const retried = [];
  const replies = [
    response({ finish_reason: "length" }, usage), response(stop, ["private"]),
    response({ finish_reason: "length", message: { content: [] } }, { cost: Infinity }),
    response({ finish_reason: "length", message: null }, { completion_tokens: 0, cost: 0 }),
  ];
  const complete = openRouter(key, model, async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return jsonReply(replies.shift());
  }, value => observed.push(value), (allowance, value) => retried.push([allowance, value]));
  assert.deepEqual(await complete(messages, []), { ...stop.message, usage: undefined });
  await assert.rejects(complete(messages, []), { message: "Assistant model ran out of room.", reason: "length" });
  assert.deepEqual(bodies.map(body => [body.max_tokens, body.reasoning.effort, body.reasoning.exclude]), [
    [undefined, "medium", true], [131_072, "low", true], [undefined, "medium", true], [131_072, "low", true],
  ]);
  assert.deepEqual(observed, [measured, undefined, undefined, { completion_tokens: 0, cost: 0 }]);
  assert.deepEqual(retried, [[undefined, measured], [undefined, undefined], [131_072, { completion_tokens: 0, cost: 0 }]]);
});

test("OpenRouter key usage preserves zero, projects partial totals and redacts failures", async () => {
  const valid = { usage: 8.75, usage_daily: 0, usage_weekly: 1.125, usage_monthly: 4 };
  const replies = [
    jsonReply({ data: { ...valid, label: "private account metadata" } }),
    jsonReply({ data: { usage: "8.75", usage_daily: 0, usage_weekly: Infinity, usage_monthly: { value: 9 } } }),
    jsonReply({ data: { usage: null, usage_daily: -1 } }),
    jsonReply({ data: [] }),
    jsonReply({}),
    jsonReply(null),
    new Response("private provider error", { status: 503 }),
    new Response("private malformed body"),
    new Error("private transport failure"),
  ];
  const accountUsage = openRouterAccountUsage(key, async (url, options) => {
    assert.equal(url, "https://openrouter.ai/api/v1/key");
    assert.equal(options.method ?? "GET", "GET");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.authorization, "Bearer " + key);
    assert.ok(options.signal instanceof AbortSignal);
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  });
  assert.deepEqual(await accountUsage(), valid);
  assert.deepEqual(await accountUsage(), { usage_daily: 0 });
  for (let index = 0; index < 4; index++) assert.equal(await accountUsage(), null);
  for (let index = 0; index < 3; index++) await assert.rejects(accountUsage(), { message: "OpenRouter key usage is unavailable." });
});
