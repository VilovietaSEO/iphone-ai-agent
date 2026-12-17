import { isDeepStrictEqual } from "node:util";

const prefixes = { goal: "10", schedule: "11", interest: "12", todo: "13", notice: "14", receipt: "15", file: "16", offer: "17", rundown: "18", reply: "19" };
const category = { goal: "work", schedule: "work", interest: "work", todo: "work", notice: "derived", receipt: "derived", file: "created", offer: "work", rundown: "derived", reply: "work" };
const kinds = new Map(Object.entries(prefixes).map(([kind, prefix]) => [prefix, kind]));
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const live = new Set(["active", "blocked", "ready", "saved"]);
const hiddenSummary = "Relevant details removed after Forget approval.";

const pack = (kind, id, revision) => {
  if (!uuid.test(id)) throw new Error("Invalid work cleanup identity.");
  return prefixes[kind] + id.replaceAll("-", "") + (kind === "file" ? revision.toString(16).padStart(14, "0") : "");
};

function unpack(target) {
  const kind = kinds.get(target.id.slice(0, 2));
  const compact = target.id.slice(2, 34);
  if (!kind || category[kind] !== target.category || !/^[a-f0-9]{32}$/u.test(compact) ||
      target.id.length !== (kind === "file" ? 48 : 34)) throw new Error("Invalid work cleanup target.");
  const id = compact.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/u, "$1-$2-$3-$4-$5");
  const revision = kind === "file" ? Number.parseInt(target.id.slice(34), 16) : undefined;
  if (kind === "file" && (!Number.isSafeInteger(revision) || pack(kind, id, revision) !== target.id)) throw new Error("Invalid work-file cleanup revision.");
  return { kind, id, revision, target };
}

const byId = rows => new Map(rows.map(row => [row.id, row]));
export function identifyRundownLine(line, stamp) {
  const hash = stamp(["rundown line", line]).slice(0, 32);
  if (!/^[a-f0-9]{32}$/u.test(hash)) throw new Error("Invalid rundown cleanup identity.");
  return hash.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/u, "$1-$2-$3-$4-$5");
}

const records = (state, stamp) => {
  const a = state.autonomy ?? {};
  const gate = a.gate ?? {};
  return {
    goal: byId(a.goals ?? []), schedule: byId(state.tasks ?? []),
    interest: byId(a.interests ?? []), offer: byId(a.offers ?? []), todo: byId(state.todos ?? []), notice: byId(gate.outbox ?? []),
    reply: byId(a.replies ?? []),
    rundown: new Map((gate.rollup ?? []).map(line => [identifyRundownLine(line, stamp), line])),
    receipt: new Map((gate.log ?? []).filter(row => row.deliveryKey).map(row => [row.deliveryKey, row])),
  };
};

const sealed = (kind, id, row, stamp) => {
  const stops = kind === "goal" && live.has(row.status) || kind === "schedule" && row.enabled ||
    kind === "reply" && !row.doneAt || kind === "offer" && ["queued", "offered"].includes(row.status);
  const action = kind === "receipt" ? "rewrite" : stops ? "stop" : "remove";
  const version = stamp([kind, id, row]);
  if (typeof version !== "string" || !/^[a-f0-9]{20,64}$/u.test(version)) throw new Error("Invalid work cleanup version.");
  return { category: category[kind], id: pack(kind, id), action, version };
};

function dropReviewedState(state, entries, stamp) {
  const before = records(state, stamp);
  const removed = new Map();
  for (const { kind, id, target } of entries) {
    if (kind === "file") continue;
    const row = before[kind].get(id);
    if (!row || !isDeepStrictEqual(sealed(kind, id, row, stamp), target)) throw new Error("The reviewed work records changed.");
    if (!removed.has(kind)) removed.set(kind, new Set());
    removed.get(kind).add(id);
  }
  const without = (rows, kind) => rows.filter(row => !removed.get(kind)?.has(row.id));
  if (removed.has("schedule")) state.tasks = without(state.tasks, "schedule");
  if (removed.has("offer")) state.autonomy.offers = without(state.autonomy.offers, "offer");
  if (removed.has("todo")) state.todos = without(state.todos, "todo");
  if (removed.has("goal")) {
    state.autonomy.goals = without(state.autonomy.goals, "goal");
    for (const receipt of state.autonomy.discretionaryReviews ?? []) {
      if (removed.get("goal").has(receipt.completedGoal?.id)) delete receipt.completedGoal;
    }
  }
  if (removed.has("interest")) state.autonomy.interests = without(state.autonomy.interests, "interest");
  if (removed.has("reply")) state.autonomy.replies = without(state.autonomy.replies, "reply");
  if (removed.has("notice")) state.autonomy.gate.outbox = without(state.autonomy.gate.outbox, "notice");
  if (removed.has("rundown")) state.autonomy.gate.rollup = state.autonomy.gate.rollup.filter(line =>
    !removed.get("rundown").has(identifyRundownLine(line, stamp)));
  if (removed.has("receipt")) {
    state.autonomy.gate.log = state.autonomy.gate.log.map(row => {
      if (!removed.get("receipt").has(row.deliveryKey)) return row;
      const { interestGoalId, scheduleRun, offerIds, commitment, ...receipt } = row;
      return { ...receipt, summary: hiddenSummary };
    });
  }
}

