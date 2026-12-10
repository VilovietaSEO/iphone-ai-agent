import { z } from "zod";

export const maximumFrameBytes = 65_536;
export const maximumOperations = 128;
export const maximumSourceBytes = 32_768;
export const maximumRunSummaryBytes = 4096;
export const maximumArtifactBytes = 1_048_576;

const byteBound = limit => z.string().max(limit).refine(value => Buffer.byteLength(value) <= limit, {
  message: `Cannot exceed ${limit} UTF-8 bytes`,
});

export const languageSchema = z.enum(["python", "javascript", "typescript"]);
export const backendSchema = z.enum(["local", "remote"]);
export const runIdSchema = z.uuid().regex(/^[a-f0-9-]+$/u);
export const digestSchema = z.string().regex(/^[a-f0-9]{64}$/u);
export const sourceSchema = byteBound(maximumSourceBytes).min(1);
export const actorSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("messages"), chatId: z.number().int().positive() }),
  z.strictObject({ kind: z.literal("operator"), id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/u) }),
]);

const skillScriptSchema = z.strictObject({
  skill: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/u),
  revision: digestSchema,
  script: z.string().regex(/^(?:scripts\/)?[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}\.(?:py|js|mjs|ts|mts)$/u),
  args: z.array(byteBound(1024)).max(16).optional(),
});

export const runCodeSchema = z.strictObject({
  language: languageSchema,
  code: z.union([sourceSchema, skillScriptSchema]),
  backend: z.enum(["auto", "local", "remote"]).default("auto"),
});

export function skillScriptName(path) {
  return path.replace(/^scripts\//u, "");
}

export function normalizeSkillScriptCode(code) {
  if (typeof code !== "string" || !code.trimStart().startsWith("{")) return code;
  try {
    const request = skillScriptSchema.safeParse(JSON.parse(code));
    return request.success ? request.data : code;
  } catch {
    return code;
  }
}

export const sequenceSchema = z.number().int().min(1).max(maximumOperations);
export const operationNameSchema = z.string().max(72).regex(/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/u);

function plainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isBoundedJson(value) {
  const stack = [[value, 0]];
  let nodes = 0;
  let stringBytes = 0;
  while (stack.length) {
    const [current, depth] = stack.pop();
    if (++nodes > 4096 || depth > 24) return false;
    if (typeof current === "string") {
      stringBytes += Buffer.byteLength(current);
      if (stringBytes > maximumFrameBytes) return false;
    } else if (Array.isArray(current)) {
      if (nodes + stack.length + current.length > 4096) return false;
      for (const child of current) stack.push([child, depth + 1]);
    } else if (plainObject(current)) {
      const keys = Object.keys(current);
      if (nodes + stack.length + keys.length > 4096) return false;
      for (const key of keys) {
        stringBytes += Buffer.byteLength(key);
        if (stringBytes > maximumFrameBytes) return false;
        stack.push([current[key], depth + 1]);
      }
    } else if (current !== null && typeof current !== "boolean" && !Number.isFinite(current)) {
      return false;
    }
  }
  return Buffer.byteLength(JSON.stringify(value)) <= maximumFrameBytes;
}

export const boundedJsonSchema = z.custom(isBoundedJson, "Expected bounded JSON");
const argsSchema = boundedJsonSchema.refine(plainObject, "Expected an arguments object");
const frameFits = frame => Buffer.byteLength(JSON.stringify(frame)) <= maximumFrameBytes;

export const operationFrameSchema = z.strictObject({
  kind: z.literal("operation"),
  sequence: sequenceSchema,
  name: operationNameSchema,
  args: argsSchema,
}).refine(frameFits, "Operation frame exceeds the size limit");

export const operationResultSchema = z.discriminatedUnion("ok", [
  z.strictObject({
    kind: z.literal("result"),
    sequence: sequenceSchema,
    ok: z.literal(true),
    value: boundedJsonSchema,
  }),
  z.strictObject({
    kind: z.literal("result"),
    sequence: sequenceSchema,
    ok: z.literal(false),
    error: byteBound(768).min(1),
  }),
]).refine(frameFits, "Operation result exceeds the size limit");

export const finalFrameSchema = z.strictObject({
  kind: z.literal("final"),
  value: boundedJsonSchema,
}).refine(frameFits, "Final frame exceeds the size limit");

export const artifactRefSchema = z.strictObject({
  artifactId: runIdSchema,
  digest: digestSchema,
  bytes: z.number().int().min(0).max(maximumArtifactBytes),
  mediaType: z.enum(["text/plain", "application/json", "image/png", "image/jpeg", "application/pdf", "application/octet-stream"]),
});

export const runResultSchema = z.strictObject({
  summary: byteBound(maximumRunSummaryBytes).min(1),
  artifacts: z.array(artifactRefSchema).max(8).default([]),
});

export const runReceiptSchema = z.strictObject({
  runId: runIdSchema,
  actorHash: digestSchema,
  backend: backendSchema,
  language: languageSchema,
  sourceHash: digestSchema,
  startedAt: z.number().int().nonnegative(),
  finishedAt: z.number().int().nonnegative(),
  outcome: z.enum(["completed", "blocked", "unknown", "cancelled"]),
  resultHash: digestSchema.nullable(),
  result: runResultSchema.optional(),
}).refine(receipt => receipt.finishedAt >= receipt.startedAt, "Receipt time precedes run")
  .refine(receipt => (receipt.resultHash === null) === (receipt.result === undefined), "Result and result hash must be present together");

export const operationRefSchema = z.strictObject({
  runId: runIdSchema,
  operationId: runIdSchema,
  sequence: sequenceSchema,
  digest: digestSchema,
});

export const approvalSchema = z.enum(["not-required", "owner-approved", "session-approved", "standing-approved", "denied"]);
export const effectSchema = z.enum(["read", "write"]);
export const operationOutcomeSchema = z.enum(["confirmed", "blocked", "unknown"]);

export const operationReceiptSchema = z.strictObject({
  ...operationRefSchema.shape,
  actorHash: digestSchema,
  name: operationNameSchema,
  effect: effectSchema,
  argsHash: digestSchema,
  resultHash: digestSchema.nullable(),
  approval: z.union([approvalSchema, z.literal("pending")]),
  outcome: z.enum(["pending", "claimed", "confirmed", "blocked", "unknown"]),
  at: z.number().int().nonnegative(),
});
