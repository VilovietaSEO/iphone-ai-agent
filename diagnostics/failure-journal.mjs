import { mkdir, open, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { wallTime } from "../autonomy/schedules.mjs";
import { failureCodes } from "./failure-codes.mjs";

export const diagnosticsDay = 86_400_000;
export const diagnosticsRetentionDays = 30;
export const diagnosticDate = (at, zone) => new Date(wallTime(at, zone)).toISOString().slice(0, 10);
export const diagnosticDatePattern = /^\d{4}-\d{2}-\d{2}$/;
const maxFileBytes = 512 * 1024;
const maxWaiting = 256;
const validInstant = at => Number.isSafeInteger(at) && at >= 0 && at <= Date.UTC(9999, 11, 31);
const statusOf = status => Number.isInteger(status) && status >= 400 && status <= 599 ? status : undefined;

export function createFailureJournal({ dir, zone, now = Date.now, log = () => {} }) {
  const events = join(dir, "events");
  const startedAt = now();
  let writing = Promise.resolve();
  let ready;
  let waiting = 0;
  let failed = false;
  let lost;

  function initialize() {
    return ready ??= (async () => {
      await mkdir(events, { recursive: true, mode: 0o700 });
      await writeFile(join(dir, "started-at"), String(startedAt), { mode: 0o600, flag: "wx" })
        .catch(error => { if (error.code !== "EEXIST") throw error; });
    })().catch(error => { ready = undefined; throw error; });
  }

  async function append(row) {
    await initialize();
    const file = await open(join(events, diagnosticDate(row.at, zone) + ".jsonl"), "a", 0o600);
    try {
      if ((await file.stat()).size < maxFileBytes) await file.appendFile(JSON.stringify(row) + "\n");
    } finally {
      await file.close();
    }
  }

  function record(code, status) {
    if (typeof code !== "string" || !Object.hasOwn(failureCodes, code) || code === "journal_overflow") return;
    const at = now();
    if (!validInstant(at)) return;
    if (waiting >= maxWaiting) {
      lost ??= { at, code: "journal_overflow" };
      return;
    }
    waiting++;
    const row = { at, code, ...(code === "reply_provider" && { status: statusOf(status) }) };
    writing = writing.then(async () => {
      try {
        await append(row);
        if (lost) {
          const overflow = lost;
          lost = undefined;
          await append(overflow);
        }
        failed = false;
      } catch {
        if (!failed) {
          try { log("The failure journal could not record an event. Its coverage may be incomplete."); } catch { /* Keep the journal usable. */ }
        }
        failed = true;
        lost ??= { at, code: "journal_overflow" };
      } finally {
        waiting--;
      }
    });
  }

  return { record, initialize, drain: () => writing };
}

export async function readFailureDay(events, date, zone) {
  if (!diagnosticDatePattern.test(date)) throw new RangeError("Expected a diagnostics date.");
  const file = await open(join(events, date + ".jsonl"), "r").catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (!file) return { groups: [], partial: false };
  let source;
  let partial;
  try {
    const { size } = await file.stat();
    partial = size >= maxFileBytes;
    const buffer = Buffer.alloc(Math.min(size, maxFileBytes + 256));
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    if (bytesRead !== buffer.length) partial = true;
    source = buffer.toString("utf8", 0, bytesRead);
  } finally {
    await file.close();
  }
  const groups = new Map();
  for (const line of source.split("\n").filter(Boolean)) {
    let row;
    try { row = JSON.parse(line); } catch { partial = true; continue; }
    if (!validInstant(row?.at) || typeof row.code !== "string" ||
        !Object.hasOwn(failureCodes, row.code) || diagnosticDate(row.at, zone) !== date) {
      partial = true;
      continue;
    }
    const status = row.code === "reply_provider" ? statusOf(row.status) : undefined;
    const id = status ? `${row.code}_${status}` : row.code;
    const group = groups.get(id) ?? { id, code: row.code, status, count: 0, first: row.at, last: row.at };
    group.count++;
    group.first = Math.min(group.first, row.at);
    group.last = Math.max(group.last, row.at);
    groups.set(id, group);
    if (row.code === "journal_overflow") partial = true;
  }
  return { groups: [...groups.values()].sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)), partial };
}