function filesByGoal(entries) {
  const groups = new Map();
  for (const { kind, id, revision, target } of entries) {
    if (kind !== "file") continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push({ revision, version: target.version });
  }
  for (const selected of groups.values()) selected.sort((a, b) => a.revision - b.revision);
  return groups;
}

const armed = plan => plan?.status === "claimed" || plan?.status === "incomplete";
export function workAffectsTaskList(plan) {
  return armed(plan) && plan.scope.targets.some(item => item.category === "work" &&
    [prefixes.goal, prefixes.todo, prefixes.reply].some(prefix => item.id.startsWith(prefix)));
}

export function rundownUnderCleanup(state) {
  const plan = state.forgetPlan;
  return armed(plan) && plan.scope.targets.some(item => item.category === category.rundown && item.id.startsWith(prefixes.rundown));
}

export function workUnderCleanup(state, kind, id) {
  if (!id || !uuid.test(id) || !armed(state.forgetPlan)) return false;
  const encoded = pack(kind, id);
  return state.forgetPlan.scope.targets.some(item => item.category === category[kind] && item.id === encoded);
}

// Keep the approved scope out of read projections while cleanup or its verification is pending.
export function workVisibleDuringCleanup(state) {
  if (!armed(state.forgetPlan)) return state;
  const a = state.autonomy;
  const keep = (rows, kind, id = row => row.id) => rows?.filter(row => !workUnderCleanup(state, kind, id(row)));
  const gate = a?.gate;
  const linked = item => workUnderCleanup(state, "goal", item.interestGoalId) ||
    workUnderCleanup(state, "schedule", item.scheduleRun?.id) || workUnderCleanup(state, "reply", item.commitment?.id) ||
    item.offerIds?.some(id => workUnderCleanup(state, "offer", id));
  return {
    ...state, tasks: keep(state.tasks, "schedule"), todos: keep(state.todos, "todo"),
    ...(a ? { autonomy: {
      ...a, goals: keep(a.goals, "goal"), offers: keep(a.offers, "offer")?.filter(item => !linked(item)),
      replies: keep(a.replies, "reply"),
      interests: keep(a.interests, "interest")?.filter(item => !workUnderCleanup(state, "goal", item.goalId)),
      ...(gate ? { gate: {
        ...gate,
        outbox: keep(gate.outbox, "notice")?.filter(item => !linked(item)),
        log: keep(gate.log, "receipt", item => item.deliveryKey)?.filter(item => !linked(item)),
        ...(rundownUnderCleanup(state) ? { rollup: [] } : {}),
      } } : {}),
    } } : {}),
  };
}

function workTargets(state, selection, stamp) {
  const available = records(state, stamp);
  const chosen = Object.fromEntries(Object.keys(available).map(kind => [kind, new Set(selection[kind] ?? [])]));
  for (const id of chosen.interest) {
    const linked = available.interest.get(id)?.goalId;
    if (linked && available.goal.get(linked)?.origin === "inferred") chosen.goal.add(linked);
  }
  for (const [id, row] of available.interest) if (chosen.goal.has(row.goalId)) chosen.interest.add(id);
  for (const [id, row] of available.offer) if (chosen.reply.has(row.commitment?.id)) chosen.offer.add(id);
  for (const kind of ["notice", "receipt"]) {
    for (const [id, row] of available[kind]) {
      if (chosen.goal.has(row.interestGoalId) || chosen.schedule.has(row.scheduleRun?.id) || chosen.reply.has(row.commitment?.id) || row.offerIds?.some(id => chosen.offer.has(id))) chosen[kind].add(id);
    }
  }
  const targets = [];
  for (const [kind, ids] of Object.entries(chosen)) {
    for (const id of ids) {
      const row = available[kind].get(id);
      if (!row) throw new Error("A selected work record is missing.");
      targets.push(sealed(kind, id, row, stamp));
    }
  }
  return { targets, chosen };
}

const byTarget = (a, b) => a.id.localeCompare(b.id);

const contains = (value, rewrite) => {
  if (typeof value === "string") return rewrite(value) !== value;
  return value !== null && typeof value === "object" && Object.values(value).some(item => contains(item, rewrite));
};

