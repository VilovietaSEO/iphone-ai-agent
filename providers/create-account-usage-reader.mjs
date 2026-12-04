import { openRouterAccountUsage } from "../adapters/openrouter-client.mjs";
import { provider, providerDescriptors } from "./provider-descriptors.mjs";

const balance = value => Number.isFinite(value) && value >= 0 ? value : null;

export function createAccountUsageReader({ providerId, key, request = fetch }) {
  const descriptor = providerDescriptors[providerId];
  if (!descriptor?.accountUsage || !key) return undefined;
  if (providerId === provider.openrouter) return openRouterAccountUsage(key, request);
  return async () => {
    try {
      const response = await request(`${descriptor.baseUrl}/api_keys/rate_limits`, {
        redirect: "error", signal: AbortSignal.timeout(10_000), headers: { authorization: "Bearer " + key },
      });
      if (!response?.ok) return null;
      const { data } = await response.json();
      return { usd: balance(data?.balances?.USD), diem: balance(data?.balances?.DIEM) };
    } catch {
      return null;
    }
  };
}
