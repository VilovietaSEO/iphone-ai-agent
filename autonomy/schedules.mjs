import { randomUUID } from "node:crypto";
import { z } from "zod";
import { permissionRoutingSchema } from "../permission/permission-router.mjs";
import { checkpointSchema } from "../history/compaction.mjs";
import { activitySchema, todoSchema } from "./todos.mjs";
import { autonomySchema, selfTaskFields } from "./autonomy-state.mjs";
import { approvalModes } from "../permission/owner-approval.mjs";
import { forgetPlanSchema } from "../privacy/forget-plan.mjs";

const epoch = z.number().int().nonnegative();

const onboardingCommitment = z.strictObject({
  title: z.string().min(1).max(90), why: z.string().min(1).max(170),
  deliverable: z.string().min(1).max(170), query: z.string().min(1).max(90),
  todoId: z.uuid().optional(),
});
const savedOnboarding = z.discriminatedUnion("stage", [
  z.strictObject({ stage: z.literal("awaiting_connections"), welcomed: z.boolean() }),
  z.strictObject({ stage: z.literal("reading_recent_work"), ownerRow: z.int().positive(), existingProfile: z.boolean().optional() }),
  z.strictObject({ stage: z.literal("offered"), chatId: z.int().positive(), offeredAt: epoch,
    offers: z.array(onboardingCommitment).min(1).max(2),
    draft: z.strictObject({ ownerRow: z.int().positive(), index: z.int().min(0).max(1) }).optional(),
  }),
  z.strictObject({ stage: z.literal("completed") }),
]);
export const maxSettledOwnerRows = 256;
export const maxScheduledTasks = 24;
export const maxScheduleDefinitionBytes = 44_000;
export const maxAutonomousSchedules = 8;
export const scheduleFields = {
  title: z.string().trim().min(1).max(90),
  firstAt: z.iso.datetime({ offset: true }).describe("First occurrence with its UTC offset, for example 2026-12-01T08:00:00-07:00."),
  frequency: z.enum(["once", "hourly", "daily", "weekly"]),
};
const definition = z.strictObject({
  ...scheduleFields,
  instruction: z.string().trim().min(1).max(1200),
  category: z.enum(["reminder", "briefing", "watch"]),
  enabled: z.boolean().optional().describe("False pauses the task. New tasks default to enabled."),
});
const uuid = z.uuid();
const update = definition.partial().extend({ id: uuid });
export const scheduledTaskSchema = definition.extend({
  id: uuid,
  enabled: z.boolean(),
  nextAt: epoch,
  recentNotices: z.array(z.string().length(64)).max(16).optional(),
  lastRunAt: epoch.optional(),
  lastResult: z.enum(["quiet", "deferred", "unavailable", "attempted", "accepted", "unknown"]).optional(),
  lastCheck: z.strictObject({
    sources: z.array(z.string().max(40)).max(7),
    result: z.string().max(240).optional(),
    notice: z.enum(["quiet", "unavailable", "deferred", "queued", "held", "skipped", "batched", "attempted", "accepted", "unknown"]),
    reason: z.string().max(160).optional(),
  }).optional(),
  ...selfTaskFields,
});

export const stateSchema = z.strictObject({
  version: z.literal(1),
  owner: z.string(),
  zone: z.string(),
  cursor: epoch.nullable(),
  onboarding: savedOnboarding.optional(),
  credentialApprovalChat: z.int().positive().optional(),
  settledOwnerRows: z.array(z.number().int().positive()).max(maxSettledOwnerRows)
    .refine(rows => new Set(rows).size === rows.length, "Owner row IDs must be unique.").optional(),
  tasks: z.array(scheduledTaskSchema).max(maxScheduledTasks),
  todos: z.array(todoSchema).max(60).optional(),
  activity: z.array(activitySchema).max(12).optional(),
  seeded: z.array(z.string().max(40)).max(8).optional(),
  emailHeartbeat: z.strictObject({
    lastSlot: epoch.optional(),
    lastBriefDate: z.iso.date().optional(),
    watermarks: z.record(z.string().max(64), epoch).optional(),
    slack: z.record(z.string().max(64), epoch).optional(),
    seen: z.array(z.strictObject({ key: z.string().length(64), at: epoch })).max(240).optional(),
    alerts: z.array(z.strictObject({ key: z.string().length(64), at: epoch })).max(60).optional(),
    lastStatus: z.enum(["quiet", "partial", "unavailable", "notice"]).optional(),
  }).optional(),
  checkpoint: checkpointSchema.optional(),
  proactivePreference: z.string().max(800).optional(),
  approvalMode: z.enum(approvalModes).optional(),
  permissionRouting: permissionRoutingSchema.optional(),
  forgetPlan: forgetPlanSchema.optional(),
  forgetSourceRevision: z.int().positive().optional(),
  autonomy: autonomySchema.optional(),
  history: z.array(z.strictObject({
    at: epoch.optional(),
    sourceRow: z.int().positive().optional(),
    user: z.string().max(2000),
    assistant: z.string().max(1600),
  })).max(12),
}).refine(({ cursor, settledOwnerRows }) => settledOwnerRows?.every(row => row > (cursor ?? 0)) ?? true, {
  path: ["settledOwnerRows"],
  message: "Settled owner rows must be above the cursor.",
});

