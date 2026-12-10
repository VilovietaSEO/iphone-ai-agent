import { workUnderCleanup } from "../../privacy/reviewed-work-cleanup.mjs";
import { researchResultHeading, runResearchWave } from "../research/run-research-wave.mjs";
import { queueGoalResult } from "./queue-goal-result.mjs";
import { autonomyOf, settingsOf } from "../autonomy-state.mjs";
import { localDay } from "../unprompted-text-gate.mjs";
import { assignGoalBudget } from "./assign-goal-budget.mjs";
import { checkGoalDone } from "./check-goal-done.mjs";
import { checkGoalWait } from "./check-goal-wait.mjs";
import { decideStuckGoal } from "./decide-stuck-goal.mjs";
import { askedFor, goalOutcome, goalRevision, goalStatus } from "./goal.mjs";
import { dayIsSpent, nextStepAt, planStep, retryDelayMs, stepsToday } from "./goal-pace.mjs";
import { stepVerdict } from "./goal-step-report.mjs";
import { waitVerdict } from "./goal-wait.mjs";
import { recoverStuckGoal } from "./recover-stuck-goal.mjs";
import { settleGoalStep } from "./settle-goal-step.mjs";
import { classifyStepFailure, failureReason, recordFailure } from "./step-failure.mjs";

const minute = 60_000;

