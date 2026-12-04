import { autonomyOf } from "../autonomy/autonomy-state.mjs";
import { budgetEnd, stepLimits } from "../autonomy/goals/goal-pace.mjs";
import { goalKind, goalStatus } from "../autonomy/goals/goal.mjs";
import { describeFailure } from "../autonomy/goals/step-failure.mjs";
import { openReplies } from "../autonomy/on-time.mjs";
import { openTodos } from "../autonomy/todos.mjs";
import { ongoingWorkSchema, workKind, workStatus } from "./ongoing-work.mjs";

const goalStatusOf = (goal, now) => {
  if (goal.status === goalStatus.blocked) return workStatus.waitingOnOwner;
  if (goal.status === goalStatus.ready) return workStatus.finishing;
  if (goal.waitFor) return workStatus.checking;
  return (goal.resumeAt ?? 0) > now ? workStatus.resting : workStatus.running;
};

const lastOf = goal => {
  if (goal.trail?.length) return `failed: ${describeFailure(goal.trail.at(-1))}`;
  return goal.toldAtStep ? `told him at step ${goal.toldAtStep}` : undefined;
};

export function ongoingWork(state, now) {
  const a = autonomyOf(state);
  const records = [
    ...(a.goals ?? []).filter(goal => [goalStatus.active, goalStatus.blocked, goalStatus.ready].includes(goal.status)).map(goal => ({
      kind: goal.kind === goalKind.loop ? workKind.loop : workKind.goal, id: goal.id, title: goal.title, status: goalStatusOf(goal, now),
      startedAt: goal.createdAt, step: { n: goal.steps, of: Math.max(1, budgetEnd(goal, stepLimits)) },
      ...(lastOf(goal) ? { last: lastOf(goal) } : {}), ...((goal.resumeAt ?? 0) > now ? { nextAt: goal.resumeAt } : {}),
    })),
    ...(state.tasks ?? []).filter(task => task.enabled).map(task => ({
      kind: workKind.schedule, id: task.id, title: `${task.title} (${task.category})`, status: workStatus.scheduled, nextAt: task.nextAt,
    })),
    ...openReplies(a.replies).map(item => ({
      kind: item.kind ? workKind.promise : workKind.reply, id: item.id, status: workStatus.open, startedAt: item.since,
      title: item.kind === "promise" ? `Alex told ${item.who} he would ${item.about}` : item.kind ? `${item.who} told Alex they would ${item.about}` : `${item.who} is waiting on Alex: ${item.about}`,
      ...(item.nextAt ? { nextAt: item.nextAt } : {}),
    })),
    ...openTodos(state).map(item => ({ kind: workKind.todo, id: item.id, title: item.title, status: workStatus.open })),
  ];
  return records.map(record => ongoingWorkSchema.parse({ ...record, title: String(record.title).replace(/\s+/g, " ").slice(0, 160) }));
}

export function renderOngoingWork(records, { zone, format }) {
  return records.map(record => [
    record.title, `${record.kind}, ${record.status.replace(/_/g, " ")}`,
    record.startedAt ? `started ${format(record.startedAt, zone)}` : null,
    record.step ? `step ${record.step.n} of ${record.step.of}` : null,
    record.last ?? null,
    record.nextAt ? `next ${format(record.nextAt, zone)}` : null,
    `id ${record.id}`,
  ].filter(Boolean).join(" · "));
}

const whenIs = (at, zone) => new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(at));

export const ongoingForSummary = (state, now, zone) => renderOngoingWork(ongoingWork(state, now), { zone, format: whenIs }).join("\n");
