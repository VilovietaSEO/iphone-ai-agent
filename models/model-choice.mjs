import { parseModelReference } from "../providers/parse-model-reference.mjs";
import { normalizeModelEntry } from "../providers/normalize-model-entry.mjs";
import { provider, providerDescriptors } from "../providers/provider-descriptors.mjs";

export const modelPattern = /^[a-z0-9][A-Za-z0-9._-]{0,60}\/[a-z0-9][A-Za-z0-9._:-]{0,80}$/;
const nativeModelPattern = /^[a-z0-9][A-Za-z0-9._-]{0,140}$/;
export const modelReferencePattern = new RegExp(`^(?:(?:openrouter:)?${modelPattern.source.slice(1, -1)}|(?:(?:venice|xfield):)?${nativeModelPattern.source.slice(1, -1)})$`);
export const validModelId = (providerId, model) => (providerId === provider.openrouter ? modelPattern : nativeModelPattern).test(model);
export const modelReference = ({ provider, model }) => `${provider}:${model}`;
export const smallContext = 200_000;

const own = (record, name) => (record && typeof name === "string" && Object.hasOwn(record, name) ? record[name] : undefined);

export function skillModel(settings, catalog, name) {
  const chosen = own(settings?.models?.skills, name);
  if (chosen) return { model: chosen, from: "Alex's choice" };
  const named = (catalog ?? []).find(skill => skill.name === name)?.model;
  return named ? { model: named, from: "the skill's own file" } : null;
}

export const usualModelChoice = (settings, defaultProvider) => settings?.models?.usual
  ? parseModelReference(settings.models.usual, defaultProvider) : undefined;

export function chooseModel(settings, { activeSkills = [], catalog = [], defaultProvider = provider.openrouter } = {}) {
  for (const name of [...activeSkills].reverse()) {
    const found = skillModel(settings, catalog, name);
    if (found) return parseModelReference(found.model, defaultProvider);
  }
  return usualModelChoice(settings, defaultProvider);
}

export function skillModels(settings, catalog = []) {
  const names = [...new Set([...catalog.map(skill => skill.name), ...Object.keys(settings?.models?.skills ?? {})])].sort();
  return names.flatMap(skill => {
    const found = skillModel(settings, catalog, skill);
    return found ? [{ skill, ...found }] : [];
  });
}

export const refusedByProvider = error => error?.code === "PROVIDER_NOT_CONFIGURED" || Number.isInteger(error?.status) && error.status >= 400 && error.status <= 499 && error.status !== 429;

export function createModelCatalog({ providerId, key, request = fetch, now = Date.now, keepMs = 6 * 3_600_000 } = {}) {
  const descriptor = Object.hasOwn(providerDescriptors, providerId) ? providerDescriptors[providerId] : undefined;
  if (!descriptor?.catalog) {
    return Object.assign(async () => [], { note: "This provider has no model catalog." });
  }
  const openRouter = providerId === provider.openrouter;
  let kept;
  return async () => {
    if (kept && now() - kept.at < keepMs) return kept.models;
    const response = await request(`${descriptor.baseUrl}/models${openRouter ? "?output_modalities=all" : ""}`, {
      ...(key && !openRouter ? { headers: { authorization: "Bearer " + key } } : {}),
      redirect: "error", signal: AbortSignal.timeout(15_000),
    });
    const unavailable = () => new Error(`${descriptor.label}'s model list is unavailable.`);
    if (response?.ok !== true) throw unavailable();
    const listed = (await response.json())?.data;
    if (!Array.isArray(listed)) throw unavailable();
    kept = { at: now(), models: listed.map(entry => normalizeModelEntry(providerId, entry)).filter(Boolean) };
    return kept.models;
  };
}

export const sharedModelCatalog = Object.freeze({ openrouter: createModelCatalog({ providerId: provider.openrouter }) });
export const callsTools = (entry, providerId = provider.openrouter) => Array.isArray(entry?.supported_parameters)
  ? entry.supported_parameters.includes("tools")
  : providerId === provider.xfield;

const perMillion = price => {
  const each = Number(price);
  return price !== undefined && price !== null && price !== "" && Number.isFinite(each) && each >= 0 ? Math.round(each * 1e10) / 1e4 : null;
};

export const describeModel = entry => ({
  id: entry.id, name: typeof entry.name === "string" ? entry.name : entry.id,
  contextLength: Number.isSafeInteger(entry.context_length) ? entry.context_length : null,
  promptPerMillion: perMillion(entry.pricing?.prompt), completionPerMillion: perMillion(entry.pricing?.completion),
  readsImages: Array.isArray(entry.architecture?.input_modalities) && entry.architecture.input_modalities.includes("image"),
});

export function matchModels(models, query, limit = 6, providerId = provider.openrouter) {
  const words = [...new Set(query.toLowerCase().split(/[^a-z0-9.]+/).filter(word => word.length > 1))];
  return models.filter(entry => callsTools(entry, providerId) && validModelId(providerId, entry.id))
    .map(entry => {
      const text = `${entry.id} ${typeof entry.name === "string" ? entry.name : ""}`.toLowerCase();
      return { entry, hits: words.filter(word => text.includes(word)).length };
    })
    .filter(item => item.hits > 0)
    .sort((a, b) => b.hits - a.hits || (Number(b.entry.created) || 0) - (Number(a.entry.created) || 0))
    .slice(0, limit).map(item => describeModel(item.entry));
}