const formatters = new Map();
export function wallTime(instant, zone) {
  if (!formatters.has(zone)) formatters.set(zone, new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, calendar: "iso8601", numberingSystem: "latn", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }));
  const parts = Object.fromEntries(formatters.get(zone).formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

const day = 86_400_000;
export function firstInstantAtWallTime(target, zone) {
  const offsets = [-day, 0, day].map(delta => wallTime(target + delta, zone) - (target + delta));
  const matches = offsets.map(offset => target - offset).filter(instant => wallTime(instant, zone) === target);
  return Math.min(...matches);
}

const reviewHours = [9, 11, 13, 15, 17, 19];
const hourMs = 3_600_000;

export function discretionaryReviewSlot(at, zone) {
  const wall = wallTime(at, zone);
  const hour = new Date(wall).getUTCHours();
  return reviewHours.includes(hour) ? at - (wall % hourMs) - (at % 1000) : null;
}

export function nextDiscretionaryReviewSlot(after, zone) {
  const midnight = new Date(wallTime(after, zone)).setUTCHours(0, 0, 0, 0);
  for (const date of [midnight, midnight + day]) {
    for (const hour of reviewHours) {
      const instant = firstInstantAtWallTime(date + hour * hourMs, zone);
      if (Number.isFinite(instant) && instant > after) return instant;
    }
  }
  return null;
}

export function nextOccurrence(task, after, zone) {
  const initial = Date.parse(task.firstAt);
  if (initial > after) return initial;
  if (task.frequency === "once") return null;
  if (task.frequency === "hourly") {
    const hour = 3_600_000;
    return initial + (Math.floor((after - initial) / hour) + 1) * hour;
  }
  const wall = wallTime(initial, zone);
  const step = task.frequency === "daily" ? day : 7 * day;
  const start = Math.max(1, Math.floor((wallTime(after, zone) - wall) / step));
  for (let index = start; index < start + 4; index++) {
    const target = wall + index * step;
    // Choose the first occurrence in a repeated hour. Skip a nonexistent local time.
    const first = firstInstantAtWallTime(target, zone);
    if (Number.isFinite(first) && first > after) return first;
  }
  throw new Error("Could not calculate the next occurrence.");
}

function describe(task) {
  const { nextAt, recentNotices, ...summary } = task;
  return { ...summary, nextAt: nextAt ? new Date(nextAt).toISOString() : null };
}

export function isFutureScheduleStart(firstAt, now) {
  return Number.isFinite(firstAt) && firstAt > now;
}

export function scheduleCapacityError(scheduledTasks) {
  if (scheduledTasks.length > maxScheduledTasks) return "Delete a finished schedule before creating another.";
  const definitions = scheduledTasks.map(({ recentNotices, lastRunAt, lastResult, lastCheck, ...entry }) => entry);
  // Reserve room in the note for alert receipts and conversation history.
  return Buffer.byteLength(JSON.stringify(definitions)) > maxScheduleDefinitionBytes
    ? "Shorten the schedule instructions or delete an old task." : null;
}

export function scheduleTools(state, now) {
  return [
    { name: "scheduled_task_list", schema: z.strictObject({}),
      description: "List this assistant's scheduled tasks, including IDs, next run times, paused tasks, and last run status.",
      run: () => ({ timeZone: state.zone, tasks: state.tasks.map(describe) }) },
    { name: "scheduled_task_create", schema: definition,
      description: "Schedule a requested reminder, periodic briefing, or conditional watch that texts Alex only when useful.",
      run: (args) => {
        const nextAt = Date.parse(args.firstAt);
        if (!isFutureScheduleStart(nextAt, now())) return { error: "Choose a first occurrence in the future." };
        const scheduledTask = { ...args, id: randomUUID(), enabled: args.enabled ?? true, nextAt };
        const error = scheduleCapacityError([...state.tasks, scheduledTask]);
        if (error) return { error };
        state.tasks.push(scheduledTask);
        return describe(scheduledTask);
      } },
    { name: "scheduled_task_update", schema: update,
      description: "Modify or pause an exact scheduled task by its listed ID. Supply only changed fields.",
      run: ({ id, ...changes }) => {
        const index = state.tasks.findIndex(task => task.id === id);
        if (index < 0) return { error: "Task not found. List the schedules to find the ID." };
        if (!Object.keys(changes).length) return { error: "Supply at least one field to change." };
        const current = state.tasks[index];
        const scheduledTask = { ...current, ...changes };
        if (changes.firstAt && !isFutureScheduleStart(Date.parse(scheduledTask.firstAt), now())) return { error: "Choose a start time in the future." };
        if (changes.firstAt || changes.frequency || (scheduledTask.enabled && !current.enabled)) {
          scheduledTask.nextAt = nextOccurrence(scheduledTask, now(), state.zone);
          if (scheduledTask.nextAt === null) return { error: "Choose a new future start time for this one-time task." };
        }
        if (changes.instruction || changes.category || changes.firstAt || changes.frequency) {
          delete scheduledTask.recentNotices;
          delete scheduledTask.lastResult;
          delete scheduledTask.lastCheck;
          delete scheduledTask.lastRunAt;
          delete scheduledTask.attempts;
          delete scheduledTask.retryingSince;
        }
        const tasks = state.tasks.with(index, scheduledTask);
        const error = scheduleCapacityError(tasks);
        if (error) return { error };
        state.tasks = tasks;
        return describe(scheduledTask);
      } },
    { name: "scheduled_task_delete", schema: z.strictObject({ id: uuid }),
      description: "Delete an exact scheduled task by its listed ID when Alex asks to delete it.",
      run: ({ id }) => {
        const index = state.tasks.findIndex(task => task.id === id);
        return index < 0 ? { error: "Task not found." } : { deleted: id, title: state.tasks.splice(index, 1)[0].title };
      } },
  ];
}

const standingSeeds = [
  { key: "morning-rundown", hour: 8, title: "Morning rundown", match: task => /rundown/i.test(task.title),
    instruction: "Alex's morning rundown. Load the executive-assistant skill and follow its Rundown job for the last 24 hours: his mail in every connected mailbox, his Slack in every connected workspace, today's calendar, and what is open on his list. Text him the few things that need him today, the most costly to leave first, one line each, and say plainly anything you could not read." },
  { key: "crm-update", hour: 16, title: "CRM update", match: task => /crm/i.test(task.title),
    instruction: "Bring the CRM up to date for the last 24 hours. Load the executive-assistant skill and follow its CRM update pass over his mail, his Slack and his calendar for that window: add the real people and organizations that are missing, correct what is wrong, log what happened, and add tasks for what was promised. Leave out newsletters, automated senders and cold pitches. Then text Alex one or two lines saying what you added and changed, by name. Stay quiet when nothing changed." },
];

export function seedSchedules(state, now) {
  const seeds = standingSeeds.map(seed => {
    const { key } = seed;
    if (state.seeded?.includes(key)) return { key, status: "already_seeded" };

    let status = "existing";
    if (!state.tasks.some(task => task.category === "briefing" && seed.match(task))) {
      const local = wallTime(now, state.zone);
      let target = Math.floor(local / day) * day + seed.hour * 3_600_000;
      if (target <= local + 5 * 60_000) target += day;
      let firstAt = firstInstantAtWallTime(target, state.zone);
      if (!Number.isFinite(firstAt)) firstAt = firstInstantAtWallTime(target + day, state.zone);
      const create = scheduleTools(state, () => now).find(tool => tool.name === "scheduled_task_create");
      const result = create.run({ title: seed.title, category: "briefing", frequency: "daily",
        firstAt: new Date(firstAt).toISOString(), instruction: seed.instruction });
      if (!result.id) return { key, status: "deferred" };
      status = "created";
    }
    state.seeded = [...(state.seeded ?? []), key];
    return { key, status };
  });
  return { changed: seeds.some(seed => seed.status === "created" || seed.status === "existing"), seeds };
}

// check returns the next finite epoch time in milliseconds, or null for the regular poll interval.
export function startLocalTimer(check, onError, {
  now = Date.now, pollMs = 60_000, timerId = "local", isWorkerStateUnavailable,
} = {}) {
  let timer;
  let checking;
  let restart = false;
  let stopped = false;

  async function nextDelay() {
    let next;
    try {
      next = await Promise.resolve().then(check);
    } catch (error) {
      onError({ timerId, stage: isWorkerStateUnavailable?.(error) ? "state" : "check" });
      return pollMs;
    }
    if (next === null) return pollMs;
    if (!Number.isFinite(next)) {
      onError({ timerId, stage: "contract" });
      return pollMs;
    }
    return Math.max(250, Math.min(pollMs, next - now()));
  }

  function arm(delay) {
    clearTimeout(timer);
    if (stopped) return;
    timer = setTimeout(() => {
      checking = (async () => {
        let delay = pollMs;
        try {
          delay = await nextDelay();
        } finally {
          checking = undefined;
          arm(restart ? 0 : delay);
          restart = false;
        }
      })();
    }, delay);
  }

  arm(0);
  return {
    wake() {
      if (checking) restart = true;
      else arm(0);
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await checking;
    },
  };
}
