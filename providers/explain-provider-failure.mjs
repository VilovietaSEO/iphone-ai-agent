import { provider, providerDescriptors } from "./provider-descriptors.mjs";

const openRouterSentences = Object.freeze({
  credit: "I can’t reach my model because the account is out of credit.",
  limit: "My model is rate-limiting me right now, so I couldn’t answer that one.",
  down: "My model isn’t responding right now, so I couldn’t answer that one.",
  other: "My model rejected that request, so I couldn’t answer it.",
});

const missingModel = (status, detail) => status === 404 || (status === 400 && /model/i.test(String(detail ?? "")));

function openRouterSentence(status) {
  if (status === 402) return openRouterSentences.credit;
  if (status === 429) return openRouterSentences.limit;
  if (status >= 500) return openRouterSentences.down;
  return openRouterSentences.other;
}

export function explainProviderFailure({ providerId, status, detail }) {
  if (providerId === provider.openrouter) return openRouterSentence(status);
  const label = providerDescriptors[providerId]?.label ?? "My model provider";
  if (status === 402) return `I can’t reach my model because the ${label} account is out of credit.`;
  if (status === 429) return `${label} is rate-limiting me right now, so I couldn’t answer that one.`;
  if (status === 403) return `${label} refused the request, so I couldn’t answer that one. The key may have a limit or a restriction.`;
  if (status === 401) return `${label} did not accept my key, so I couldn’t answer that one.`;
  if (missingModel(status, detail)) return `${label} does not have the model I asked for, so I couldn’t answer that one.`;
  if (status >= 500) return `${label} isn’t responding right now, so I couldn’t answer that one.`;
  return `${label} rejected that request, so I couldn’t answer it.`;
}
