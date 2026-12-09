import { createHash } from "node:crypto";
import { z } from "zod";
import { durableTextIsSafe } from "../../durable-memory/check-durable-text.mjs";

const plain = max => z.string().trim().min(1).max(max).refine(durableTextIsSafe);
const label = plain(120);
const key = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/u).refine(key => !["constructor", "prototype"].includes(key));
const cleanLabel = value => value.normalize("NFKC").trim().replace(/\s+/gu, " ");
const identity = value => createHash("sha256").update(cleanLabel(value).toLowerCase()).digest("hex").slice(0, 24);
const field = z.strictObject({ key, description: plain(120) });
const fields = z.array(field).min(1).max(4).refine(values => new Set(values.map(value => value.key)).size === values.length)
  .describe("List only the facts to find for each subject. The report includes the source URL and an exact supporting excerpt for every finding automatically. Add a URL as a field only when the URL itself is a requested fact.");
const domain = z.string().trim().toLowerCase().max(180)
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/u);
const common = { brief: plain(500), fields,
  sourceDomains: z.array(domain).min(1).max(6).optional()
    .describe("Only public source domains Alex named or unambiguously requested, such as developer.mozilla.org for MDN."), };

export const researchRequestSchema = z.strictObject({ ...common, items: z.array(label).min(2).max(24) });

export const researchPlanSchema = z.strictObject({
  ...common,
  items: z.array(z.strictObject({ id: z.string().regex(/^[a-f0-9]{24}$/u), label })).min(2).max(16),
}).refine(plan => new Set(plan.items.map(item => item.id)).size === plan.items.length &&
  plan.items.every(item => identity(item.label) === item.id));

export function normalizeResearchPlan(input) {
  const { items, ...scope } = researchRequestSchema.parse(input);
  const unique = new Map();
  for (const raw of items) {
    const label = cleanLabel(raw);
    const id = identity(label);
    if (!unique.has(id)) unique.set(id, { id, label });
  }
  return researchPlanSchema.parse({ ...scope, items: [...unique.values()] });
}

export const publicResearchUrl = z.url({ protocol: /^https?$/u }).max(400).refine(durableTextIsSafe).refine(value => {
  const url = new URL(value);
  return !url.username && !url.password && !/\s/u.test(value);
});

const finding = z.strictObject({ value: plain(140), url: publicResearchUrl, excerpt: plain(180) });
const success = z.strictObject({ status: z.literal("success"), fields: z.record(key, finding) });
export const researchFailure = Object.freeze({ transient: "transient", unverified: "unverified",
  unavailable: "unavailable", limited: "rate_limited", access: "access_denied",
  modelLimited: "model_rate_limited", modelAccess: "model_access_denied" });
const failure = z.strictObject({ status: z.literal("failure"), reason: z.enum(Object.values(researchFailure)) });
export const researchResultSchema = z.discriminatedUnion("status", [success, failure]);

export function readResearchResult(result, fields) {
  const parsed = researchResultSchema.safeParse(result);
  if (!parsed.success) return { status: "failure", reason: researchFailure.unverified };
  const found = parsed.data;
  if (found.status === "success" && (Object.keys(found.fields).length !== fields.length ||
      fields.some(({ key }) => !Object.hasOwn(found.fields, key)))) {
    return { status: "failure", reason: researchFailure.unverified };
  }
  return found;
}
