import { AsyncLocalStorage } from "node:async_hooks";
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { wallTime } from "../autonomy/schedules.mjs";

const day = 86_400_000;
const scope = new AsyncLocalStorage();
export const during = (kind, work) => (scope.getStore() ? work() : scope.run({ kind }, work));
const month = at => new Date(at).toISOString().split("T")[0].slice(0, -3);
const monthIndex = at => {
  const date = new Date(at);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
};
const monthFile = /^([+-]\d{6}|\d{4})-(0[1-9]|1[0-2])\.jsonl$/;
const validTimestamp = value => Number.isFinite(value) && Math.abs(value) <= 8.64e15;
const measured = value => Number.isFinite(value) && value >= 0;
const metricFields = ["in", "cached", "out", "reasoning", "cost"];
const imagesIn = row => (Number.isSafeInteger(row?.images) && row.images > 0 ? row.images : 0);
const maxExactWriteFailures = 1024;

function decodeRow(line) {
  try { return JSON.parse(line); } catch { return null; }
}

export function localDayStart(at, zone) {
  const wall = wallTime(at, zone);
  return at - (wall % day);
}

export const periods = ["today", "yesterday", "this_week", "last_7_days", "this_month", "last_30_days", "all"];
export function periodRange(period, at, zone) {
  const today = localDayStart(at, zone);
  const wall = new Date(wallTime(at, zone));
  if (period === "today") return { from: today, to: at };
  if (period === "yesterday") return { from: today - day, to: today };
  if (period === "this_week") return { from: today - ((wall.getUTCDay() + 6) % 7) * day, to: at };
  if (period === "last_7_days") return { from: at - 7 * day, to: at };
  if (period === "this_month") return { from: today - (wall.getUTCDate() - 1) * day, to: at };
  if (period === "last_30_days") return { from: at - 30 * day, to: at };
  return { from: 0, to: at };
}

