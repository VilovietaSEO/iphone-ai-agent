import { provider } from "./provider-descriptors.mjs";

const pricePerToken = price => {
  if (price === null || price === undefined || price === "") return null;
  const number = Number(price);
  return Number.isFinite(number) && number >= 0 ? number / 1_000_000 : null;
};

export function normalizeModelEntry(providerId, entry) {
  if (typeof entry?.id !== "string" || !entry.id) return null;
  if (providerId === provider.xfield) {
    const outputs = entry.architecture?.output_modalities;
    if (!Array.isArray(outputs) || outputs.length !== 1 || outputs[0] !== "text") return null;
  }
  if (providerId !== provider.venice) return entry;

  const specs = entry.model_spec;
  if (entry.type !== "text" || specs?.offline === true) return null;
  const capabilities = specs?.capabilities;
  return {
    id: entry.id,
    name: specs?.name ?? entry.id,
    created: entry.created,
    context_length: entry.context_length ?? specs?.availableContextTokens,
    pricing: {
      prompt: pricePerToken(specs?.pricing?.input?.usd),
      completion: pricePerToken(specs?.pricing?.output?.usd),
    },
    supported_parameters: capabilities?.supportsFunctionCalling ? ["tools"] : [],
    supports_reasoning: capabilities?.supportsReasoning === true,
    architecture: { input_modalities: capabilities?.supportsVision ? ["text", "image"] : ["text"], output_modalities: ["text"] },
  };
}
