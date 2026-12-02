export const defaultOpenRouterModel = "meta/muse-ember";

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
const tokenCount = value => Number.isSafeInteger(value) && value >= 0;

function numericFields(record, fields, valid) {
  const projected = {};
  if (!isRecord(record)) return projected;
  for (const field of fields) {
    if (valid(record[field])) projected[field] = record[field];
  }
  return projected;
}

function completionUsage(record) {
  if (!isRecord(record)) return undefined;
  const usage = numericFields(record, ["prompt_tokens", "input_tokens", "output_tokens", "completion_tokens"], tokenCount);
  for (const [field, metric] of [
    ["prompt_tokens_details", "cached_tokens"], ["input_tokens_details", "cached_tokens"],
    ["completion_tokens_details", "reasoning_tokens"], ["output_tokens_details", "reasoning_tokens"],
  ]) {
    const details = record[field];
    if (isRecord(details) && tokenCount(details[metric])) usage[field] = { [metric]: details[metric] };
  }
  if (nonnegativeNumber(record.cost)) usage.cost = record.cost;
  return Object.keys(usage).length ? usage : undefined;
}

function incompleteCompletion() {
  return new Error("Assistant model did not complete its turn.");
}

export function openRouter(key, model, request = fetch, onUsage, onRetry) {
  return async (messages, tools, { signal, model: chosen } = {}) => {
    for (const [maxTokens, effort] of [[undefined, "medium"], [131_072, "low"]]) {
      const timeout = AbortSignal.timeout(120_000);
      const began = Date.now();
      const response = await requestOpenRouterCompletion({
        request, key, model: chosen ?? model, messages, maxTokens,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        toolOptions: { reasoning: { effort, exclude: true },
          ...(tools.length ? { provider: { require_parameters: true }, tools } : {}) },
      });
      if (response?.ok !== true) {
        if (!Number.isInteger(response?.status) || response.status < 100 || response.status > 599) {
          throw new Error("Assistant model unavailable.");
        }
        const error = new Error(`Assistant model unavailable (HTTP ${response.status}).`);
        error.status = response.status;
        throw error;
      }
      let result;
      try {
        result = await response.json();
      } catch (error) {
        if (signal?.aborted || timeout.aborted || error?.name === "AbortError" || error?.name === "TimeoutError") throw error;
        throw incompleteCompletion();
      }
      if (!isRecord(result)) throw incompleteCompletion();
      // A rejected completion can still carry billed usage.
      const usage = completionUsage(result.usage);
      onUsage?.(usage, Date.now() - began, chosen ?? model);
      if (!Array.isArray(result.choices) || !isRecord(result.choices[0])) throw incompleteCompletion();
      const { finish_reason: finish, message } = result.choices[0];
      if (finish === "length") {
        onRetry?.(maxTokens, usage);
        continue;
      }
      if (!["tool_calls", "stop"].includes(finish) || !isRecord(message) ||
          (message.content !== undefined && message.content !== null && typeof message.content !== "string") ||
          (message.tool_calls !== undefined && !Array.isArray(message.tool_calls)) ||
          (message.content === undefined && message.tool_calls === undefined)) {
        throw incompleteCompletion();
      }
      return { ...message, usage };
    }
    throw Object.assign(new Error("Assistant model ran out of room."), { reason: "length" });
  };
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
