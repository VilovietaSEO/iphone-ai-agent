import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { credentialFree } from "../packets/check-packet-usable.mjs";
import { permissionRequestTtlMs } from "../permission/permission-router.mjs";
import { browserAliases, browserBundle } from "./computer-use.mjs";
import { actorSchema, backendSchema, boundedJsonSchema, digestSchema, effectSchema,
  operationNameSchema, operationRefSchema } from "./run-contract.mjs";

const adapterName = "harness_operation";
const awaitableRefs = operationRefSchema.extend({ authority: digestSchema });
const sessionSchema = z.string().min(1).max(160).regex(/^\S+$/u);
const skillName = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/u);
const scriptBinding = z.object({
  skill: skillName, revision: digestSchema, capabilities: z.array(operationNameSchema).max(32),
});
const windowIdentity = z.strictObject({
  bundle: z.string().min(1).max(180), pid: z.int().positive(), started: z.number().positive(), window: z.int().positive(),
  bounds: z.tuple([z.number(), z.number(), z.number().positive(), z.number().positive()]),
});
const publicLabel = z.string().min(1).max(180).regex(/^[\p{L}\p{N} ._/@:+#-]+$/u);
const desktopActions = {
  inventory: "check which apps are available", windows: "list open windows", observe: "inspect the selected window",
  screenshot: "capture the selected window", open: "open the app", navigate: "open the requested page",
  press: "press the selected control", click: "click the selected point", key: "press the requested key",
  type: "type into the selected field",
};
const browserOperations = new Set(["windows", "observe", "screenshot", "open", "navigate", "press", "click", "key", "type"]
  .map(name => `computer.${name}`));
const browserAccess = app => `local-browser:${app}`;

function scopedBrowser({ operation, binding, args, scriptLease, script }) {
  if (browserOperations.has(operation)) return browserBundle(binding?.app ?? binding?.target?.bundle);
  if (operation === "computer.inventory" && args?.apps?.length === 1) return browserBundle(args.apps[0]);
  if (scriptLease?.skill === "local-browser" && binding.script === "open-page.mjs" && script.script === binding.script &&
      scriptLease.capabilities.length > 0 && scriptLease.capabilities.every(name => browserOperations.has(name))) {
    return browserBundle(script.args?.[0]);
  }
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

const serialized = value => JSON.stringify(canonical(value));
const digest = value => createHash("sha256").update(serialized(value)).digest("hex");
const same = (left, right) => serialized(left) === serialized(right);
const declined = { status: "blocked", text: "The approved code operation stopped before dispatch." };
const uncertain = { status: "unknown", text: "I couldn’t confirm whether the approved code operation completed. Check the source before trying again." };
const confirmed = { status: "confirmed", text: "The approved code operation completed." };

function readable(value) {
  const result = publicLabel.safeParse(value);
  return result.success ? result.data : undefined;
}

function destination(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password ? url.host : undefined;
  } catch {
    return undefined;
  }
}

function actionDescription({ operation, args, binding, backend, lease, browser }) {
  if (browser) return `Enable iPhone Agent to read and control ${browser} on this Mac until you revoke its browser access. This includes pages where you’re signed in.`;
  if (lease?.kind === "script") {
    const capabilities = lease.capabilities.join(", ") || "no broker capabilities";
    return `Run an installed script from ${lease.skill} using ${capabilities}. Approval covers that package revision and capability set for this session.`;
  }
  if (operation.startsWith("computer.")) {
    const app = readable(binding?.app ?? binding?.target?.bundle);
    const window = Number.isSafeInteger(binding?.target?.window) ? ` window ${binding.target.window}` : "";
    const apps = Array.isArray(args?.apps) ? args.apps.map(readable).filter(Boolean).join(", ") : "";
    const web = destination(args?.url);
    const span = app ? ` in ${app}${window}` : apps ? ` for ${apps}` : "";
    const action = `Allow iPhone Agent to ${desktopActions[operation.slice("computer.".length)] ?? operation}${span}${web ? ` at ${web}` : ""} in the current Mac session.`;
    return lease?.kind === "desktop"
      ? `${action} This approval covers read-only observations of this window for up to 30 minutes in this session.` : action;
  }
  const resource = destination(binding?.destination ?? args?.url) ??
    readable(binding?.repository ?? args?.repository ?? binding?.service ?? args?.file ?? args?.database);
  const issue = Number.isSafeInteger(binding?.issue) ? ` issue ${binding.issue}` : "";
  return `Allow ${operation}${resource ? ` for ${resource}${issue}` : ""} from the ${backend} code workspace.`;
}

function completion(store, ref, actor) {
  try {
    const event = store.readAudit({ runId: ref.runId, actor })
      .findLast(item => item.operationId === ref.operationId && item.digest === ref.digest);
    if (event?.outcome === "confirmed") return confirmed;
    if (event?.outcome === "claimed" || event?.outcome === "unknown") return uncertain;
    return declined;
  } catch {
    return uncertain;
  }
}

// publish is supplied by the authenticated Messages owner. It persists and delivers the router
// proposal, then returns { status: "pending" }. It has no direct effect-dispatch capability.
export function createHarnessApproval({ store, publish, readOwnerState, scrub = value => value, now = Date.now, waitMs = permissionRequestTtlMs }) {
  if (typeof store?.readOperation !== "function" || typeof publish !== "function") {
    throw new TypeError("The approval adapter requires the run store and a verified approval publisher.");
  }
  if (!Number.isSafeInteger(waitMs) || waitMs <= 0 || waitMs > permissionRequestTtlMs) {
    throw new TypeError("Invalid harness approval window.");
  }
  const active = new Map();
  const leases = new Map();
  const generation = randomUUID();
  const runKey = (ref, actor) => digest([ref.runId, ref.sequence, actor]);

  function checked(request) {
    const actor = actorSchema.parse(request.actor);
    const ref = operationRefSchema.parse(request.ref);
    const backend = backendSchema.parse(request.backend);
    const operation = operationNameSchema.parse(request.operation);
    const effect = effectSchema.parse(request.effect);
    const binding = canonical(boundedJsonSchema.parse(request.binding));
    const args = canonical(boundedJsonSchema.parse(request.args));
    const session = sessionSchema.safeParse(request.session).data ?? null;
    const run = store.readRun({ runId: ref.runId, actor });
    const saved = store.readOperation({ runId: ref.runId, actor, sequence: ref.sequence });
    if (actor.kind !== "messages" || run.runId !== request.runId || run.backend !== backend ||
        saved?.operationId !== ref.operationId || saved?.digest !== ref.digest ||
        saved.name !== operation || saved.effect !== effect || !same(saved.binding, binding)) return null;
    if (operation.startsWith("computer.") && (backend !== "local" || !binding?.epoch ||
        binding.runId !== ref.runId || !same(binding.actor, actor))) return null;
    const script = scriptBinding.safeParse(binding);
    const savedScript = run.request?.code;
    const scriptLease = operation === "skills.run_script" && session && script.success && typeof savedScript === "object" &&
      savedScript?.skill === script.data.skill && savedScript?.revision === script.data.revision
      ? { kind: "script", ...script.data, capabilities: [...new Set(script.data.capabilities)].sort() } : null;
    const target = windowIdentity.safeParse(binding?.target);
    const desktopLease = operation === "computer.observe" && session && effect === "read" && target.success
      ? { kind: "desktop", operation, epoch: binding.epoch, target: target.data } : null;
    const browser = backend === "local" && typeof readOwnerState === "function"
      ? scopedBrowser({ operation, binding, args, scriptLease, script: savedScript }) : undefined;
    const lease = browser ? null : scriptLease ?? desktopLease;
    const authority = digest([generation, actor, ref, backend, operation, args, binding, effect, session, lease, browser]);
    const leaseKey = lease && digest([actor, backend, session, lease]);
    return { actor, ref, backend, operation, args, binding, authority, lease, leaseKey, browser };
  }

  function validRequest(request) {
    try { return checked(request); } catch { return null; }
  }

  async function allowed(check) {
    try { return typeof check === "function" && await check() === true; } catch { return false; }
  }

  function hasBrowserAccess(scope) {
    return allowed(async () => {
      if (!scope.browser) return false;
      const { state } = await readOwnerState();
      return !["claimed", "incomplete"].includes(state.forgetPlan?.status) &&
        state.permissionRouting?.grants.some(grant => grant.chatId === scope.actor.chatId &&
          grant.persistent === true && grant.scope === browserAccess(scope.browser));
    });
  }

  function retire(waiter, result) {
    if (active.get(waiter.key) !== waiter) return;
    active.delete(waiter.key);
    clearTimeout(waiter.timer);
    waiter.signal?.removeEventListener("abort", waiter.stop);
    waiter.dispatchSignal?.removeEventListener("abort", waiter.stop);
    waiter.resolveDecision("denied");
    waiter.resolveResult(result);
  }

  function observeResult({ runId, actor, sequence }) {
    const waiter = active.get(runKey({ runId, sequence }, actorSchema.parse(actor)));
    if (!waiter) return;
    const result = completion(store, waiter.ref, waiter.actor);
    if (result.status === "confirmed" && waiter.leaseKey && waiter.canRetain) {
      leases.set(waiter.leaseKey, { check: waiter.canRetain, until: waiter.until });
    }
    retire(waiter, result);
  }

  async function authorize(request) {
    const scope = validRequest(request);
    if (!scope || request.signal?.aborted) return "denied";
    const key = runKey(scope.ref, scope.actor);
    if (active.has(key)) return "denied";
    if (await hasBrowserAccess(scope) && !request.signal?.aborted) return "standing-approved";
    for (const [id, lease] of leases) {
      if (lease.until <= now()) leases.delete(id);
    }
    const lease = leases.get(scope.leaseKey);
    if (lease && await allowed(lease.check) && lease.until > now() && !request.signal?.aborted) {
      return "session-approved";
    }
    if (active.has(key) || request.signal?.aborted) return "denied";
    const decision = Promise.withResolvers();
    const result = Promise.withResolvers();
    const waiter = { ...scope, key, until: now() + waitMs, signal: request.signal,
      resolveDecision: decision.resolve, resolveResult: result.resolve, result: result.promise };
    waiter.stop = () => retire(waiter, completion(store, waiter.ref, waiter.actor));
    active.set(key, waiter);
    waiter.timer = setTimeout(waiter.stop, waitMs);
    waiter.signal?.addEventListener("abort", waiter.stop, { once: true });
    const args = { ...scope.ref, authority: scope.authority };
    Promise.resolve().then(() => active.get(key) === waiter &&
        publish({ actor: scope.actor, name: adapterName, args, signal: request.signal }))
      .then(outcome => {
        if (outcome?.status !== "pending" && !waiter.canProceed) waiter.stop();
      }).catch(() => {
        if (!waiter.canProceed) waiter.stop();
      });
    return decision.promise;
  }

  async function verifyAuthorization(request) {
    const scope = validRequest(request);
    if (!scope || request.signal?.aborted) return false;
    if (request.approval === "standing-approved") {
      return await hasBrowserAccess(scope) && !request.signal?.aborted && validRequest(request)?.authority === scope.authority;
    }
    if (request.approval === "session-approved") {
      const lease = leases.get(scope.leaseKey);
      return Boolean(lease && await allowed(lease.check) && leases.get(scope.leaseKey) === lease &&
        lease.until > now() && !request.signal?.aborted && validRequest(request)?.authority === scope.authority);
    }
    if (request.approval !== "owner-approved" || (scope.browser && !await hasBrowserAccess(scope))) return false;
    const key = runKey(scope.ref, scope.actor);
    const waiter = active.get(key);
    return Boolean(waiter?.authority === scope.authority && await allowed(waiter.canProceed) && active.get(key) === waiter &&
      !request.signal?.aborted && waiter.until > now() && validRequest(request)?.authority === scope.authority);
  }

  function permissionChanged(state) {
    const { requests = [] } = state.permissionRouting ?? {};
    for (const waiter of active.values()) {
      const current = requests.find(item => item.adapter === adapterName && item.chatId === waiter.actor.chatId &&
        item.binding === waiter.authority);
      // Once the live guest has the decision, its final fence and receipt own settlement.
      if (waiter.canProceed) continue;
      if (waiter.until <= now() || (current && (["declined", "blocked", "unknown"].includes(current.status) ||
        current.privacyRevision !== state.forgetSourceRevision ||
        ["claimed", "incomplete"].includes(state.forgetPlan?.status)))) {
        waiter.stop();
      }
    }
  }

  const adapter = {
    name: adapterName,
    label: "Code workspace operation",
    schema: awaitableRefs,
    continuation: true,
    standingCapabilities: typeof readOwnerState === "function" ? browserAliases.map(browser => ({
      service: "This Mac", operation: "browser_control", description: `Read and control ${browser} until revoked`,
      untilRevoked: true,
    })) : [],
    standingByDefault(args, binding) {
      const waiter = [...active.values()].find(item => item.authority === binding && args.authority === binding);
      return waiter?.browser ? browserAccess(waiter.browser) : undefined;
    },
    admits(args, chatId, binding) {
      const waiter = active.get(runKey(args, { kind: "messages", chatId }));
      return waiter?.authority === binding && args.authority === binding &&
        same({ ...waiter.ref, authority: binding }, args) && waiter.until > now();
    },
    claimedStatus(args, request) {
      const actor = { kind: "messages", chatId: request.chatId };
      const { authority, ...ref } = args;
      if (authority !== request.binding) return uncertain.text;
      const waiter = active.get(runKey(ref, actor));
      if (waiter?.authority === authority && same(waiter.ref, ref)) {
        return "That approval was already received. The code operation is still in progress.";
      }
      return completion(store, ref, actor).text;
    },
    async preview(args) {
      const waiter = [...active.values()].find(item => item.authority === args.authority);
      if (!waiter || !same({ ...waiter.ref, authority: waiter.authority }, args) || waiter.until <= now()) return undefined;
      const details = actionDescription(waiter);
      if (!credentialFree(details) || scrub(details) !== details) return undefined;
      return { binding: waiter.authority, details,
        ...(waiter.browser ? { grantLabel: `Browser control for ${waiter.browser} on this Mac` } : {}) };
    },
    async execute(args, { request, signal, binding, canProceed, canRetain }) {
      const chatId = actorSchema.safeParse({ kind: "messages", chatId: request?.chatId });
      if (!chatId.success || args.authority !== binding || request.approval !== "owner") return declined;
      const { authority, ...ref } = args;
      const actor = chatId.data;
      const waiter = active.get(runKey(ref, actor));
      if (!waiter) return completion(store, ref, actor);
      if (signal?.aborted || waiter.until <= now() || waiter.authority !== authority ||
          !same(waiter.ref, ref) || waiter.canProceed || !await allowed(canProceed) ||
          signal?.aborted || active.get(waiter.key) !== waiter || waiter.canProceed) return declined;
      waiter.canProceed = canProceed;
      waiter.canRetain = waiter.leaseKey ? canRetain : undefined;
      waiter.dispatchSignal = signal;
      signal?.addEventListener("abort", waiter.stop, { once: true });
      waiter.resolveDecision("owner-approved");
      return waiter.result;
    },
  };

  return { adapter, authorize, verifyAuthorization, observeResult, permissionChanged };
}
