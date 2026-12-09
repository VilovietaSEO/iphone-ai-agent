import { addAbortListener } from "node:events";
import { z } from "zod";
import { readResearchResult, researchFailure, researchResultSchema } from "./research-plan.mjs";

const prefix = "RESEARCH ";
const attemptsPerItem = 2;
const parallelItems = 3;
const workerTimeoutMs = 75_000;

const eventSchema = z.strictObject({
  item: z.string().regex(/^[a-f0-9]{24}$/u),
  attempt: z.int().min(1).max(attemptsPerItem),
  result: researchResultSchema.optional(),
});

function replay(file, plan) {
  const entries = new Map(plan.items.map(item => [item.id, { attempt: 0 }]));
  for (const line of file.split("\n")) {
    if (!line.startsWith(prefix)) continue;
    const event = eventSchema.parse(JSON.parse(line.slice(prefix.length)));
    const previous = entries.get(event.item);
    if (!previous || (event.result
      ? (previous.attempt !== event.attempt || previous.result)
      : (previous.attempt !== event.attempt - 1 || (previous.result && previous.result.reason !== researchFailure.transient)))) {
      throw new Error("The research checkpoint changed or is unreadable.");
    }
    entries.set(event.item, { attempt: event.attempt, result: event.result && readResearchResult(event.result, plan.fields) });
  }
  return entries;
}

const blocksRemaining = reason => [researchFailure.limited, researchFailure.modelAccess, researchFailure.modelLimited].includes(reason);
const retry = entry => entry.attempt < attemptsPerItem && (!entry.result || entry.result.reason === researchFailure.transient);

const gapLabels = {
  [researchFailure.transient]: "the source did not respond",
  [researchFailure.unverified]: "a required field could not be verified",
  [researchFailure.unavailable]: "the source could not be read",
  [researchFailure.limited]: "the provider paused access",
  [researchFailure.access]: "source access was denied",
  [researchFailure.modelAccess]: "the selected model rejected access",
  [researchFailure.modelLimited]: "the selected model paused access",
};
const line = text => text.replace(/\s+/gu, " ").replace(/[\\`*_{}\[\]<>#]/gu, "\\$&");
export const researchResultHeading = "# Research results";

function summarize(plan, entries) {
  const results = plan.items.map(item => ({ item, result: entries.get(item.id).result }));
  const complete = results.filter(({ result }) => result?.status === "success").length;
  const stoppedBy = results.find(({ result }) => blocksRemaining(result?.reason))?.result.reason;
  const coverage = `Verified ${complete} of ${results.length} items.`;
  const gap = result => gapLabels[result?.reason] ?? (stoppedBy === researchFailure.limited
    ? "the provider paused access before this item could finish" : stoppedBy ? gapLabels[stoppedBy] : "the work was interrupted");
  const blockers = [...new Set(results.filter(({ result }) => result?.status !== "success").map(({ result }) => gap(result)))];
  const markdown = results.flatMap(({ item, result }) => [
    `## ${line(item.label)}`,
    ...(result?.status === "success" ? plan.fields.map(({ key, description }) => {
      const { value, url, excerpt } = result.fields[key];
      return `- **${line(description)}** — ${line(value)}. Evidence: “${line(excerpt)}”. [Source](<${url.replaceAll("<", "%3C").replaceAll(">", "%3E")}>)`;
    }) : [`Could not verify: ${gap(result)}.`]),
  ]).join("\n\n");
  return { coverage, complete, blockers, markdown: `${researchResultHeading}\n\n${coverage}\n\n${markdown}` };
}

async function waitForWorker(runItem, scope) {
  const { signal } = scope;
  signal.throwIfAborted();
  let listener;
  try {
    const stopped = new Promise((_, reject) => {
      listener = addAbortListener(signal, () => reject(signal.reason));
    });
    return await Promise.race([stopped, Promise.resolve().then(() => {
      signal.throwIfAborted();
      return runItem(scope);
    })]);
  } finally {
    listener?.[Symbol.dispose]();
  }
}

export async function runResearchWave({ plan, file, append, runItem, signal }) {
  signal.throwIfAborted();
  const entries = replay(file, plan);
  const limited = () => [...entries.values()].some(({ result }) => blocksRemaining(result?.reason));
  const pending = () => plan.items.filter(item => retry(entries.get(item.id)));
  const save = async event => {
    signal.throwIfAborted();
    const saved = await append(prefix + JSON.stringify(event));
    if (!saved?.saved) throw new Error("The research checkpoint could not be saved.");
    entries.set(event.item, { attempt: event.attempt, result: event.result });
  };

  if (!limited()) {
    const batch = pending().slice(0, parallelItems);
    const active = new AbortController();
    const wave = AbortSignal.any([signal, active.signal]);
    const settled = await Promise.allSettled(batch.map(async item => {
      const attempt = entries.get(item.id).attempt + 1;
      await save({ item: item.id, attempt });
      if (wave.aborted) return;
      let result;
      const timeout = AbortSignal.timeout(workerTimeoutMs);
      try {
        result = readResearchResult(await waitForWorker(runItem, { item, brief: plan.brief, fields: plan.fields, sourceDomains: plan.sourceDomains,
          signal: AbortSignal.any([wave, timeout]) }), plan.fields);
      } catch {
        result = { status: "failure", reason: researchFailure.transient };
      }
      if (signal.aborted) return;
      if (active.signal.aborted && !blocksRemaining(result.reason)) return;
      if (blocksRemaining(result.reason)) active.abort();
      await save({ item: item.id, attempt, result });
    }));
    signal.throwIfAborted();
    const failed = settled.find(result => result.status === "rejected");
    if (failed) throw failed.reason;
  }

  const result = summarize(plan, entries);
  if (!limited() && pending().length) return { done: false, coverage: result.coverage };
  return { done: true, ...result };
}
