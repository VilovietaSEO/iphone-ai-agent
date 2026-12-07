import { autonomyOf } from "../autonomy/autonomy-state.mjs";
import { budgetEnd, stepLimits } from "../autonomy/goals/goal-pace.mjs";
import { goalDelivery, goalKind, goalStatus, openGoals } from "../autonomy/goals/goal.mjs";
import { describeFailure } from "../autonomy/goals/step-failure.mjs";
import { openReplies } from "../autonomy/on-time.mjs";
import { openTodos } from "../autonomy/todos.mjs";
import { ongoingWorkSchema, workKind, workStatus } from "./ongoing-work.mjs";

const goalStatusOf = (goal, now) => {
  if (goal.status === goalStatus.saved) return workStatus.saved;
  if (goal.status === goalStatus.blocked) return workStatus.waitingOnOwner;
  if (goal.status === goalStatus.ready) return workStatus.finishing;
  if (goal.waitFor) return workStatus.checking;
  return (goal.resumeAt ?? 0) > now ? workStatus.resting : workStatus.running;
};

const lastFailure = goal => goal.trail?.length ? `failed: ${describeFailure(goal.trail.at(-1))}`.slice(0, 200) : undefined;

export function goalProgress(goal, now, { paused = false } = {}) {
  const delivery = goal.deliveryOutcome ?? (goal.status === goalStatus.ready ? goalDelivery.pending : undefined);
  const coverage = goal.research ? /^Verified \d+ of \d+ items\./u.exec(goal.notes)?.[0] : undefined;
  let next;
  if (goal.status === goalStatus.saved) next = "Wait for the owner to start it.";
  else if (delivery === goalDelivery.attempted || delivery === goalDelivery.unknown) {
    next = "Messages acceptance is unconfirmed. An uncertain send does not replay automatically.";
  } else if (delivery === goalDelivery.pending) next = paused ? "Delivery is pending while background work is paused." : "Wait for delivery of the saved result.";
  else if (goal.status === goalStatus.blocked) next = "Wait for the owner's answer.";
  else if (goal.status === goalStatus.active) {
    next = paused ? "Wait for background work to resume." : goal.waitFor ? "Recheck the saved waiting condition."
      : goal.failures ? "Retry the interrupted step." : "Continue the current assignment.";
  }
  const last = goal.executionOutcome ? `Recorded outcome: ${goal.executionOutcome.replaceAll("_", " ")}.`
    : lastFailure(goal) ?? coverage ?? (goal.steps > 0 ? `Step ${goal.steps} is recorded.` : undefined);
  return {
    ...(last ? { last } : {}), ...(coverage ? { coverage } : {}), ...(delivery ? { delivery } : {}), ...(next ? { next } : {}),
    ...(!paused && goal.status === goalStatus.active && (goal.resumeAt ?? 0) > now ? { nextAt: goal.resumeAt } : {}),
  };
}

export function ongoingWork(state, now) {
  const a = autonomyOf(state);
  const records = [
    ...openGoals(state).map(goal => {
      const { last, delivery, next, nextAt } = goalProgress(goal, now, { paused: a.paused });
      return {
        kind: goal.kind === goalKind.loop ? workKind.loop : workKind.goal, id: goal.id, title: goal.title, status: goalStatusOf(goal, now),
        ...(goal.status === goalStatus.saved ? {} : { startedAt: goal.startedAt ?? goal.createdAt, step: { n: goal.steps, of: Math.max(1, budgetEnd(goal, stepLimits)) } }),
        ...(last ? { last } : {}), ...(delivery ? { delivery } : {}), ...(next ? { next } : {}), ...(nextAt ? { nextAt } : {}),
      };
    }),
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
    record.next ?? null,
    record.delivery ? `delivery ${record.delivery.replaceAll("_", " ")}` : null,
    record.nextAt ? `next ${format(record.nextAt, zone)}` : null,
    `id ${record.id}`,
  ].filter(Boolean).join(" · "));
}

const whenIs = (at, zone) => new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(at));

export const ongoingForSummary = (state, now, zone) => renderOngoingWork(ongoingWork(state, now), { zone, format: whenIs }).join("\n");
