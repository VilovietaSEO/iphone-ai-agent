import assert from "node:assert/strict";
import test from "node:test";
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
