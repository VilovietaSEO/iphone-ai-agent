import { z } from "zod";
import { credentialNamePattern } from "./credentials.mjs";
import { refuseServerCommand } from "./refuse-server-command.mjs";

export const mcpServerId = z.string().regex(/^[a-z][a-z0-9]{1,11}$/);
export const mcpServerName = z.string().trim().min(2).max(60);
export const mcpServerUrl = z.string().trim().min(12).max(500).url().refine(value => {
  try {
    const address = new URL(value);
    return address.protocol === "https:" && !address.username && !address.password;
  } catch { return false; }
});
export const mcpHeaderName = z.string().trim().regex(/^(?!mcp-|content-|accept$|host$)[A-Za-z][A-Za-z0-9-]{1,40}$/i);
export const mcpCommand = z.string().trim().min(1).max(200).refine(command => !refuseServerCommand(command));
export const mcpCommandArgs = z.array(z.string().max(400)).max(40);
export const mcpEnvironment = z.record(z.string().regex(credentialNamePattern), z.string().regex(credentialNamePattern));

const savedServerId = z.string().regex(/^[a-z][a-z0-9]{1,13}$/);
const shared = { id: savedServerId, name: mcpServerName, addedAt: z.number().optional(), readOnly: z.boolean().optional() };
const remote = z.strictObject({
  ...shared,
  url: mcpServerUrl,
  header: z.strictObject({ name: mcpHeaderName, value: z.string().trim().min(1).max(4007).regex(/^[^\r\n\0]+$/) }).optional(),
  credential: z.strictObject({ name: mcpHeaderName, alias: z.string().regex(credentialNamePattern), bearer: z.boolean().optional() }).optional(),
}).refine(server => !(server.header && server.credential));
const stdio = z.strictObject({ ...shared, command: mcpCommand, args: mcpCommandArgs, envCredentials: mcpEnvironment.optional() });

export const savedServerSchema = z.union([remote, stdio]);
