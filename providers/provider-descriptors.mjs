import { z } from "zod";
import { defaultOpenRouterModel } from "../adapters/openrouter-client.mjs";

export const provider = Object.freeze({ openrouter: "openrouter", venice: "venice", xfield: "xfield" });

export const providerDescriptorSchema = z.strictObject({
  id: z.enum(Object.values(provider)),
  label: z.string().min(1),
  baseUrl: z.string().url(),
  keyNames: z.array(z.string().min(1)).min(1),
  defaultModel: z.string().min(1),
  shortList: z.array(z.string().min(1)),
  extraBody: z.record(z.string(), z.unknown()),
  reasoningBudget: z.number().int().nonnegative(),
  catalog: z.boolean(),
  accountUsage: z.boolean(),
  transcription: z.boolean(),
  decisionsEndpoint: z.boolean(),
});

const xfieldShortList = Object.freeze([
  "qwen-3.8-27b-uncensored", "deepseek-v4.1-flash-1017-uncensored", "glm-5.3-flash-uncensored",
  "glm-5.3-uncensored", "kimi-k3.1-pro-uncensored", "ergo-1.0-cyber",
]);

const descriptors = [
  {
    id: provider.openrouter, label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1",
    keyNames: ["IMESSAGE_OPENROUTER_KEY", "OPENROUTER_API_KEY"], defaultModel: defaultOpenRouterModel,
    shortList: [], extraBody: {}, reasoningBudget: 0,
    catalog: true, accountUsage: true, transcription: true, decisionsEndpoint: true,
  },
  {
    id: provider.venice, label: "Venice", baseUrl: "https://api.venice.ai/api/v1",
    keyNames: ["VENICE_API_KEY"], defaultModel: "deepseek-v4-1-flash-uncensored",
    shortList: ["deepseek-v4-1-flash-uncensored", "glm-5-3-flash-uncensored"],
    extraBody: { venice_parameters: { include_venice_system_prompt: false } }, reasoningBudget: 600,
    catalog: true, accountUsage: true, transcription: true, decisionsEndpoint: false,
  },
  {
    id: provider.xfield, label: "xfield", baseUrl: "https://xfield.cloud.brutal.ai/api/v1",
    keyNames: ["XFIELD_API_KEY"], defaultModel: xfieldShortList[0], shortList: [...xfieldShortList],
    extraBody: {}, reasoningBudget: 600,
    catalog: true, accountUsage: false, transcription: false, decisionsEndpoint: false,
  },
];

export const providerDescriptors = Object.freeze(
  Object.fromEntries(descriptors.map(descriptor => [descriptor.id, Object.freeze(providerDescriptorSchema.parse(descriptor))])));
