import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { commitmentRevision } from "../on-time.mjs";
import { durableTextIsSafe } from "../../durable-memory/check-durable-text.mjs";

const phrase = max => z.string().trim().min(1).max(max).refine(durableTextIsSafe);
const digest = text => createHash("sha256").update(text).digest("hex");
const kinds = ["draft_reply", "draft_message", "checklist"];
const sources = ["gmail_get_thread", "slack_search_messages", "slack_get_thread", "read_service_connection", "report_artifact_read", "artifact_read"];
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/u);
const primitive = z.union([z.string().max(700), z.number(), z.boolean()]);
const argsSchema = z.record(z.string(), z.union([primitive, z.record(z.string(), primitive)])).refine(value =>
  Buffer.byteLength(JSON.stringify(value)) <= 1800 && durableTextIsSafe(JSON.stringify(value)));
const sourceSchema = z.strictObject({ name: z.enum(sources), args: argsSchema, fingerprint: fingerprint });
const time = z.int().nonnegative();
const lifetime = 24 * 60 * 60_000;

export const offerProposalSchema = z.strictObject({
  title: phrase(80),
  workKey: phrase(100).describe("Stable project and distinct deliverable, reused while the underlying work stays the same."),
  whyNow: phrase(220).describe("One concrete change or open dependency supported by the reads. Mention what is still unknown when it matters."),
  action: z.enum(kinds),
  deliverable: phrase(140).describe("An infinitive phrase after I can, such as draft one Slack message about the open launch blockers."),
  evidence: z.array(z.strictObject({ id: z.string().min(1).max(160),
    excerpt: phrase(180).refine(value => value.length >= 12).describe("An exact contiguous excerpt from the read supporting what changed or remains open."),
  })).min(1).max(2),
  deadline: z.iso.datetime({ offset: true }).optional().describe("Only a verified deadline, with its timezone."),
});

export const offerCandidateSchema = offerProposalSchema.omit({ evidence: true }).extend({
  sources: z.array(sourceSchema).min(1).max(2),
  recommendation: phrase(280).optional(),
  commitment: commitmentRevision.optional(),
});
export const offerRecordSchema = offerCandidateSchema.extend({
  id: z.uuid(), key: fingerprint, createdAt: time, expiresAt: time,
  status: z.enum(["queued", "offered", "dismissed", "stale", "accepted"]),
  reason: phrase(150).optional(),
  offeredAt: time.optional(), groupId: z.uuid().optional(), position: z.int().min(1).max(2).optional(),
});

function sortedObject(value) {
  if (Array.isArray(value)) return value.map(sortedObject);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortedObject(value[key])]));
  }
  return value;
}

const isArtifact = tool => ["artifact_read", "report_artifact_read"].includes(tool);
const readOperations = new Set(["get-thread-replies", "search-messages"]);
function snapshotOf(tool, result) {
  if (isArtifact(tool)) return { text: result.text, offset: result.offset, nextOffset: result.nextOffset, totalBytes: result.totalBytes };
  const payload = result.data ?? result.result ?? result;
  const messageSet = payload.thread?.messages ?? payload.messages;
  if (Array.isArray(messageSet)) return messageSet;
  if (Array.isArray(messageSet?.matches)) return messageSet.matches;
  return Object.fromEntries(Object.entries(payload).filter(([key]) => !["elapsedMs", "durationMs", "requestId", "queriedAt"].includes(key)));
}

export function offerSource(tool, args, result) {
  if (!sources.includes(tool) || !result || typeof result !== "object" || result.error || result.ok === false ||
      result.success === false || result.partial === true || result.delivery?.sourceIsError === true ||
      ["pending", "queued", "running", "failed"].includes(result.status) ||
      Object.hasOwn(result, "preview") || result.delivery?.artifacts?.length) return;
  if (tool === "read_service_connection" &&
      (!readOperations.has(args.tool) || typeof args.connectionId !== "string" || !args.connectionId || !args.args)) return;
  if (isArtifact(tool) && (typeof result.text !== "string" || !result.text.trim())) return;
  let encoded;
  try {
    encoded = JSON.stringify(result);
    if (Buffer.byteLength(encoded) > 32_000) return;
    const parsed = sourceSchema.safeParse({ name: tool, args, fingerprint: digest(JSON.stringify(sortedObject(snapshotOf(tool, result)))) });
    if (parsed.success) return parsed.data;
  } catch { /* No repeatable evidence was available. */ }
}

