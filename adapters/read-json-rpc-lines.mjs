import { z } from "zod";

export const jsonRpcMessageSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
  error: z.object({ code: z.number().optional(), message: z.string().optional() }).optional(),
});

export function readJsonRpcLines(buffer) {
  const lines = buffer.split("\n");
  const rest = lines.pop();
  const messages = [];
  let skipped = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    let parsed;
    try { parsed = JSON.parse(line); } catch { skipped++; continue; }
    const checked = jsonRpcMessageSchema.safeParse(parsed);
    if (checked.success) messages.push(checked.data); else skipped++;
  }
  return { messages, rest, skipped };
}
