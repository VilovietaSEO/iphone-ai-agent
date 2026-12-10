import { provider, providerDescriptors } from "./provider-descriptors.mjs";

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const nonnegativeNumber = value => Number.isFinite(value) && value >= 0;
const tokenCount = value => Number.isSafeInteger(value) && value >= 0;
const detailLimit = 500;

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
  const usage = numericFields(record, ["prompt_tokens", "input_tokens", "output_tokens", "completion_tokens", "cache_read_input_tokens"], tokenCount);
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

function usageOf(providerId, result) {
  const raw = isRecord(result.usage) ? result.usage : undefined;
  if (providerId === provider.venice && raw && isRecord(result.cost)) return completionUsage({ ...raw, cost: result.cost.usd });
  return completionUsage(raw);
}

const incompleteCompletion = () => new Error("Assistant model did not complete its turn.");

function requestBody({ descriptor, model, messages, maxTokens, effort, tools, toolChoice }) {
  const openRouter = descriptor.id === provider.openrouter;
  const floor = descriptor.reasoningBudget;
  const budget = maxTokens !== undefined && maxTokens < floor ? floor : maxTokens;
  return {
    model, ...(openRouter ? { reasoning: { effort, exclude: true } } : {}), messages, max_tokens: budget, temperature: 0.2,
    ...descriptor.extraBody,
    ...(tools.length ? { ...(openRouter ? { provider: { require_parameters: true } } : {}), tools, tool_choice: toolChoice } : {}),
  };
}

async function readDetail(response, key) {
  try {
    const text = typeof response.text === "function" ? await response.text() : "";
    return String(text).split(key).join("[key]").slice(0, detailLimit);
  } catch {
    return "";
  }
}

async function failedRequest(response, key, providerId) {
  if (!Number.isInteger(response?.status) || response.status < 100 || response.status > 599) {
    throw new Error("Assistant model unavailable.");
  }
  const error = new Error(`Assistant model unavailable (HTTP ${response.status}).`);
  error.status = response.status;
  error.providerId = providerId;
  error.detail = await readDetail(response, key);
  throw error;
}

function checkedChoice(result) {
  if (!Array.isArray(result.choices) || !isRecord(result.choices[0])) throw incompleteCompletion();
  const { finish_reason: finish, message } = result.choices[0];
  return { finish, message };
}

function validMessage(finish, message) {
  return ["tool_calls", "stop"].includes(finish) && isRecord(message) &&
    (message.content === undefined || message.content === null || typeof message.content === "string") &&
    (message.tool_calls === undefined || Array.isArray(message.tool_calls)) &&
    !(message.content === undefined && message.tool_calls === undefined);
}

export function createCompletionClient({ providerId, key, model, request = fetch, onUsage, onRetry }) {
  const descriptor = providerDescriptors[providerId];
  return async (messages, tools, { signal, model: chosen, maxTokens: requested, toolChoice, onDispatch } = {}) => {
    for (const [index, [maxTokens, effort]] of [[requested, "medium"], [131_072, "low"]].entries()) {
      const timeout = AbortSignal.timeout(120_000);
      const began = Date.now();
      const body = requestBody({ descriptor, model: chosen ?? model, messages, maxTokens, effort, tools, toolChoice });
      if (onDispatch) {
        try { onDispatch({ messages: body.messages, tools: body.tools ?? [], provider: descriptor.id, attempt: index + 1 }); }
        catch { /* Diagnostics must not prevent the provider request. */ }
      }
      const response = await request(`${descriptor.baseUrl}/chat/completions`, {
        method: "POST", redirect: "error",
        headers: { authorization: "Bearer " + key, "content-type": "application/json" },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        body: JSON.stringify(body),
      });
      if (response?.ok !== true) await failedRequest(response, key, providerId);
      let result;
      try {
        result = await response.json();
      } catch (error) {
        if (signal?.aborted || timeout.aborted || error?.name === "AbortError" || error?.name === "TimeoutError") throw error;
        throw incompleteCompletion();
      }
      if (!isRecord(result)) throw incompleteCompletion();
      const usage = usageOf(providerId, result);
      onUsage?.(usage, Date.now() - began, chosen ?? model);
      const { finish, message } = checkedChoice(result);
      if (finish === "length") {
        onRetry?.(maxTokens, usage);
        continue;
      }
      if (!validMessage(finish, message)) throw incompleteCompletion();
      return { ...message, usage };
    }
    throw Object.assign(new Error("Assistant model ran out of room."), { reason: "length" });
  };
}
