import { createAccountUsageReader } from "./create-account-usage-reader.mjs";
import { createCompletionRouter } from "./create-completion-router.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { createCompletionClient } from "./create-completion-client.mjs";
import { explainProviderFailure } from "./explain-provider-failure.mjs";
import { parseModelReference } from "./parse-model-reference.mjs";
import { provider, providerDescriptorSchema, providerDescriptors } from "./provider-descriptors.mjs";
import { readProviderSetting } from "./read-provider-setting.mjs";
import { readProviderUsage } from "./read-provider-usage.mjs";

test("each provider descriptor parses with the schema", () => {
  for (const id of Object.values(provider)) {
    assert.equal(providerDescriptors[id].id, id);
    assert.doesNotThrow(() => providerDescriptorSchema.parse(providerDescriptors[id]));
  }
});

test("each short list holds exactly its model ids and the default is the first", () => {
  const { venice, xfield, openrouter } = providerDescriptors;
  assert.deepEqual(venice.shortList, ["deepseek-v4-1-flash-uncensored", "glm-5-3-flash-uncensored"]);
  assert.equal(xfield.shortList.length, 6);
  assert.equal(xfield.shortList[0], "qwen-3.8-27b-uncensored");
  assert.deepEqual(openrouter.shortList, []);
  assert.equal(venice.defaultModel, venice.shortList[0]);
  assert.equal(xfield.defaultModel, xfield.shortList[0]);
});

test("the default provider is openrouter", () => {
  assert.equal(readProviderSetting({}), provider.openrouter);
  assert.equal(readProviderSetting({ EA_PROVIDER: "  " }), provider.openrouter);
  assert.equal(readProviderSetting({ EA_PROVIDER: " Venice " }), provider.venice);
});

test("a bad setting returns the error", () => {
  assert.deepEqual(readProviderSetting({ EA_PROVIDER: "gemini" }), { error: "EA_PROVIDER must be openrouter, venice or xfield." });
});

test("venice:model parses", () => {
  assert.deepEqual(parseModelReference("venice:glm-5-3-flash-uncensored", provider.openrouter),
    { provider: "venice", model: "glm-5-3-flash-uncensored" });
});

test("a bare name uses the default provider", () => {
  assert.deepEqual(parseModelReference("meta/muse-ember", provider.venice), { provider: "venice", model: "meta/muse-ember" });
});

test("an OpenRouter name with a variant is not mistaken for a provider prefix", () => {
  assert.deepEqual(parseModelReference("meta-llama/llama-3.3-70b-instruct:free", provider.openrouter),
    { provider: "openrouter", model: "meta-llama/llama-3.3-70b-instruct:free" });
  assert.deepEqual(parseModelReference("acme:free", provider.xfield), { provider: "xfield", model: "acme:free" });
});

test("no descriptor holds a key value", () => {
  const text = JSON.stringify(providerDescriptors);
  assert.doesNotMatch(text, /sk-|Bearer|VENICE_INFERENCE_KEY_/);
  for (const descriptor of Object.values(providerDescriptors)) {
    for (const name of descriptor.keyNames) assert.match(name, /^[A-Z_]+$/);
  }
});

test("usage from an OpenRouter body", () => {
  const usage = { prompt_tokens: 10, completion_tokens: 4, prompt_tokens_details: { cached_tokens: 6 }, cost: 0.002 };
  assert.deepEqual(readProviderUsage(provider.openrouter, usage), { promptTokens: 10, completionTokens: 4, cachedTokens: 6, cost: 0.002 });
});

test("usage from a Venice body", () => {
  const seen = { prompt_tokens: 1833, completion_tokens: 27, prompt_tokens_details: { cached_tokens: 1792 }, cache_read_input_tokens: 1792, cost: { usd: 0.00006, diem: 0 } };
  assert.deepEqual(readProviderUsage(provider.venice, seen), { promptTokens: 1833, completionTokens: 27, cachedTokens: 1792, cost: 0.00006 });
  assert.equal(readProviderUsage(provider.venice, { cache_read_input_tokens: 5 }).cachedTokens, 5);
});

test("a missing cost is null", () => {
  assert.equal(readProviderUsage(provider.venice, { prompt_tokens: 1 }).cost, null);
  assert.equal(readProviderUsage(provider.xfield, undefined).cost, null);
});

test("each status maps to its sentence and names the provider", () => {
  const sentences = [402, 429, 403, 401, 404, 503].map(status => explainProviderFailure({ providerId: provider.venice, status }));
  assert.equal(new Set(sentences).size, 6);
  for (const sentence of sentences) assert.match(sentence, /Venice/);
  assert.match(explainProviderFailure({ providerId: provider.xfield, status: 402 }), /xfield account is out of credit/);
  assert.match(explainProviderFailure({ providerId: provider.venice, status: 400, detail: "Invalid model" }), /does not have the model/);
});

