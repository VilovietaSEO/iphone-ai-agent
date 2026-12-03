import { wallTime } from "../../schedules.mjs";
import { goalDelivery, goalOutcome, goalReady, goalStatus } from "./goal.mjs";

export function createGoalDelivery({ store, serial, work, gate, zone, now, log, limits, saveCached, dispatchText, saveDeliverySettlement }) {
  const attachmentRetryAt = new Map();
  const updateWaiting = goal => goal.status === goalStatus.active && Boolean(goal.update);
  const resultDue = (goal, at) => goalReady(goal) && at >= (attachmentRetryAt.get(goal.id) ?? 0);
  const due = (goal, at) => resultDue(goal, at) || updateWaiting(goal);

  async function deliverUpdates() {
    await serial(async () => {
      const { state, revision } = await store.load();
      if (state.autonomy?.paused) return;
      const waiting = (state.autonomy?.goals ?? []).filter(updateWaiting);
      if (!waiting.length) return;
      const updates = waiting.map(goal => goal.update);
      for (const goal of waiting) delete goal.update;
      await saveCached(state, revision);
      for (const update of updates) await dispatchText("Goal update", update);
    });
  }

async function deliver() {
  const context = gate();
  const local = new Date(wallTime(context.now, zone));
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  const open = context.window.start < context.window.end ? minutes >= context.window.start && minutes < context.window.end
    : minutes >= context.window.start || minutes < context.window.end;
  if (!open) return;
  await deliverUpdates().catch(() => log("A goal update could not be delivered."));
  await serial(async () => {
    const { state, revision } = await store.load();
    if (state.autonomy?.paused) return;
    const ready = (state.autonomy?.goals ?? []).filter(goalReady);
    for (const id of attachmentRetryAt.keys()) {
      if (!ready.some(goal => goal.id === id)) attachmentRetryAt.delete(id);
    }
    const attachments = new Map();
    const at = now();
    for (const goal of ready) {
      if (!resultDue(goal, at)) continue;
      const attachment = goal.attach ? await work.attachment(goal.id, goal.attach) : undefined;
      if (goal.attach && !attachment) {
        attachmentRetryAt.set(goal.id, now() + limits.goalDeliveryRetryMs);
        log("Goal delivery deferred because the requested attachment is unavailable.");
        continue;
      }
      attachmentRetryAt.delete(goal.id);
      attachments.set(goal.id, attachment);
      const waiting = goal.executionOutcome === goalOutcome.needsInput || goal.waiting === true;
      Object.assign(goal, { status: waiting ? goalStatus.blocked : goalStatus.done, deliveryOutcome: goalDelivery.attempted, updatedAt: at });
      delete goal.waiting;
    }
    if (!attachments.size) return;
    const claimed = await saveCached(state, revision);
    const settled = structuredClone(claimed.state);
    const confirmed = (settled.autonomy?.goals ?? []).filter(goal => attachments.has(goal.id) && goal.deliveryOutcome === goalDelivery.attempted);
    if (confirmed.length !== attachments.size) log("Goal delivery claim missing from saved state.");
    if (!confirmed.length) return;
    for (const goal of confirmed) {
      goal.deliveryOutcome = await dispatchText("Goal result", goal.text, attachments.get(goal.id));
      if (goal.deliveryOutcome === goalDelivery.accepted) {
        delete goal.text;
        delete goal.attach;
      }
    }
    await saveDeliverySettlement(settled, claimed.revision, "Goal result");
  });
}

  return { due, deliver, pending: goal => goalReady(goal) || updateWaiting(goal) };
}
