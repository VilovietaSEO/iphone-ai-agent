import { z } from "zod";

export const memoryTool = Object.freeze({ get: "memory_get", put: "memory_put" });

export const memoryNoteNotFound = "note not found";

export const memoryBackend = Object.freeze({ auto: "auto", local: "local", scraper: "scraper" });

export const memoryKind = Object.freeze({ local: "local", replicated: "replicated", scraper: "scraper" });

const revision = z.number().int().positive();

export const memoryGetResultSchema = z.union([
  z.strictObject({ ok: z.literal(true), note: z.strictObject({ path: z.string(), content: z.string(), revision }) }),
  z.strictObject({ ok: z.literal(false), error: z.string() }),
]);

export const memoryPutResultSchema = z.union([
  z.strictObject({ ok: z.literal(true), note: z.strictObject({ path: z.string(), revision }) }),
  z.strictObject({ ok: z.literal(false), conflict: z.literal(true) }),
  z.strictObject({ ok: z.literal(false), error: z.string() }),
]);

export const vaultGetResultSchema = z.union([
  z.object({ ok: z.literal(true), note: z.object({ path: z.string(), content: z.string(), revision }) }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

export const vaultPutResultSchema = z.union([
  z.object({ ok: z.literal(true), note: z.object({ path: z.string(), revision }) }),
  z.object({ ok: z.literal(false), conflict: z.literal(true) }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

export const memoryPutArgumentsSchema = z.strictObject({
  path: z.string().min(1),
  content: z.string(),
  baseRevision: z.number().int().nonnegative().optional(),
  title: z.string().optional(),
  props: z.record(z.string(), z.unknown()).optional(),
});