export function createReviewedWorkCleanup({ work, steps, taskListFence }) {
  async function review({ state, selection, stamp }) {
    const { targets, chosen } = workTargets(state, selection, stamp);
    for (const id of new Set(selection.files ?? [])) {
      if (!chosen.goal.has(id)) throw new Error("Select the goal to stop before removing its work files.");
      for (const file of await work.reviewFiles(id, stamp)) {
        targets.push({ category: "created", id: pack("file", id, file.revision), action: "remove", version: file.version });
      }
    }
    if (targets.length > 24) throw new Error("The reviewed work scope is too large.");
    return targets.sort(byTarget);
  }

  return {
    review,
    owns(target) {
      try { unpack(target); return true; } catch { return false; }
    },
    async reviewMatching({ state, rewrite, stamp, signal }) {
      const available = records(state, stamp);
      const selection = { files: [] };
      for (const [kind, rows] of Object.entries(available)) {
        selection[kind] = [...rows].filter(([, row]) => contains(row, rewrite)).map(([id]) => id);
      }
      const { chosen } = workTargets(state, selection, stamp);
      for (const id of available.goal.keys()) {
        signal?.throwIfAborted();
        let matched = false;
        await work.reviewFiles(id, stamp, contents => { matched ||= contains(contents, rewrite); });
        if (matched && !chosen.goal.has(id)) throw new Error("A matching file belongs to work that was not selected to stop.");
        if (chosen.goal.has(id)) selection.files.push(id);
      }
      return review({ state, selection, stamp });
    },
    async apply({ state, targets, stamp, commitWorkerCleanup, signal }) {
      const entries = targets.map(unpack);
      const selection = {};
      for (const { kind, id } of entries) {
        const name = kind === "file" ? "files" : kind;
        (selection[name] ??= []).push(id);
      }
      const sorted = [...targets].sort(byTarget);
      if (!sorted.length || !isDeepStrictEqual(await review({ state, selection, stamp }), sorted)) throw new Error("The reviewed work scope changed.");
      signal?.throwIfAborted();
      const goals = selection.goal ?? [];
      // Fence the disk writer before checking the final scope. The goal step's
      // journal can settle only against the same still-active goal.
      const drained = work.fence(goals);
      for (const id of goals) steps.get(id)?.abort();
      await Promise.all([drained, taskListFence && workAffectsTaskList(state.forgetPlan) ? taskListFence.drain() : undefined]);

      const fileGroups = filesByGoal(entries);
      signal?.throwIfAborted();
      if (!isDeepStrictEqual(await review({ state, selection, stamp }), sorted)) throw new Error("The reviewed work scope changed.");
      await commitWorkerCleanup(latest => {
        const current = workTargets(latest, selection, stamp).targets.sort(byTarget);
        if (!isDeepStrictEqual(current, sorted.filter(item => item.category !== "created"))) {
          throw new Error("The reviewed work scope changed.");
        }
        for (const { kind, id } of entries) {
          if (["goal", "schedule", "offer", "rundown", "reply"].includes(kind) && !workUnderCleanup(latest, kind, id)) {
            throw new Error("The work cleanup claim is unavailable.");
          }
        }
        dropReviewedState(latest, entries, stamp);
      });
      for (const [id, files] of fileGroups) {
        signal?.throwIfAborted();
        await work.removeReviewedFiles(id, files, stamp);
      }
    },
    async verify({ state, targets, stamp }) {
      const entries = targets.map(unpack);
      const available = records(state, stamp);
      const proven = [];
      const remainingFiles = new Map();
      for (const id of filesByGoal(entries).keys()) remainingFiles.set(id, await work.reviewFiles(id, stamp));
      for (const { kind, id, target } of entries) {
        const row = kind === "file" ? undefined : available[kind].get(id);
        const clean = kind === "file" ? remainingFiles.get(id)?.length === 0
          : kind === "receipt" ? row?.summary === hiddenSummary && !row.scheduleRun && !row.interestGoalId && !row.offerIds && !row.commitment : !row;
        if (clean) proven.push(target);
      }
      const removedGoals = new Set(entries.filter(entry => entry.kind === "goal").map(entry => entry.id));
      const removedSchedules = new Set(entries.filter(entry => entry.kind === "schedule").map(entry => entry.id));
      const removedOffers = new Set(entries.filter(entry => entry.kind === "offer").map(entry => entry.id));
      const removedReplies = new Set(entries.filter(entry => entry.kind === "reply").map(entry => entry.id));
      const restoredWork = [...available.offer.values()].some(row => removedReplies.has(row.commitment?.id)) ||
        [...available.interest.values()].some(row => removedGoals.has(row.goalId)) ||
        (state.autonomy?.discretionaryReviews ?? []).some(receipt => removedGoals.has(receipt.completedGoal?.id));
      const restoredCopies = [...available.notice.values(), ...available.receipt.values()].some(row =>
        removedGoals.has(row.interestGoalId) || removedSchedules.has(row.scheduleRun?.id) ||
        removedReplies.has(row.commitment?.id) || row.offerIds?.some(id => removedOffers.has(id)));
      const cleanTargets = proven.filter(item => !(restoredWork && item.category === "work") && !(restoredCopies && item.category === "derived"));
      return { complete: targets.length > 0 && !restoredWork && !restoredCopies && cleanTargets.length === targets.length, targets: cleanTargets };
    },
  };
}
