import { z } from "zod";
import { provider } from "./provider-descriptors.mjs";

const settingSchema = z.enum(Object.values(provider));

export function readProviderSetting(env) {
  const text = String(env?.EA_PROVIDER ?? "").trim().toLowerCase();
  if (!text) return provider.openrouter;
  const parsed = settingSchema.safeParse(text);
  return parsed.success ? parsed.data : { error: "EA_PROVIDER must be openrouter, venice or xfield." };
}
