import { z } from "zod";

const shared = { id: z.string().min(1), name: z.string().min(1), addedAt: z.number().optional(), readOnly: z.boolean().optional() };

const remoteServer = z.object({ ...shared, url: z.string(), header: z.object({ name: z.string(), value: z.string() }).optional() });

const commandServer = z.object({ ...shared, command: z.string().min(1), args: z.array(z.string()), envCredentials: z.record(z.string(), z.string()).optional() });

export const savedServerSchema = z.union([remoteServer, commandServer]);
