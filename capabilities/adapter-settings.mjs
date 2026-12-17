import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { z } from "zod";

export const adapterTransport = Object.freeze({ http: "http", mcp: "mcp", cli: "cli" });
const adapterId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/u);
const capabilityId = z.string().regex(/^[a-z][a-z0-9]*(?:\.[a-z][a-zA-Z0-9]*)+$/u);
const inputName = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,99}$/u);
const envName = z.string().regex(/^[A-Z][A-Z0-9_]{0,127}$/u);
const endpoint = z.string().url().refine(value => {
  const url = new URL(value);
  const local = url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "[::1]");
  return (url.protocol === "https:" || local) && !url.username && !url.password && !url.hash;
}, "Use HTTPS or a loopback HTTP endpoint, without credentials or a fragment.");

const argumentSettings = {
  parameters: z.record(inputName, inputName).optional(),
  arguments: z.record(inputName, z.json()).optional(),
};
const adapterSettings = z.discriminatedUnion("transport", [
  z.strictObject({ transport: z.literal(adapterTransport.http), url: endpoint,
    method: z.enum(["GET", "POST"]).default("GET"), bearerEnv: envName.optional(), ...argumentSettings }),
  z.strictObject({ transport: z.literal(adapterTransport.mcp),
    tool: z.string().regex(/^[a-z][a-z0-9]{0,11}__[a-z0-9_]+$/u).max(64), ...argumentSettings }),
  z.strictObject({ transport: z.literal(adapterTransport.cli),
    command: z.string().max(1024).refine(isAbsolute), args: z.array(z.string().max(4096)).max(64).default([]),
    environment: z.record(envName, envName).optional() }),
]).superRefine((adapter, context) => {
  const parameterNames = Object.values(adapter.parameters ?? {});
  if (new Set(parameterNames).size !== parameterNames.length ||
      parameterNames.some(name => Object.hasOwn(adapter.arguments ?? {}, name))) {
    context.addIssue({ code: "custom", path: ["parameters"], message: "Each parameter must have its own argument name." });
  }
  if (adapter.method === "GET" && Object.values(adapter.arguments ?? {}).some(value => value !== null && typeof value === "object")) {
    context.addIssue({ code: "custom", path: ["arguments"], message: "GET arguments must be scalar." });
  }
});

export const capabilitySettingsSchema = z.strictObject({
  version: z.literal(1),
  adapters: z.record(adapterId, adapterSettings).default({}),
  bindings: z.record(capabilityId, z.union([adapterId, z.strictObject({ adapter: adapterId, projection: z.json() })]).nullable()).default({}),
}).superRefine(({ adapters, bindings }, context) => {
  for (const [capability, binding] of Object.entries(bindings)) {
    const adapter = binding?.adapter ?? binding;
    if (adapter !== null && !Object.hasOwn(adapters, adapter)) context.addIssue({
      code: "custom", path: ["bindings", capability], message: "Select a defined adapter, or use null to disable the capability.",
    });
  }
});

export async function readCapabilitySettings(path) {
  if (!path) return capabilitySettingsSchema.parse({ version: 1 });
  if (!isAbsolute(path)) throw new Error("EA_CAPABILITY_SETTINGS must be an absolute file path.");
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => null);
  if (!file) throw new Error("The capability settings file could not be opened.");
  let rawSettings;
  try {
    const maxBytes = 128 * 1024;
    const metadata = await file.stat();
    if (!metadata.isFile() || metadata.size > maxBytes || metadata.mode & 0o022 ||
        (process.getuid && metadata.uid !== process.getuid())) throw new Error();
    const bytes = Buffer.alloc(maxBytes + 1);
    const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
    if (bytesRead > maxBytes || bytesRead !== metadata.size) throw new Error();
    rawSettings = JSON.parse(bytes.toString("utf8", 0, bytesRead));
  } catch {
    throw new Error("Capability settings must be an owner-controlled JSON file of at most 128 KiB.");
  } finally { await file.close(); }
  const settings = capabilitySettingsSchema.safeParse(rawSettings);
  if (!settings.success) throw new Error(`Invalid capability settings at ${settings.error.issues[0].path.join(".") || "root"}.`);
  return settings.data;
}