test("OpenRouter sentences equal the worker's current ones", () => {
  const say = status => explainProviderFailure({ providerId: provider.openrouter, status });
  assert.equal(say(402), "I can’t reach my model because the account is out of credit.");
  assert.equal(say(429), "My model is rate-limiting me right now, so I couldn’t answer that one.");
  assert.equal(say(502), "My model isn’t responding right now, so I couldn’t answer that one.");
  assert.equal(say(401), "My model rejected that request, so I couldn’t answer it.");
});

test("an unknown status gets the generic sentence", () => {
  assert.equal(explainProviderFailure({ providerId: provider.venice, status: 418 }), "Venice rejected that request, so I couldn’t answer it.");
});

const messages = [{ role: "user", content: "fixture question" }];
const tools = [{ type: "function", function: { name: "fixture_tool", parameters: { type: "object" } } }];
const toolCall = { id: "call-1", type: "function", function: { name: "fixture_tool", arguments: "{}" } };
const secret = "fixture-secret-key";
const reply = (finish, message, extra = {}) => ({ ok: true, json: async () => ({ choices: [{ finish_reason: finish, message }], ...extra }) });
const failure = (status, text) => ({ ok: false, status, text: async () => text });
const stopReply = reply("stop", { role: "assistant", content: "Done." });

function clientFor(providerId, replies, extra = {}) {
  const calls = [];
  const request = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    const next = replies.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return { calls, complete: createCompletionClient({ providerId, key: secret, model: "m", request, ...extra }) };
}

test("an OpenRouter request keeps its address, reasoning and tool fields", async () => {
  const { calls, complete } = clientFor(provider.openrouter, [reply("tool_calls", { content: null, tool_calls: [toolCall] }, { usage: { prompt_tokens: 3, cost: 0.1 } })]);
  const answer = await complete(messages, tools);
  assert.deepEqual(answer.tool_calls, [toolCall]);
  assert.deepEqual(answer.usage, { prompt_tokens: 3, cost: 0.1 });
  const [{ url, options, body }] = calls;
  assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(options.headers.authorization, "Bearer " + secret);
  assert.deepEqual(body.reasoning, { effort: "medium", exclude: true });
  assert.deepEqual(body.provider, { require_parameters: true });
  assert.deepEqual(body.tools, tools);
  assert.equal(body.max_tokens, undefined);
});

test("a length stop retries once with more room and reports usage each time", async () => {
  const seen = [];
  const retried = [];
  const { calls, complete } = clientFor(provider.openrouter, [reply("length", { content: "cut" }, { usage: { prompt_tokens: 1 } }), stopReply],
    { onUsage: (usage, ms, model) => seen.push([usage, ms >= 0, model]), onRetry: (maxTokens, usage) => retried.push([maxTokens, usage]) });
  assert.equal((await complete(messages, [])).content, "Done.");
  assert.equal(calls[1].body.max_tokens, 131_072);
  assert.deepEqual(calls[1].body.reasoning, { effort: "low", exclude: true });
  assert.deepEqual(seen[0], [{ prompt_tokens: 1 }, true, "m"]);
  assert.deepEqual(retried, [[undefined, { prompt_tokens: 1 }]]);
  await assert.rejects(clientFor(provider.openrouter, [reply("length", {}), reply("length", {})]).complete(messages, []), { reason: "length" });
});

test("a network error and a model chosen in the options pass through", async () => {
  await assert.rejects(clientFor(provider.openrouter, [new Error("socket closed")]).complete(messages, []), /socket closed/);
  const { calls, complete } = clientFor(provider.openrouter, [stopReply]);
  await complete(messages, [], { model: "other/model" });
  assert.equal(calls[0].body.model, "other/model");
});

test("a Venice request goes to the Venice address with its fixed fields", async () => {
  const { calls, complete } = clientFor(provider.venice, [reply("tool_calls", { content: null, tool_calls: [toolCall] },
    { usage: { prompt_tokens: 20, completion_tokens: 5 }, cost: { usd: 0.0004, diem: 0 } })]);
  const answer = await complete(messages, tools);
  const [{ url, options, body }] = calls;
  assert.equal(url, "https://api.venice.ai/api/v1/chat/completions");
  assert.equal(options.headers.authorization, "Bearer " + secret);
  assert.deepEqual(body.venice_parameters, { include_venice_system_prompt: false });
  assert.equal(body.reasoning, undefined);
  assert.equal(body.provider, undefined);
  assert.deepEqual(body.tools, tools);
  assert.equal(answer.usage.cost, 0.0004);
});

