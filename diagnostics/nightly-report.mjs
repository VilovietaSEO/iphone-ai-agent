import { mkdir, readFile, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { aborted } from "node:util";
import { z } from "zod";
import { firstInstantAtWallTime, wallTime } from "../autonomy/schedules.mjs";
import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";
import { writeFileAtomically } from "../memory/write-file-atomically.mjs";
import { failureCodes } from "./failure-codes.mjs";
import { diagnosticDate, diagnosticDatePattern, diagnosticsDay, diagnosticsRetentionDays, readFailureDay } from "./failure-journal.mjs";

const hour = 3_600_000;
const reportHour = 3;
const retryDelay = 15 * 60_000;
const maxAnalyzedGroups = 12;
const analysisToolName = "report_failure_analysis";
const finding = z.string().trim().min(1).max(450);
const analysisSchema = z.strictObject({ groups: z.array(z.strictObject({
  id: z.string().max(80), cause: finding, evidence: finding, solution: finding, rationale: finding,
  confidence: z.enum(["low", "medium", "high"]),
})).max(maxAnalyzedGroups) });
const reportTool = { type: "function", function: {
  name: analysisToolName,
  description: "Return an evidence-based failure analysis and a proposed next step for each supplied group.",
  parameters: z.toJSONSchema(analysisSchema, { io: "input" }),
} };
const dateAtWallTime = at => new Date(at).toISOString().slice(0, 10);
const safeMarkdown = text => text.replace(/\s+/g, " ").replace(/[\\`*_{}\[\]<>]/g, "\\$&");

async function analyze(groups, { complete, signal, scrub }) {
  const batch = groups.slice(0, maxAnalyzedGroups);
  if (!complete || !batch.length || signal?.aborted) return new Map();
  const limit = AbortSignal.timeout(25_000);
  const deadline = signal ? AbortSignal.any([signal, limit]) : limit;
  try {
    const input = batch.map(group => ({ id: group.id, count: group.count, status: group.status, evidence: failureCodes[group.code] }));
    const request = complete([
      { role: "system", content: "Analyze the supplied runtime failure evidence. Call report_failure_analysis once. Use only the input. Give a likely cause, why the evidence suggests it, a proposed solution or diagnostic check, and why it would help. Mark uncertainty. A missing receipt cannot tell you whether an operation happened. Never claim an unseen cause, fabricate tests, or recommend automatic retries when an effect may already have happened." },
      { role: "user", content: JSON.stringify(input) },
    ], [reportTool], { signal: deadline, maxTokens: 5000, toolChoice: { type: "function", function: { name: analysisToolName } } });
    const answer = await Promise.race([request, aborted(deadline, input)]);
    const calls = answer?.tool_calls;
    const args = calls?.length === 1 && calls[0].function?.name === analysisToolName ? calls[0].function.arguments : null;
    const parsed = analysisSchema.safeParse(typeof args === "string" && args.length <= 32_000 ? JSON.parse(args) : null);
    if (!parsed.success) return new Map();
    const accepted = new Map();
    const allowed = new Set(batch.map(group => group.id));
    for (const item of parsed.data.groups) {
      if (allowed.has(item.id) && !accepted.has(item.id) && [item.cause, item.evidence, item.solution, item.rationale]
        .every(value => durableTextIsSafe(value) && scrub(value) === value && !/https?:\/\//i.test(value))) accepted.set(item.id, item);
    }
    return accepted;
  } catch {
    return new Map();
  }
}

function markdown(date, zone, { groups, partial }, analysis, started) {
  const rendered = [
    `# Nightly failure report for ${date}`, "", `Reporting day in ${zone}. Times below are UTC.`, "",
    "Coverage includes only the worker's instrumented failures while it was running.",
  ];
  if (started) rendered.push("Recording began during this reporting day.");
  if (partial) rendered.push("The journal is incomplete. Counts are lower bounds.");
  if (!groups.length) rendered.push("", "No failures were recorded for this day.");
  else rendered.push("", `${groups.length} failure groups from ${groups.reduce((count, group) => count + group.count, 0)} journal entries.`,
    "", `${analysis.size} groups have model analysis. The other groups use established diagnostic guidance.`);
  for (const group of groups) {
    const [observed, possible, next] = failureCodes[group.code];
    const item = analysis.get(group.id);
    rendered.push("", `## ${group.id}`, "",
      `- **Observed.** ${observed}${group.status ? ` HTTP ${group.status}.` : ""} ${group.count} recorded. First ${new Date(group.first).toISOString()}, last ${new Date(group.last).toISOString()}.`,
      `- **Likely cause.** ${safeMarkdown(item?.cause ?? possible)}${item ? ` Confidence is ${item.confidence}.` : " This is a hypothesis."}`,
      `- **Why.** ${safeMarkdown(item?.evidence ?? `The recorded signal establishes the failure, and the underlying cause still needs a check.`)}`,
      `- **Proposed solution.** ${safeMarkdown(item?.solution ?? next)}`,
      `- **Why it may help.** ${safeMarkdown(item?.rationale ?? "This check targets the component implicated by the recorded failure and can gather evidence before changing the system.")}`);
  }
  return rendered.join("\n") + "\n";
}

async function filesIn(dir) {
  return readdir(dir, { withFileTypes: true }).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return [];
  });
}