const normalize = text => text.replace(/\s+/gu, " ").trim();
function containsExcerpt(result, excerpt) {
  if (typeof result === "string") return normalize(result).includes(excerpt);
  return Boolean(result && typeof result === "object" && Object.values(result).some(value => containsExcerpt(value, excerpt)));
}

export function bindOfferProposals(proposals, references) {
  const candidates = [];
  for (const proposal of proposals) {
    const observed = proposal.evidence.map(({ id, excerpt }) => {
      const reference = references.get(id);
      return reference && containsExcerpt(reference.result, normalize(excerpt)) ? reference.source : undefined;
    });
    if (observed.some(item => !item) || new Set(observed.map(item => item.fingerprint)).size !== observed.length) return;
    const { evidence: _evidence, ...body } = proposal;
    candidates.push({ ...body, sources: observed });
  }
  return candidates;
}

export function addOffers(state, candidates, at) {
  const autonomy = state.autonomy ??= {};
  const offers = (autonomy.offers ?? []).filter(item => item.createdAt > at - 7 * lifetime &&
    (item.status !== "queued" || item.expiresAt > at));
  const selected = [];
  const evidenceKey = sources => sources.map(source => source.fingerprint).sort().join(":");
  for (const candidate of candidates.map(entry => offerCandidateSchema.safeParse(entry)).filter(entry => entry.success).map(entry => entry.data)
    .sort((a, b) => (Date.parse(a.deadline) || Infinity) - (Date.parse(b.deadline) || Infinity))) {
    const key = digest(candidate.workKey.trim().toLowerCase());
    const deadline = candidate.deadline ? Date.parse(candidate.deadline) : at + lifetime;
    if (deadline <= at || offers.some(item => item.key === key && (
      item.status === "accepted" || item.status === "dismissed" || item.expiresAt > at ||
      evidenceKey(item.sources) === evidenceKey(candidate.sources)))) continue;
    const entry = { ...candidate, id: randomUUID(), key, createdAt: at, expiresAt: Math.min(deadline, at + lifetime), status: "queued" };
    offers.push(entry);
    selected.push(entry);
    if (selected.length >= 2) break;
  }
  autonomy.offers = offers.slice(-12);
  return selected;
}

export const offersFor = (state, ids) => ids.flatMap(id => {
  const offer = state.autonomy?.offers?.find(item => item.id === id);
  return offer ? [offer] : [];
});

export function renderOfferText(offers) {
  const sentence = text => /[.!?]$/u.test(text) ? text : `${text}.`;
  const lead = offers.map(offer => [
    offer.recommendation && sentence(offer.recommendation),
    sentence(offer.whyNow),
    sentence(`I can ${offer.deliverable}`),
  ].filter(Boolean).join(" "));
  return offers.length > 1
    ? lead.map((line, index) => `${index + 1}. ${line}`).join("\n\n") + '\n\nReply “Start 1” or “Start 2”. To dismiss one, reply “Hide” with its number.'
    : offers[0].recommendation ? lead[0] : lead[0] + '\n\nReply “Start” or “Hide”.';
}

export async function readOfferSources(mcp, offer, signal) {
  if (!mcp?.has || !offer.sources.every(source => mcp.has(source.name))) return;
  const results = [];
  for (const source of offer.sources) {
    try {
      signal.throwIfAborted();
      const result = await mcp.call(source.name, source.args, 12_000, signal);
      signal.throwIfAborted();
      if (offerSource(source.name, source.args, result)?.fingerprint !== source.fingerprint) return;
      results.push(result);
    } catch {
      return;
    }
  }
  return results;
}