test("a reasoning budget raises a small max_tokens and leaves OpenRouter alone", async () => {
  const venice = clientFor(provider.venice, [stopReply, stopReply]);
  await venice.complete(messages, [], { maxTokens: 20 });
  await venice.complete(messages, [], { maxTokens: 4000 });
  assert.deepEqual(venice.calls.map(call => call.body.max_tokens), [600, 4000]);
  const openRouter = clientFor(provider.openrouter, [stopReply]);
  await openRouter.complete(messages, [], { maxTokens: 20 });
  assert.equal(openRouter.calls[0].body.max_tokens, 20);
});

test("a 402, 403 and 429 become errors carrying status and detail", async () => {
  for (const [status, text] of [[402, "INSUFFICIENT_BALANCE"], [403, "restricted"], [429, "RATE_LIMIT_EXCEEDED"]]) {
    const error = await clientFor(provider.venice, [failure(status, text)]).complete(messages, []).catch(caught => caught);
    assert.equal(error.status, status);
    assert.equal(error.detail, text);
    assert.equal(error.message, `Assistant model unavailable (HTTP ${status}).`);
    assert.match(explainProviderFailure({ providerId: provider.venice, status: error.status, detail: error.detail }), /Venice/);
  }
});

test("the key never appears in an error message, a detail or an onRetry argument", async () => {
  const error = await clientFor(provider.xfield, [failure(401, `bad key ${secret}`)]).complete(messages, []).catch(caught => caught);
  assert.equal(error.detail, "bad key [key]");
  assert.ok(!error.message.includes(secret));
  const retried = [];
  const { calls, complete } = clientFor(provider.venice, [reply("length", { content: "x" }), stopReply], { onRetry: (...args) => retried.push(args) });
  await complete(messages, []);
  assert.ok(!JSON.stringify(retried).includes(secret));
  assert.ok(!calls.some(call => call.options.body.includes(secret)));
});

test("an xfield request goes to the xfield address with no OpenRouter-only fields", async () => {
  const { calls, complete } = clientFor(provider.xfield, [stopReply]);
  await complete(messages, tools);
  const [{ url, body }] = calls;
  assert.equal(url, "https://xfield.cloud.brutal.ai/api/v1/chat/completions");
  assert.equal(body.reasoning, undefined);
  assert.equal(body.provider, undefined);
  assert.equal(body.venice_parameters, undefined);
});

test("completion router dispatches to the selected provider and keeps routing out of client options", async () => {
  const complete = createCompletionRouter({
    defaultProvider: "openrouter",
    clients: { venice: async (...args) => args, openrouter: async () => assert.fail("wrong provider") },
  });
  assert.deepEqual(await complete(["message"], ["tool"], { provider: "venice", model: "model" }),
    [["message"], ["tool"], { model: "model" }]);
});

test("completion router uses the default when a call omits the provider", async () => {
  const complete = createCompletionRouter({ defaultProvider: "openrouter", clients: { openrouter: async () => "default" } });
  assert.equal(await complete([], []), "default");
});

test("completion router does not echo an unknown provider value", async () => {
  const complete = createCompletionRouter({ defaultProvider: "openrouter", clients: {} });
  await assert.rejects(complete([], [], { provider: "fixture-secret" }), { message: "The selected model provider is not configured." });
});

test("a forced tool choice is sent to Venice and its fallback cache count is kept", async () => {
  const toolChoice = { type: "function", function: { name: "report_choice" } };
  const complete = createCompletionClient({ providerId: "venice", model: "fixture", key: "fixture-key",
    request: async (url, { body }) => {
      assert.deepEqual(JSON.parse(body).tool_choice, toolChoice);
      return { ok: true, json: async () => ({
        choices: [{ finish_reason: "stop", message: { content: "fixture" } }],
        usage: { prompt_tokens: 1_833, cache_read_input_tokens: 1_792 }, cost: { usd: 0.01 },
      }) };
    } });
  const result = await complete([], [toolChoice], { toolChoice });
  assert.deepEqual(readProviderUsage("venice", result.usage), { promptTokens: 1_833, completionTokens: 0, cachedTokens: 1_792, cost: 0.01 });
});

test("Venice account usage reads inference-key balances, and xfield has no account reader", async () => {
  const request = async (url, options) => {
    assert.equal(url, "https://api.venice.ai/api/v1/api_keys/rate_limits");
    assert.equal(options.headers.authorization, "Bearer fixture");
    return Response.json({ data: { balances: { USD: 0, DIEM: 5 } } });
  };
  const readBalance = createAccountUsageReader({ providerId: "venice", key: "fixture", request });
  assert.deepEqual(await readBalance(), { usd: 0, diem: 5 });
  assert.equal(createAccountUsageReader({ providerId: "xfield", key: "fixture", request }), undefined);
});
