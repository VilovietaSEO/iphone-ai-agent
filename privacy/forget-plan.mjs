import { isDeepStrictEqual } from "node:util";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";

const categories = {
  memory: "memory",
  context: "saved conversation context",
  preferences: "preferences",
  work: "goals or scheduled work",
  created: "created items",
  shared_files: "shared files and their access links",
  derived: "search and other derived copies",
};
const limits = {
  outside_services: "outside services",
  shared_copies: "shared copies",
  backups: "backups",
  logs: "retained logs",
};
const category = z.enum(Object.keys(categories));
const limitation = z.enum(Object.keys(limits));
const epoch = z.int().nonnegative();
const opaqueId = z.string().regex(/^[a-f0-9]{20,64}$/);
export const forgetSelectorSchema = z.array(z.strictObject({
  words: z.int().min(1).max(30),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
})).min(1).max(12);
const code = z.string().regex(/^[a-f0-9]{10}$/);
const target = z.strictObject({
  category, id: opaqueId, version: opaqueId, action: z.enum(["remove", "rewrite", "stop"]),
});
const scopeSchema = z.strictObject({
  targets: z.array(target).max(24),
  limits: z.array(limitation).max(4),
  complete: z.literal(true),
}).refine(scope => new Set(scope.targets.map(item => item.category + ":" + item.id)).size === scope.targets.length);
const receipt = z.strictObject({ confirmedByRow: z.int().positive(), at: epoch, verified: z.array(category).max(Object.keys(categories).length) });
export const forgetPlanSchema = z.strictObject({
  code, chatId: z.int().positive(), requestedByRow: z.int().positive(),
  createdAt: epoch, expiresAt: epoch, previewAccepted: z.boolean(),
  status: z.enum(["preview", "claimed", "completed", "incomplete", "stale"]),
  scope: scopeSchema,
  selector: forgetSelectorSchema.optional(),
  receipt: receipt.optional(),
}).refine(plan => plan.expiresAt > plan.createdAt && (["claimed", "completed", "incomplete"].includes(plan.status) === Boolean(plan.receipt)));
const lifetimeMs = 30 * 60_000;

export function forgetCommand(text) {
  const value = text.trim();
  const confirmation = /^confirm forget ([a-f0-9]{10})[.!]?$/iu.exec(value);
  if (confirmation) return { action: "confirm", code: confirmation[1].toLowerCase() };
  if (/^forget status[.!?]?$/iu.test(value)) return { action: "status" };
  if (/^(?:cancel|withdraw) forget[.!]?$/iu.test(value)) return { action: "withdraw" };
  const preview = /^(?:please\s+)?forget (?:about me|from your memory)\s*:\s*([\s\S]*)$/iu.exec(value);
  if (preview) return { action: "preview", subject: preview[1].trim() };
  const explicit = /^(?:please\s+)?(?:forget|remove)\s+(.+?)\s+from your (?:saved )?memory[.!]?$/iu.exec(value) ??
    /^(?:please\s+)?forget\s+(.+?)\s+about me[.!]?$/iu.exec(value);
  if (explicit) return { action: "preview", subject: explicit[1].trim() };
}

