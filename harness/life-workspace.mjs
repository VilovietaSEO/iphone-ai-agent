import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync, lstatSync, opendirSync, realpathSync, renameSync, unlinkSync, watch, writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { z } from "zod";
import { openTodos } from "../autonomy/todos.mjs";
import { credentialFree } from "../packets/check-packet-usable.mjs";
import { createLifeQueue, formatLifeQueue, privateLifeDirectory, readLifeFile } from "./life-queue.mjs";

const hour = 3_600_000;
const maximumProjectionBytes = 256_000;
const auditRef = "refs/heads/life-audit";
const selectedPath = /^(?![.-])[\p{L}\p{N}\p{M} _().-]{1,100}\.md$/iu;
const timestamp = z.int().nonnegative();
const eventResultSchema = z.looseObject({
  events: z.array(z.unknown()).max(120),
  partial: z.boolean().optional(),
  calendarsNotReached: z.int().nonnegative().optional(),
  calendarsOmitted: z.int().nonnegative().optional(),
});
const field = (size = 200) => z.string().max(size);
const when = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);
const eventSchema = z.object({
  title: field(), start: when, end: when.optional(), allDay: z.boolean().optional(),
  eventId: field().optional(), connectionId: field().optional(), where: field(300).optional(),
  with: z.array(field(200)).max(12).optional(), calendar: field().optional(),
});
const taskSchema = z.object({
  id: z.uuid(), title: field(150), due: z.iso.date().optional(), note: field(220).optional(),
});
const scheduleSchema = z.object({
  id: z.uuid(), title: field(90), nextAt: timestamp.nullable(), enabled: z.boolean(),
});
const agendaSchema = z.strictObject({
  version: z.literal(1), fetchedAt: timestamp, from: z.iso.datetime(), to: z.iso.datetime(),
  events: z.array(eventSchema).max(120),
});
const taskProjectionSchema = z.strictObject({
  version: z.literal(1), fetchedAt: timestamp, revision: z.int().positive(),
  tasks: z.array(taskSchema).max(60), schedules: z.array(scheduleSchema).max(24),
});
const taskSourceSchema = z.object({
  revision: z.int().positive(),
  state: z.object({
    tasks: z.array(scheduleSchema).max(24),
    todos: z.array(taskSchema.extend({
      updatedAt: timestamp, doneAt: timestamp.optional(),
    })).max(60).optional(),
  }),
});
const hash = value => createHash("sha256").update(value).digest("hex");
const defaultGit = "/usr/bin/git";

function atomicText(file, text) {
  if (Buffer.byteLength(text) > maximumProjectionBytes) throw new Error("Life projection exceeds its size limit.");
  if (readLifeFile(file, maximumProjectionBytes) === text) return;
  const temp = join(dirname(file), `.life-write-${randomUUID()}`);
  writeFileSync(temp, text, { flag: "wx", mode: 0o600 });
  try { renameSync(temp, file); } finally {
    try { unlinkSync(temp); } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
}

function trimCredentials(value, scrub) {
  if (typeof value === "string") return credentialFree(value) && scrub(value) === value ? value : "[private]";
  if (Array.isArray(value)) return value.map(item => trimCredentials(item, scrub));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, trimCredentials(child, scrub)]));
  }
  return value;
}

function boundedCall(fn, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  let abort;
  const stopped = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  return Promise.race([Promise.resolve().then(fn), stopped])
    .finally(() => signal.removeEventListener("abort", abort));
}