export function createNightlyDiagnostics({ dir, journal, zone, complete, signal, scrub = value => value, now = Date.now }) {
  const events = join(dir, "events");
  const reports = join(dir, "reports");
  let nextCheck = 0;

  return async function check() {
    const at = now();
    if (at < nextCheck) return nextCheck;
    if (signal?.aborted) return null;
    nextCheck = at + retryDelay;
    const local = wallTime(at, zone);
    const midnight = Math.floor(local / diagnosticsDay) * diagnosticsDay;
    const afterReport = local >= midnight + reportHour * hour;
    const latestDue = dateAtWallTime(midnight - diagnosticsDay * (afterReport ? 1 : 2));
    const oldest = dateAtWallTime(midnight - (diagnosticsRetentionDays - 1) * diagnosticsDay);
    const nextDay = firstInstantAtWallTime(midnight + (afterReport ? diagnosticsDay : 0) + reportHour * hour, zone);

    await journal.initialize();
    await journal.drain();
    const startedAt = Number(await readFile(join(dir, "started-at"), "utf8"));
    if (!Number.isSafeInteger(startedAt) || startedAt <= 0) throw new Error("Invalid diagnostics start receipt.");
    const firstDate = diagnosticDate(startedAt, zone);
    const current = new Map();
    for (const [folder, extension] of [[events, ".jsonl"], [reports, ".md"]]) {
      const dates = new Set();
      for (const entry of await filesIn(folder)) {
        if (!entry.isFile() || !entry.name.endsWith(extension)) continue;
        const date = entry.name.slice(0, -extension.length);
        if (!diagnosticDatePattern.test(date)) continue;
        if (date < oldest) await unlink(join(folder, entry.name)).catch(error => { if (error.code !== "ENOENT") throw error; });
        else dates.add(date);
      }
      current.set(folder, dates);
    }

    const candidates = [...new Set([latestDue, ...current.get(events)])].filter(date =>
      date >= firstDate && date <= latestDue && !current.get(reports).has(date)).sort().reverse();
    if (candidates.length) {
      const date = candidates[0];
      const snapshot = await readFailureDay(events, date, zone);
      const analysis = await analyze(snapshot.groups, { complete, signal, scrub });
      if (signal?.aborted) return null;
      await mkdir(reports, { recursive: true, mode: 0o700 });
      await writeFileAtomically(join(reports, date + ".md"), markdown(date, zone, snapshot, analysis, date === firstDate));
    }
    nextCheck = candidates.length > 1 ? at + retryDelay : Number.isFinite(nextDay) ? nextDay : at + retryDelay;
    return nextCheck;
  };
}