export function forgetPreviewReply(text, preview, chatId, previousOwnerRow, rowid) {
  if (!preview || preview.chatId !== chatId || preview.ownerRow !== previousOwnerRow || rowid <= previousOwnerRow) return;
  const value = text.trim().replace(/[.!]+$/u, "").trim();
  if (/^(?:yes(?:,? please)?|(?:i )?approve(?: (?:it|that))?|(?:please )?go ahead|👍[🏻🏼🏽🏾🏿]?)$/iu.test(value)) {
    return { action: "confirm", code: preview.code };
  }
  if (/^(?:no(?:,? thanks)?|(?:i )?decline(?: (?:it|that))?|don['’]t do (?:it|that))$/iu.test(value)) {
    return { action: "withdraw" };
  }
}

function readScope(value) {
  const result = scopeSchema.safeParse(value);
  if (!result.success) return undefined;
  const { targets, limits: outside } = result.data;
  return { complete: true, targets: targets.map(({ category, id, version, action }) => ({ category, id, version, action }))
    .sort((a, b) => (a.category + a.id).localeCompare(b.category + b.id)), limits: [...new Set(outside)].sort() };
}

const affected = scope => [...new Set(scope.targets.map(item => item.category))];

function describe(scope) {
  const count = key => scope.targets.filter(item => item.category === key).length;
  const groups = affected(scope).map(key => `${categories[key]} (${count(key)})`).join(", ");
  const stopped = scope.targets.filter(item => item.action === "stop").length;
  const outside = scope.limits.map(key => limits[key]).join(", ");
  return `I found ${groups}.${stopped ? ` This would stop ${stopped} related ${stopped === 1 ? "item" : "items"} of future work.` : ""}${outside ? ` This leaves ${outside} outside the cleanup.` : ""}`;
}

function previewText(plan) {
  return `${describe(plan.scope)}${plan.selector ? " This covers matching wording and alternate wording tied to its original source." : ""} Changes to saved information are irreversible. Do you approve this cleanup? You can say yes or no.`;
}

const unresolved = plan => plan?.status === "claimed" || plan?.status === "incomplete";
const verifiedTargetsSchema = z.strictObject({ complete: z.boolean(), targets: z.array(target).max(24) });
const targetKey = item => item.category + ":" + item.id;
const excluded = scope => scope.limits.length ? ` The cleanup excluded ${scope.limits.map(key => limits[key]).join(", ")}.` : "";
const verifiedText = (plan, verified) => `Cleanup verified for ${verified.map(key => categories[key]).join(", ")}.${excluded(plan.scope)}`;

async function checkProof(verify, plan, state, signal) {
  const result = verifiedTargetsSchema.safeParse(await verify({ plan: structuredClone(plan), state, signal }));
  if (!result.success) return { verified: [], complete: false };
  const { targets, complete } = result.data;
  const selected = new Map(plan.scope.targets.map(item => [targetKey(item), item]));
  const proven = new Set();
  for (const item of targets) {
    const key = targetKey(item);
    if (proven.has(key) || !isDeepStrictEqual(selected.get(key), item)) return { verified: [], complete: false };
    proven.add(key);
  }
  const verified = affected(plan.scope).filter(key => plan.scope.targets.filter(item => item.category === key)
    .every(item => proven.has(targetKey(item))));
  return { verified, complete: complete && proven.size === selected.size };
}

export function createForgetCoordinator({ inspect, revalidate, apply, verify, now = Date.now }) {
  return async function handle({ command, state, revision, rowid, chatId, commit, load, send, signal, revoked = () => false }) {
    const plan = state.forgetPlan;
    const tell = async text => {
      await commit(state, revision, [rowid]);
      await send(text);
    };
    const validChat = Number.isSafeInteger(chatId) && chatId > 0;
    if (!validChat) return tell("I couldn’t verify the conversation for this cleanup.");
    if (unresolved(plan) && command.action === "preview") {
      return tell("The previous cleanup is still unresolved. Text ‘Forget status’ to check it again.");
    }
    const present = async current => {
      const saved = await commit(state, revision, [rowid]);
      if (!isDeepStrictEqual(saved.state.forgetPlan, current)) {
        await send("I couldn’t verify that the Forget preview was saved.");
        return;
      }
      if (await send(previewText(current), { previewCode: current.code }) !== "accepted") return;
      const delivered = structuredClone(saved.state);
      delivered.forgetPlan.previewAccepted = true;
      await commit(delivered, saved.revision);
    };

    if (command.action === "preview") {
      if (plan?.status === "preview") plan.status = "stale";
      const { subject } = command;
      if (subject.length < 3 || subject.length > 400 || !durableTextIsSafe(subject)) {
        return tell("Name the information to forget in a short phrase and leave out credentials.");
      }
      const inspected = await Promise.resolve().then(() => inspect({ subject, state: structuredClone(state), signal })).catch(() => null);
      const scope = readScope(inspected?.scope ?? inspected);
      const selector = inspected?.selector === undefined ? undefined : forgetSelectorSchema.safeParse(inspected.selector);
      if (!scope) return tell("I couldn’t verify the full cleanup scope. No cleanup ran.");
      if (selector && !selector.success) return tell("I couldn’t save an exact cleanup scope. No cleanup ran.");
      signal?.throwIfAborted();
      if (!scope.targets.length) return tell("I found no matching active information in the checked scope. No cleanup ran.");
      const at = now();
      state.forgetPlan = { code: randomBytes(5).toString("hex"), chatId, requestedByRow: rowid, createdAt: at,
        expiresAt: at + lifetimeMs, previewAccepted: false, status: "preview", scope,
        ...(selector ? { selector: selector.data } : {}) };
      return present(state.forgetPlan);
    }

    if (!plan || plan.chatId !== chatId) return tell("There is no Forget plan for this conversation.");
    if (command.action === "status") {
      if (plan.status === "completed") return tell(verifiedText(plan, plan.receipt.verified));
      if (unresolved(plan)) {
        const fresh = await load();
        const checked = fresh.state.forgetPlan;
        if (isDeepStrictEqual(checked, plan)) {
          const proof = await checkProof(verify, checked, fresh.state, signal).catch(() => null);
          signal?.throwIfAborted();
          if (proof?.complete) {
            const settled = structuredClone(fresh.state);
            settled.forgetPlan.status = "completed";
            settled.forgetPlan.receipt.verified = proof.verified;
            const saved = await commit(settled, fresh.revision, [rowid]);
            if (isDeepStrictEqual(saved.state.forgetPlan, settled.forgetPlan)) {
              return send(verifiedText(checked, proof.verified));
            }
            return send("I couldn’t confirm the cleanup receipt. The cleanup outcome is incomplete.");
          }
        }
        return tell("The cleanup outcome is incomplete. It will not run again automatically.");
      }
      if (plan.status === "stale" || now() >= plan.expiresAt) return tell("That Forget plan is out of date. Ask for a fresh preview.");
      return present(plan);
    }
    if (command.action === "withdraw") {
      if (plan.status !== "preview") return tell("There is no pending Forget preview to cancel.");
      delete state.forgetPlan;
      return tell("Cancelled the Forget preview.");
    }
    if (plan.status !== "preview" || plan.code !== command.code || rowid <= plan.requestedByRow ||
        !plan.previewAccepted || now() >= plan.expiresAt) {
      return tell("I couldn’t match that confirmation to a current Forget preview in this conversation. Ask for Forget status.");
    }

    if (revoked()) return tell("A newer instruction superseded that confirmation. No cleanup ran.");
    const current = readScope(await Promise.resolve().then(() => revalidate({ plan: structuredClone(plan), state: structuredClone(state), signal })).catch(() => null));
    signal?.throwIfAborted();
    if (revoked()) return tell("A newer instruction superseded that confirmation. No cleanup ran.");
    if (now() >= plan.expiresAt || !isDeepStrictEqual(current, plan.scope)) {
      plan.status = "stale";
      return tell("The cleanup scope changed or could not be rechecked. Ask for a fresh Forget preview.");
    }
    plan.status = "claimed";
    state.forgetSourceRevision = rowid;
    plan.receipt = { confirmedByRow: rowid, at: now(), verified: [] };
    const claimed = await commit(state, revision, [rowid]);
    signal?.throwIfAborted();
    const saved = claimed.state.forgetPlan;
    if (!isDeepStrictEqual(saved, plan)) {
      await send("I couldn’t verify that the approval was saved. No cleanup ran.");
      return;
    }
    if (revoked() || now() >= saved.expiresAt) {
      const stopped = structuredClone(claimed.state);
      stopped.forgetPlan.status = "stale";
      delete stopped.forgetPlan.receipt;
      await commit(stopped, claimed.revision);
      await send("The approval expired or was superseded before cleanup started. No cleanup ran.");
      return;
    }

    let verified = [];
    let complete = false;
    try {
      // An owner adapter may commit affected worker records through the existing revisioned store.
      let snapshot = claimed;
      const commitWorkerCleanup = async rewrite => {
        signal?.throwIfAborted();
        const updated = structuredClone(snapshot.state);
        rewrite(updated);
        updated.forgetPlan = structuredClone(saved);
        snapshot = await commit(updated, snapshot.revision);
      };
      await apply({ plan: structuredClone(saved), state: structuredClone(claimed.state), commitWorkerCleanup, signal });
      ({ verified, complete } = await checkProof(verify, saved, (await load()).state, signal));
    } catch {
      // The durable claim prevents an uncertain outcome from running again on replay.
    }
    signal?.throwIfAborted();
    const latest = await load();
    const finalState = latest.state;
    if (finalState.forgetPlan?.status !== "claimed" || finalState.forgetPlan.code !== saved.code ||
        finalState.forgetPlan.receipt?.confirmedByRow !== rowid) {
      await send("I couldn’t confirm the cleanup receipt. The cleanup outcome is incomplete.");
      return;
    }
    finalState.forgetPlan.status = complete ? "completed" : "incomplete";
    finalState.forgetPlan.receipt = { confirmedByRow: rowid, at: now(), verified };
    const settled = await commit(finalState, latest.revision);
    if (!isDeepStrictEqual(settled.state.forgetPlan, finalState.forgetPlan)) {
      await send("I couldn’t confirm the cleanup receipt. The cleanup outcome is incomplete.");
      return;
    }
    await send(complete ? verifiedText(saved, verified)
      : `The cleanup is incomplete.${verified.length ? ` I verified ${verified.map(key => categories[key]).join(", ")}.` : ""} I can’t confirm the remaining cleanup.`);
  };
}