function gitCommand(git, repo, args, input, signal) {
  return new Promise((resolve, reject) => {
    const env = {
      PATH: "/usr/bin:/bin", LC_ALL: "C", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "Life workspace", GIT_AUTHOR_EMAIL: "life-audit@localhost",
      GIT_COMMITTER_NAME: "Life workspace", GIT_COMMITTER_EMAIL: "life-audit@localhost",
    };
    const child = spawn(git, [
      "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgSign=false", "-c", "core.fsmonitor=false", "--git-dir", repo, ...args,
    ], { cwd: dirname(repo), env, stdio: ["pipe", "pipe", "ignore"], signal, timeout: 5000 });
    let output = "";
    child.stdin.on("error", () => {});
    child.on("error", reject);
    child.stdout.setEncoding("utf8").on("data", chunk => {
      output += chunk;
      if (output.length > 1024) child.kill();
    });
    child.on("close", code => {
      if (output.length > 1024) reject(new Error("Life audit response exceeded its limit."));
      else resolve({ code, output: output.trim() });
    });
    child.stdin.end(input);
  });
}

async function writeAudit(git, repo, entries, signal) {
  if (!git || signal.aborted) return "unavailable";
  const call = (args, input) => gitCommand(git, repo, args, input, signal);
  const checked = async (args, input) => {
    const result = await call(args, input);
    if (result.code !== 0) throw new Error("Local Life Git audit was unavailable.");
    return result.output;
  };
  if (!lstatSync(join(repo, "HEAD"), { throwIfNoEntry: false })) {
    await checked(["init", "--bare", "--initial-branch=life-audit", "--template="]);
  }
  const config = lstatSync(join(repo, "config"), { throwIfNoEntry: false });
  if (!config?.isFile() || config.nlink !== 1) throw new Error("Invalid local Life Git repository.");
  if (config.mode & 0o077) chmodSync(join(repo, "config"), 0o600);
  const blob = await checked(["hash-object", "-w", "--stdin"], JSON.stringify({ version: 1, files: entries }, null, 2) + "\n");
  const tree = await checked(["mktree"], `100644 blob ${blob}\tworkspace.json\n`);
  const previous = await call(["rev-parse", "--verify", "--quiet", auditRef]);
  if (![0, 1].includes(previous.code)) throw new Error("Local Life Git audit was unavailable.");
  const old = previous.code === 0 ? previous.output : null;
  if (old && await checked(["show", "-s", "--format=%T", old]) === tree) return "unchanged";
  const commit = await checked(["commit-tree", tree, ...(old ? ["-p", old] : []), "-m", "Record life workspace file changes"]);
  await checked(["update-ref", auditRef, commit, old ?? ""]);
  return "recorded";
}