export function createLedger({ dir, now = Date.now, log = () => {} }) {
  let writing = Promise.resolve();
  let failed = false;
  let directorySeen = false;
  let knownRecordingSince = null;
  const writeFailures = [];
  let olderWriteFailures;

  function record({ kind, model, usage, ms }) {
    const image = !usage && kind === "images";
    if (!dir || (!usage && !image)) return;
    const observations = image ? [] : [
      [usage.prompt_tokens, usage.input_tokens],
      [usage.prompt_tokens_details?.cached_tokens, usage.input_tokens_details?.cached_tokens],
      [usage.completion_tokens, usage.output_tokens],
      [usage.completion_tokens_details?.reasoning_tokens, usage.output_tokens_details?.reasoning_tokens],
      [usage.cost],
    ].map(values => values.find(measured));
    if (!image && observations.every(value => value === undefined)) return;
    const at = now();
    if (!validTimestamp(at)) return;
    const [input, cached, output, reasoning, cost] = observations.map(value => value ?? 0);
    const line = JSON.stringify(image ? { at, kind, model, images: 1 } : { at, kind: kind ?? scope.getStore()?.kind ?? "other", model,
      in: input, cached, out: output, reasoning, cost, ...(measured(ms) ? { ms: Math.round(ms) } : {}) }) + "\n";
    writing = writing.then(async () => {
      try {
        await mkdir(dir, { recursive: true, mode: 0o700 });
        directorySeen = true;
        await appendFile(join(dir, `${month(at)}.jsonl`), line, { mode: 0o600 });
        failed = false;
      } catch {
        writeFailures.push(at);
        if (writeFailures.length > maxExactWriteFailures) {
          const oldest = writeFailures.shift();
          olderWriteFailures ??= { from: oldest, to: oldest, count: 0 };
          olderWriteFailures.from = Math.min(olderWriteFailures.from, oldest);
          olderWriteFailures.to = Math.max(olderWriteFailures.to, oldest);
          olderWriteFailures.count += 1;
        }
        if (!failed) {
          failed = true;
          try { log("Model usage could not be written to the ledger."); } catch { /* Keep writes settling if logging fails. */ }
        }
      }
    });
  }

  async function entries(from, to) {
    await writing;
    const coverage = { complete: true, unreadableFiles: 0, malformedRows: 0, directoryUnavailable: !dir,
      unrecordedWrites: 0, unrecordedWritesUncertain: false };
    const inRange = at => at >= from && at <= to;
    coverage.unrecordedWrites = writeFailures.filter(inRange).length;
    if (olderWriteFailures && olderWriteFailures.from <= to && olderWriteFailures.to >= from) {
      if (inRange(olderWriteFailures.from) && inRange(olderWriteFailures.to)) {
        coverage.unrecordedWrites += olderWriteFailures.count;
      } else {
        coverage.unrecordedWritesUncertain = true;
      }
    }
    let files = [];
    if (dir) {
      try {
        files = (await readdir(dir)).sort();
        directorySeen = true;
      } catch (error) {
        coverage.directoryUnavailable = error?.code !== "ENOENT" || directorySeen;
      }
    }
    const startMonth = monthIndex(from);
    const endMonth = monthIndex(to);
    const currentAt = now();
    const currentMonth = monthIndex(currentAt);
    const rows = [];
    let recordingSince = null;
    let historyIncomplete = coverage.directoryUnavailable;
    for (const name of files) {
      const match = monthFile.exec(name);
      if (!match) continue;
      const fileMonth = Number(match[1]) * 12 + Number(match[2]) - 1;
      const selected = fileMonth >= startMonth && fileMonth <= endMonth;
      const historical = fileMonth <= currentMonth;
      if (!selected && !historical) continue;
      let contents;
      try {
        contents = await readFile(join(dir, name), "utf8");
      } catch {
        if (selected) coverage.unreadableFiles += 1;
        if (historical) historyIncomplete = true;
        continue;
      }
      for (const line of contents.split("\n")) {
        if (!line) continue;
        const row = decodeRow(line);
        const timestampKnown = validTimestamp(row?.at);
        if (!timestampKnown || !(imagesIn(row) || metricFields.every(field => measured(row[field]))) || (row.ms !== undefined && !measured(row.ms))) {
          if (selected && (!timestampKnown || inRange(row.at))) coverage.malformedRows += 1;
          if (historical && (!timestampKnown || row.at <= currentAt)) historyIncomplete = true;
          continue;
        }
        if (selected && inRange(row.at)) rows.push(row);
        if (historical && row.at <= currentAt) recordingSince = Math.min(recordingSince ?? row.at, row.at);
      }
    }
    if (historyIncomplete && knownRecordingSince !== null && knownRecordingSince <= currentAt) {
      recordingSince = Math.min(recordingSince ?? knownRecordingSince, knownRecordingSince);
    }
    knownRecordingSince = recordingSince;
    coverage.complete = !(coverage.directoryUnavailable || coverage.unreadableFiles || coverage.malformedRows
      || coverage.unrecordedWrites || coverage.unrecordedWritesUncertain);
    return { rows, recordingSince, coverage };
  }

  const sum = rows => {
    const total = { calls: rows.length, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0, cost: 0 };
    for (const row of rows) {
      total.inputTokens += row.in;
      total.cachedInputTokens += row.cached;
      total.outputTokens += row.out;
      total.reasoningTokens += row.reasoning;
      total.cost += row.cost;
    }
    return { ...total, totalTokens: total.inputTokens + total.outputTokens, cost: Math.round(total.cost * 1e6) / 1e6 };
  };

  async function report({ from, to, groupBy = "kind", zone = "UTC" }) {
    const { rows: recorded, recordingSince, coverage } = await entries(from, to);
    const rows = recorded.filter(row => !imagesIn(row));
    const images = {};
    for (const row of recorded) if (imagesIn(row)) images[row.model ?? "unknown"] = (images[row.model ?? "unknown"] ?? 0) + row.images;
    const label = row => (groupBy === "day" ? new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date(row.at)) : groupBy === "model" ? row.model ?? "unknown" : row.kind ?? "other");
    const groups = new Map();
    for (const row of rows) groups.set(label(row), [...(groups.get(label(row)) ?? []), row]);
    const breakdown = groupBy === "none" ? [] : [...groups].map(([name, part]) => ({ [groupBy]: name, ...sum(part) }))
      .sort((a, b) => (groupBy === "day" ? String(a.day).localeCompare(String(b.day)) : b.cost - a.cost));
    const total = sum(rows);
    const days = Math.max(1, (to - Math.max(from, recordingSince ?? from)) / day);
    return { from, to, recordedSince: recordingSince, ...total, averageCostPerDay: Math.round(total.cost / days * 1e6) / 1e6, breakdown, images, coverage };
  }

  return { record, report, settled: () => writing };
}
