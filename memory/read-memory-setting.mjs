import { z } from "zod";
import { memoryBackend } from "./memory-port.mjs";

const backendSchema = z.enum(Object.values(memoryBackend));

export function readMemorySetting(env) {
  const named = env.EA_MEMORY?.trim().toLowerCase();
  const parsed = backendSchema.safeParse(named ? named : memoryBackend.auto);
  if (!parsed.success) return { error: "EA_MEMORY must be auto, local, scraper or postgres." };
  return { backend: parsed.data };
}
