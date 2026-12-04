import { provider } from "./provider-descriptors.mjs";

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const count = value => (Number.isSafeInteger(value) && value >= 0 ? value : 0);
const money = value => (Number.isFinite(value) && value >= 0 ? value : null);

function readCost(providerId, usage) {
  if (providerId === provider.venice && isRecord(usage.cost)) return money(usage.cost.usd);
  return money(usage.cost);
}

function readCached(providerId, usage) {
  const detailed = usage.prompt_tokens_details?.cached_tokens;
  if (Number.isSafeInteger(detailed)) return count(detailed);
  return providerId === provider.venice ? count(usage.cache_read_input_tokens) : 0;
}

export function readProviderUsage(providerId, usage) {
  if (!isRecord(usage)) return { promptTokens: 0, completionTokens: 0, cachedTokens: 0, cost: null };
  return {
    promptTokens: count(usage.prompt_tokens ?? usage.input_tokens),
    completionTokens: count(usage.completion_tokens ?? usage.output_tokens),
    cachedTokens: readCached(providerId, usage),
    cost: readCost(providerId, usage),
  };
}
