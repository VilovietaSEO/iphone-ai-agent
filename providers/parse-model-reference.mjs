import { provider } from "./provider-descriptors.mjs";

const providerIds = new Set(Object.values(provider));

export function parseModelReference(text, defaultProvider) {
  const split = text.indexOf(":");
  const prefix = split > 0 ? text.slice(0, split).toLowerCase() : "";
  if (providerIds.has(prefix) && text.length > split + 1) return { provider: prefix, model: text.slice(split + 1) };
  return { provider: defaultProvider, model: text };
}
