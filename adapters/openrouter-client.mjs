import { createCompletionClient } from "../providers/create-completion-client.mjs";
import { defaultOpenRouterModel, provider } from "../providers/provider-descriptors.mjs";

export { defaultOpenRouterModel };

export function requestOpenRouterCompletion({ key, messages, maxTokens, signal,
  model = defaultOpenRouterModel, request = fetch, toolOptions = {} }) {
  return request("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST", redirect: "error",
    headers: { authorization: "Bearer " + key, "content-type": "application/json" },
    signal,
    body: JSON.stringify({
      model, reasoning: { effort: "medium", exclude: true }, messages, max_tokens: maxTokens,
      temperature: 0.2, ...toolOptions,
    }),
  });
}

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

const nonnegativeNumber = value => Number.isFinite(value) && value >= 0;

function numericFields(record, fields, valid) {
  const projected = {};
  if (!isRecord(record)) return projected;
  for (const field of fields) {
    if (valid(record[field])) projected[field] = record[field];
  }
  return projected;
}

export function openRouter(key, model, request = fetch, onUsage, onRetry) {
  return createCompletionClient({ providerId: provider.openrouter, key, model, request, onUsage, onRetry });
}

export function openRouterAccountUsage(key, request = fetch) {
  return async () => {
    let result;
    try {
      const response = await request("https://openrouter.ai/api/v1/key", {
        redirect: "error", signal: AbortSignal.timeout(10_000), headers: { authorization: "Bearer " + key },
      });
      if (response?.ok !== true) throw new Error();
      result = await response.json();
    } catch {
      throw new Error("OpenRouter key usage is unavailable.");
    }
    if (!isRecord(result)) return null;
    const usage = numericFields(result.data, ["usage", "usage_daily", "usage_weekly", "usage_monthly"], nonnegativeNumber);
    return Object.keys(usage).length ? usage : null;
  };
}