export function createLifeWorkspace({
  root, dataDir, readOwnerState, readCalendar, serializeOwnerState, verifyQueueAdmission, dispatchCalendar,
  now = Date.now, scrub = value => value, git = defaultGit, debounceMs = 150, refreshMs = 60_000,
  sourceTimeoutMs = 10_000, calendarTimeoutMs = sourceTimeoutMs, log = () => {},
}) {
  if (typeof readOwnerState !== "function") throw new TypeError("Life tasks need the current owner state.");
  if (typeof root !== "string" || typeof dataDir !== "string" || !root || !dataDir ||
      ![debounceMs, refreshMs, sourceTimeoutMs, calendarTimeoutMs].every(n => Number.isSafeInteger(n) && n >= 1) ||
      (git !== null && git !== defaultGit)) throw new TypeError("Invalid life workspace options.");
  const canonicalRoot = privateLifeDirectory(join(realpathSync(dirname(resolve(root))), basename(resolve(root))));
  const inbox = privateLifeDirectory(join(canonicalRoot, "inbox"));
  const calendar = privateLifeDirectory(join(canonicalRoot, "calendar"));
  const tasks = privateLifeDirectory(join(canonicalRoot, "tasks"));
  const notes = privateLifeDirectory(join(canonicalRoot, "notes"));
  const repo = git ? privateLifeDirectory(join(canonicalRoot, ".life-audit")) : null;
  const file = join(inbox, "queue.md");
  const agendaFile = join(calendar, "agenda.json");
  const taskFile = join(tasks, "current.json");
  try { writeFileSync(file, formatLifeQueue([]), { flag: "wx", mode: 0o600 }); } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const queue = createLifeQueue({
    file, dataDir, serializeOwnerState, verifyAdmission: verifyQueueAdmission, dispatchCalendar, now, scrub,
    readOwnerRevision: async signal => (await readOwnerState({ signal })).revision,
  });
  let running;
  let watcher;
  let debounce;
  let interval;
  let reading;
  let draining;
  let drainController;
  let rescan = false;
  let closed = false;
  let stopping;

  async function projectCalendar(signal) {
    if (typeof readCalendar !== "function") return "unavailable";
    const at = now();
    const from = new Date(at - 24 * hour).toISOString();
    const to = new Date(at + 7 * 24 * hour).toISOString();
    const source = eventResultSchema.safeParse(await boundedCall(() => readCalendar({ from, to, signal }), signal));
    if (!source.success || source.data.error || source.data.partial || source.data.calendarsOmitted ||
        source.data.calendarsNotReached || signal.aborted) return "unavailable";
    const rows = z.array(eventSchema).safeParse(source.data.events);
    if (!rows.success) return "unavailable";
    const events = rows.data.map(row => {
      const { start, end, eventId, connectionId, ...text } = row;
      return { ...trimCredentials(text, scrub), start, end,
        ...(eventId && trimCredentials(eventId, scrub) === eventId ? { eventId } : {}),
        ...(connectionId && trimCredentials(connectionId, scrub) === connectionId ? { connectionId } : {}) };
    }).sort((a, b) => a.start.localeCompare(b.start));
    const projection = agendaSchema.parse({ version: 1, fetchedAt: at, from, to, events });
    const body = JSON.stringify(projection, null, 2) + "\n";
    return queue.publishProjection("agenda", at, body, () => atomicText(agendaFile, body)) ? "current" : "superseded";
  }

  async function projectTasks(signal) {
    const source = taskSourceSchema.safeParse(await boundedCall(() => readOwnerState({ signal }), signal));
    if (!source.success || signal.aborted) return "unavailable";
    const { state, revision } = source.data;
    const tasks = openTodos(state).map(row => taskSchema.parse(trimCredentials(row, scrub)));
    const schedules = state.tasks.map(row => scheduleSchema.parse(trimCredentials(row, scrub)));
    const projection = taskProjectionSchema.parse({ version: 1, fetchedAt: now(), revision, tasks, schedules });
    const body = JSON.stringify(projection, null, 2) + "\n";
    return queue.publishProjection("tasks", revision, body, () => atomicText(taskFile, body)) ? "current" : "superseded";
  }

  function readProjection(name, file, schema, maximumAgeMs) {
    try {
      const raw = readLifeFile(file, maximumProjectionBytes);
      if (raw === null || !queue.projectionMatches(name, raw)) return null;
      const value = schema.parse(JSON.parse(raw));
      return value.fetchedAt <= now() && now() - value.fetchedAt <= maximumAgeMs ? value : null;
    } catch { return null; }
  }

  function localAuditEntries() {
    const entries = [];
    const add = (path, kind, bytes) => {
      if (bytes !== null) entries.push({ path, kind, sha256: hash(bytes) });
    };
    const current = readProjection("agenda", agendaFile, agendaSchema, Infinity);
    if (current) add("calendar/agenda.json", "Calendar projection", JSON.stringify(current.events));
    const state = readProjection("tasks", taskFile, taskProjectionSchema, Infinity);
    if (state) add("tasks/current.json", "Task projection", JSON.stringify([state.tasks, state.schedules]));
    add("inbox/queue.md", "Editable inbox", readLifeFile(file, 65_536));
    const dir = opendirSync(notes);
    try {
      for (let count = 0; count < 128; count++) {
        const entry = dir.readSync();
        if (!entry) break;
        if (!entry.isFile() || !selectedPath.test(entry.name) || trimCredentials(entry.name, scrub) !== entry.name) continue;
        try { add(`notes/${entry.name}`, "Owner note", readLifeFile(join(notes, entry.name), 65_536)); } catch {}
      }
    } finally { dir.closeSync(); }
    return entries.sort((a, b) => a.path.localeCompare(b.path));
  }

  function refresh({ signal } = {}) {
    if (closed || stopping) return Promise.resolve({ calendar: "paused", tasks: "paused", audit: "paused" });
    if (reading) return reading;
    const parentSignals = [...(running ? [running.signal] : []), ...(signal ? [signal] : [])];
    const sources = AbortSignal.any([AbortSignal.timeout(sourceTimeoutMs), ...parentSignals]);
    const calendarSignal = AbortSignal.any([AbortSignal.timeout(calendarTimeoutMs), ...parentSignals]);
    reading = Promise.allSettled([projectCalendar(calendarSignal), projectTasks(sources)]).then(async ([cal, tasks]) => {
      const auditSignal = AbortSignal.any([AbortSignal.timeout(sourceTimeoutMs), ...parentSignals]);
      let audit = "unavailable";
      if (repo && !auditSignal.aborted) {
        try { audit = await writeAudit(git, repo, localAuditEntries(), auditSignal); } catch {}
      }
      return { calendar: cal.value ?? "unavailable", tasks: tasks.value ?? "unavailable", audit };
    }).finally(() => { reading = undefined; });
    return reading;
  }

  function drainQueue({ signal } = {}) {
    if (closed || stopping) return Promise.resolve([]);
    if (draining) return draining;
    const controller = new AbortController();
    drainController = controller;
    const current = AbortSignal.any([controller.signal, ...(signal ? [signal] : [])]);
    draining = queue.drain({ signal: current }).then(async receipts => {
      if (receipts.length) {
        await reading;
        if (!current.aborted) await refresh({ signal: current });
      }
      return receipts;
    }).finally(() => {
      drainController = undefined;
      draining = undefined;
      if (rescan) { rescan = false; scheduleQueue(); }
    });
    return draining;
  }

  function scheduleQueue(delay = debounceMs) {
    if (!running || running.signal.aborted) return;
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      if (draining) { rescan = true; return; }
      if (!running || running.signal.aborted) return;
      void drainQueue({ signal: running.signal }).catch(() => log("Life inbox was unavailable. No proposal was replayed."));
    }, delay);
    debounce.unref();
  }

  function start() {
    if (closed || running || stopping) return false;
    running = new AbortController();
    try {
      watcher = watch(inbox, { persistent: false }, (_, name) => {
        // Observe atomic replacements too. No generated file is written in the inbox.
        if (name === null || name === basename(file)) scheduleQueue();
      });
      watcher.on("error", () => log("Life inbox file watching was unavailable. The periodic scan will retry."));
    } catch {
      log("Life inbox file watching was unavailable. The periodic scan will retry.");
    }
    interval = setInterval(() => {
      scheduleQueue();
      void refresh().catch(() => log("Life workspace refresh was unavailable."));
    }, refreshMs);
    interval.unref();
    scheduleQueue(0);
    void refresh().catch(() => log("Life workspace refresh was unavailable."));
    return true;
  }

  function stop() {
    if (stopping) return stopping;
    running?.abort();
    drainController?.abort();
    running = undefined;
    watcher?.close();
    watcher = undefined;
    clearTimeout(debounce);
    clearInterval(interval);
    rescan = false;
    stopping = Promise.allSettled([reading, draining]).then(() => {}).finally(() => { stopping = undefined; });
    return stopping;
  }

  return {
    root: canonicalRoot, start, stop, refresh,
    queue: {
      inspect: queue.inspect, receipt: queue.receipt, revoke: queue.revoke, drain: drainQueue,
      async admit(approval) {
        const result = await queue.admit(approval);
        if (result.status === "admitted") scheduleQueue();
        return result;
      },
    },
    readAgenda: (maximumAgeMs = 5 * 60_000) => readProjection("agenda", agendaFile, agendaSchema, maximumAgeMs),
    readTasks: (maximumAgeMs = 5 * 60_000) => readProjection("tasks", taskFile, taskProjectionSchema, maximumAgeMs),
    async close() {
      closed = true;
      await stop();
      queue.close();
    },
  };
}
