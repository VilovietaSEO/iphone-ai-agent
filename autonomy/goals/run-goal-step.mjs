import { goalStatus } from "./goal.mjs";
import { retryDelayMs, stepLimit } from "./goal-pace.mjs";
import { settleGoalStep } from "./settle-goal-step.mjs";

export function createGoalStepRunner({ store, work, steps, assistant, settle, log, now, limits }) {
  const retryAt = new Map();

  async function runStep(id) {
    const { state } = await store.load();
    const goal = state.autonomy?.goals?.find(item => item.id === id && item.status === goalStatus.active);
    if (!goal) return;
    const file = await work.read(id);
    const controller = new AbortController();
    steps.set(id, controller);
    const stepRequest = { category: "goal", title: goal.title, instruction: goal.objective, goal, workFile: { characters: file.length, tail: file.slice(-5000) },
      maxSteps: stepLimit(goal, limits), nextAt: now(), lastRunAt: goal.updatedAt, rounds: 60, timeoutMs: 1_200_000, journal: [], signal: controller.signal,
      skills: goal.skills ?? [] };
    const report = await assistant.run(structuredClone(state), stepRequest).catch(() => null).finally(() => steps.delete(id));
    if (controller.signal.aborted) {
      log(`Goal ${id} step stopped.`);
      return;
    }
    const at = now();
    if (report?.status) retryAt.delete(id);
    else retryAt.set(id, at + retryDelayMs(goal));
    await settle(stepRequest.journal, latest => {
      const saved = latest.autonomy?.goals?.find(entry => entry.id === id);
      if (saved?.status === goalStatus.active) settleGoalStep(saved, report, { at, limits });
      const interest = latest.autonomy?.interests?.find(entry => entry.goalId === id && entry.status === "inferred");
      if (interest && saved?.status === goalStatus.ready) Object.assign(interest, { status: "investigated", movedAt: at });
    });
    log(`Goal ${id} step: ${report?.status ?? "failed"}.`);
  }

  return {
    runStep,
    waiting: (goal, at) => (retryAt.get(goal.id) ?? 0) > at,
    retryAt: goal => retryAt.get(goal.id),
  };
}