export function createGoalStepRunner({ store, work, steps, assistant, settle, judge, mcp, log, recordDiagnostic = () => {}, now, zone, limits, runResearchItem = () => ({ status: "failure", reason: "unavailable" }) }) {
  const retryAt = new Map();
  const nextAt = goal => {
    const retry = retryAt.get(goal.id);
    return nextStepAt(goal, retry?.revision === goalRevision(goal) ? retry.at : undefined);
  };
  const activeGoal = (state, id) => workUnderCleanup(state, "goal", id) ? undefined : state.autonomy?.goals?.find(item => item.id === id && item.status === goalStatus.active);

  const currentStep = (state, goal) => {
    const saved = activeGoal(state, goal.id);
    return saved && goalRevision(saved) === goalRevision(goal) && saved.steps === goal.steps ? saved : undefined;
  };

  async function judgeBudget(goal, plan, report) {
    if (!plan.lastOfBudget || !askedFor(goal) || report?.status !== stepVerdict.continue) return undefined;
    if (await checkGoalDone({ judge, goal, standing: report.notes })) return { met: true };
    return { met: false, nextBudget: await assignGoalBudget({ judge, goal, standing: report.notes }) };
  }

  async function checkWait(goal, signal) {
    const { id } = goal;
    const wait = goal.waitFor;
    const verdict = await checkGoalWait({ judge, mcp, wait });
    if (signal.aborted) return null;
    if (verdict !== waitVerdict.notYet) return { what: wait.what, tool: wait.tool, verdict };
    const tries = wait.tries + 1;
    const expired = tries >= limits.waitTries;
    const at = now();
    const failure = { reason: failureReason.waitExpired, detail: wait.what.slice(0, 200) };
    const stuck = expired ? await decideStuckGoal({ judge, goal, failure, at }) : undefined;
    await settle([], latest => {
      const saved = currentStep(latest, goal);
      if (signal.aborted || !saved?.waitFor) return;
      if (!expired) {
        saved.waitFor.tries = tries;
        saved.resumeAt = at + wait.everyMinutes * minute;
        return;
      }
      recordFailure(saved, failure, at);
      recoverStuckGoal(saved, stuck, { at, limits });
    });
    if (expired) recordDiagnostic("goal_wait_expired");
    log(expired ? `Goal ${id} waited ${tries} times and gave up waiting: chose ${stuck}.`
      : `Goal ${id} waiting: not yet, check ${tries} of ${limits.waitTries}, next check ${new Date(at + wait.everyMinutes * minute).toISOString()}.`);
    return null;
  }

  async function executeResearch(state, goal, signal) {
    const { id, research: plan } = goal;
    const revision = goalRevision(goal);
    const append = text => work.append(id, text, revision, signal);
    const file = await work.read(id, revision);
    const report = await runResearchWave({ plan, file, append, signal,
      runItem: scope => runResearchItem({ ...scope, goalId: id, revision, settings: settingsOf(state) }) });
    if (report.done && !file.endsWith(report.markdown + "\n\n")) {
      if (!(await append(report.markdown))?.saved) throw new Error("The research report could not be saved.");
    }
    signal.throwIfAborted();
    await settle([], latest => {
      const saved = currentStep(latest, goal);
      if (signal.aborted || !saved) return;
      const at = now();
      const date = localDay(at, zone);
      autonomyOf(latest).goalDay = { date, steps: stepsToday(latest, date) + 1 };
      Object.assign(saved, { steps: saved.steps + 1, failures: 0, updatedAt: at, notes: report.coverage });
      if (!report.done) return;
      const outcome = report.complete === plan.items.length ? goalOutcome.completed
        : report.complete > 0 ? goalOutcome.exhausted : goalOutcome.failed;
      if (outcome === goalOutcome.failed) {
        queueGoalResult(saved, outcome, `I checked the research batch and verified 0 of ${plan.items.length} items.\n\nWhat stopped the checks:\n${report.blockers.map(reason => `• ${reason[0].toUpperCase()}${reason.slice(1)}.`).join("\n")}`);
        return;
      }
      queueGoalResult(saved, outcome, report.coverage, { title: saved.title, format: "pdf", startAt: `${researchResultHeading}\n\n${report.coverage}` });
    });
    retryAt.delete(id);
  }

  async function runStep(id) {
    const { state } = await store.load();
    const goal = activeGoal(state, id);
    if (!goal || steps.has(id)) return;
    const controller = new AbortController();
    steps.set(id, controller);
    try {
      if (goal.research) await executeResearch(state, goal, controller.signal);
      else await ordinaryStep(state, goal, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) {
        if (goal.research) retryAt.set(id, { revision: goalRevision(goal), at: now() + retryDelayMs(goal) });
        throw error;
      }
    } finally {
      if (steps.get(id) === controller) steps.delete(id);
    }
  }

  async function ordinaryStep(state, goal, signal) {
    const { id } = goal;
    const revision = goalRevision(goal);
    const waited = goal.waitFor ? await checkWait(goal, signal) : undefined;
    if (waited === null) return;
    const file = await work.read(id, revision);
    if (signal.aborted) return;
    const plan = planStep({ goal, settings: settingsOf(state), limits, today: stepsToday(state, localDay(now(), zone)) });
    const stepRequest = { category: "goal", title: goal.title, instruction: goal.objective, goal, plan, waited, workFile: { characters: file.length, tail: file.slice(-5000), hasPrevious: revision > 0 },
      maxSteps: plan.end, nextAt: now(), lastRunAt: goal.updatedAt, rounds: 60, timeoutMs: 1_200_000, journal: [], effectJournal: [], signal,
      skills: goal.skills ?? [] };
    let failure;
    const report = await assistant.run(structuredClone(state), stepRequest).catch(error => {
      failure = classifyStepFailure(error);
      return null;
    });
    if (!report?.status) failure ??= classifyStepFailure();
    const budgetVerdict = signal.aborted ? undefined : await judgeBudget(goal, plan, report);
    const outOfTries = failure && !goal.wrapUp && goal.failures + 1 >= limits.goalFailures;
    const stuck = outOfTries && !signal.aborted ? await decideStuckGoal({ judge, goal, failure, at: now() }) : undefined;
    const at = now();
    if (report?.status) retryAt.delete(id);
    else retryAt.set(id, { revision, at: at + retryDelayMs(goal) });
    let settled;
    const maySettle = latest => !signal.aborted && currentStep(latest, goal);
    await settle(latest => {
      if (work.isFenced?.(id) || workUnderCleanup(latest, "goal", id)) return [];
      return maySettle(latest) ? stepRequest.journal : stepRequest.effectJournal;
    }, latest => {
      const saved = maySettle(latest);
      if (!saved) return;
      const date = localDay(at, zone);
      autonomyOf(latest).goalDay = { date, steps: stepsToday(latest, date) + 1 };
      if (saved?.status === goalStatus.active) settleGoalStep(saved, report, { at, limits, budgetVerdict, failure, stuck });
      settled = saved;
      const interest = latest.autonomy?.interests?.find(entry => entry.goalId === id && entry.status === "inferred");
      if (interest && saved?.status === goalStatus.ready) Object.assign(interest, { status: "investigated", movedAt: at });
    });
    if (!settled) {
      log(signal.aborted ? `Goal ${id} step stopped.` : `Goal ${id} step superseded.`);
      return;
    }
    if (failure) recordDiagnostic("goal_step_failed");
    if (settled?.status === goalStatus.active && (settled.resumeAt ?? 0) > at) retryAt.delete(id);
    log([
      `Goal ${id} step ${plan.step}: ${report?.status ?? `failed, ${failure.reason}`}`,
      report?.update ? "update queued" : null,
      budgetVerdict ? (budgetVerdict.met ? "judged met" : `judged not met, ${budgetVerdict.nextBudget} more steps`) : null,
      stuck ? `out of tries, chose ${stuck}` : null,
      settled?.waitFor ? "waiting on a check" : null,
      settled?.status === goalStatus.active && (settled.resumeAt ?? 0) > at ? `next step ${new Date(settled.resumeAt).toISOString()}` : null,
    ].filter(Boolean).join(", ") + ".");
  }

  return {
    runStep, nextAt,
    waiting: (goal, at) => nextAt(goal) > at,
    dayIsSpent: (state, at) => dayIsSpent(state, localDay(at, zone), settingsOf(state)),
  };
}
