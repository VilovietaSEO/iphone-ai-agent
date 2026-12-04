import { createModelCatalog, modelPattern } from "../model-choice.mjs";
import { createCompletionClient } from "./create-completion-client.mjs";
import { createCompletionRouter } from "./create-completion-router.mjs";
import { parseModelReference } from "./parse-model-reference.mjs";
import { provider, providerDescriptors } from "./provider-descriptors.mjs";
import { readProviderSetting } from "./read-provider-setting.mjs";

const nativeModel = /^[a-z0-9][A-Za-z0-9._-]{0,140}$/;

export function readModelConfiguration(env, { required }) {
  const setting = readProviderSetting(env);
  if (setting.error) return setting;
  const specified = env.EA_MODEL?.trim();
  const selected = specified ? parseModelReference(specified, setting) : { provider: setting };
  const descriptor = providerDescriptors[selected.provider];
  const model = selected.model ?? descriptor.defaultModel;
  if (required && !(descriptor.id === provider.openrouter ? modelPattern : nativeModel).test(model)) {
    return { error: descriptor.id === provider.openrouter ? "EA_MODEL must be an OpenRouter model name such as provider/model."
      : `EA_MODEL must be a ${descriptor.label} model name.` };
  }
  const keys = Object.fromEntries(Object.values(providerDescriptors).map(({ id, keyNames }) =>
    [id, keyNames.map(name => env[name]?.trim()).find(Boolean)]));
  if (required && !keys[descriptor.id]) return { error: `Configure ${descriptor.keyNames[0]} to use ${descriptor.label}.` };
  return { descriptor, keys, model };
}

export function createProviderModels({ descriptor, keys, model }, { onUsage, onRetry } = {}) {
  const clients = {};
  const catalogs = {};
  for (const item of Object.values(providerDescriptors)) {
    const key = keys[item.id];
    if (!key) continue;
    clients[item.id] = createCompletionClient({
      providerId: item.id, key, model: item.id === descriptor.id ? model : item.defaultModel,
      onUsage: onUsage && ((usage, ms, used) => onUsage(item.id, usage, ms, used)), onRetry,
    });
    catalogs[item.id] = createModelCatalog({ providerId: item.id, key });
  }
  return { complete: createCompletionRouter({ defaultProvider: descriptor.id, clients }), catalogs };
}

export async function readCompactionLimit({ limit, model, catalog, log }) {
  try {
    const entry = (await catalog()).find(item => item.id === model);
    if (Number.isSafeInteger(entry?.context_length) && entry.context_length > 1) {
      const adjusted = Math.min(limit, Math.floor(0.7 * entry.context_length));
      if (adjusted < limit) log(`The model context window sets the compaction limit to ${adjusted} tokens.`);
      return adjusted;
    }
  } catch {
    log("The model list could not be read. Keeping the configured compaction limit.");
    return limit;
  }
  log("The model context length is unavailable. Keeping the configured compaction limit.");
  return limit;
}
