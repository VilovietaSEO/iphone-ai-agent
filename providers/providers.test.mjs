import assert from "node:assert/strict";
import test from "node:test";
import { parseModelReference } from "./parse-model-reference.mjs";
import { provider, providerDescriptorSchema, providerDescriptors } from "./provider-descriptors.mjs";
import { readProviderSetting } from "./read-provider-setting.mjs";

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
