import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

const minute = 60_000;
const day = 24 * 60 * minute;
export const permissionRequestTtlMs = 30 * minute;
const code = z.string().regex(/^[0-9a-f]{12}$/);
const time = z.int().nonnegative();
const chat = z.int().positive();
const statuses = ["pending", "claimed", "confirmed", "declined", "blocked", "unknown"];
const boundPayload = z.string().min(2).max(1200);
const fingerprint = z.string().regex(/^[0-9a-f]{64}$/);
const digest = value => createHash("sha256").update(value).digest("hex");
export const defaultStandingGrantLimit = 10;
export const standingGrantLimitSchema = z.int().nonnegative();
const grantScope = z.string().min(1).max(120);
const grantLabel = z.string().min(1).max(360);
const grantId = z.string().regex(/^[0-9a-f]{16}$/);
const liveGrant = (grant, at) => grant.persistent === true || grant.expiresAt > at;
const grantIdentity = grant => grant.id ?? digest(JSON.stringify([grant.chatId, grant.scope, grant.expiresAt])).slice(0, 16);
const requestSchema = z.strictObject({
  code, chatId: chat, adapter: z.string().min(1).max(64), payload: boundPayload.optional(),
  binding: fingerprint.optional(), fingerprint, label: z.string().min(1).max(80), requestedAt: time, expiresAt: time,
  privacyRevision: z.int().positive().optional(), status: z.enum(statuses),
  approval: z.enum(["owner", "grant", "proceed"]).optional(), settledAt: time.optional(),
  permissionRevision: z.int().nonnegative().optional(),
  grantId: grantId.optional(), grantRevoked: z.literal(true).optional(), grantLabel: grantLabel.optional(),
});
export const permissionRoutingSchema = z.strictObject({
  revision: z.int().nonnegative().optional(),
  requests: z.array(requestSchema).max(8),
  standingGrantLimit: standingGrantLimitSchema.optional(),
  grants: z.array(z.strictObject({
    chatId: chat, scope: grantScope, expiresAt: time, remaining: z.int().min(1).max(5),
    id: grantId.optional(), label: grantLabel.optional(), persistent: z.literal(true).optional(),
  })),
});

export const localPermissionCheck = {
  name: "permission_check",
  label: "Local permission check",
  schema: z.strictObject({}),
  async preview() {
    return { details: "Run a local permission check. This only records a test result in iPhone Agent." };
  },
  async execute(_args, { canProceed }) {
    if (!await canProceed()) return { status: "blocked", text: "The permission check stopped before it ran." };
    return { status: "confirmed", text: "Permission check completed. Approval was received in this chat." };
  },
};

export const localStandingPermissionCheck = {
  ...localPermissionCheck,
  name: "permission_check_standing",
  label: "Local standing permission test",
  scope: () => "local-standing-permission-test",
  async preview() {
    return {
      details: "Run a local standing permission test. This can only record a test receipt in iPhone Agent.",
      grantLabel: "Local standing permission test",
    };
  },
};

export function permissionCommand(text) {
  const normalized = text.trim();
  if (/^test permissions[.!]?$/i.test(normalized)) return { action: "check", adapter: localPermissionCheck.name };
  if (/^test standing permissions[.!]?$/i.test(normalized)) return { action: "check", adapter: localStandingPermissionCheck.name };
  if (/^permission(?:s| status)[.!]?$/i.test(normalized)) return { action: "status" };
  if (/^revoke permissions[.!]?$/i.test(normalized)) return { action: "revoke" };
  const scoped = /^revoke permission ([0-9a-f]{16})[.!]?$/i.exec(normalized);
  if (scoped) return { action: "revokeOne", id: scoped[1].toLowerCase() };
  const match = /^(approve|decline) permission ([0-9a-f]{12})( for 24 hours)?[.!]?$/i.exec(normalized);
  if (!match || (match[3] && match[1].toLowerCase() !== "approve")) return null;
  return { action: match[1].toLowerCase(), code: match[2].toLowerCase(), standing: Boolean(match[3]) };
}

export function naturalPermissionIntent(text) {
  const message = text.trim().replace(/[.!]+$/u, "").trim();
  if (/^(?:no(?:,? thanks)?|decline(?: (?:it|that))?|don['’]t do (?:it|that))$/iu.test(message)) {
    return { action: "decline" };
  }
  const yes = /^(?:yes(?:,? please)?|(?:i )?approve(?: (?:it|that))?|(?:please )?go ahead|👍[🏻🏼🏽🏾🏿]?)(?:,? (for 24 hours|always))?$/iu.exec(message);
  return yes ? { action: "approve", standing: Boolean(yes[1]),
    ...(yes[1]?.toLowerCase() === "always" ? { persistent: true } : {}) } : null;
}

function records(state, at) {
  const routing = state.permissionRouting ??= { requests: [], grants: [] };
  routing.grants = routing.grants.filter(item => liveGrant(item, at));
  routing.requests = routing.requests.filter(item =>
    item.status === "pending" ? item.expiresAt > at : (item.settledAt ?? item.requestedAt) + day > at);
  return routing;
}

function finish(item, status, at) {
  item.status = status;
  item.settledAt = at;
  delete item.payload;
  delete item.grantLabel;
}

function activePrivacy(state, request) {
  return state.forgetSourceRevision === request.privacyRevision &&
    !["claimed", "incomplete"].includes(state.forgetPlan?.status);
}

function sameClaim(current, request) {
  return current?.chatId === request.chatId && current.adapter === request.adapter &&
    current.code === request.code && current.fingerprint === request.fingerprint &&
    current.binding === request.binding && current.approval === request.approval &&
    current.permissionRevision === request.permissionRevision && current.privacyRevision === request.privacyRevision;
}

const redeem = (request, approval, revision) => {
  request.status = "claimed";
  request.approval = approval;
  request.permissionRevision = revision;
  return { dispatch: structuredClone(request) };
};

export function createPermissionRouter({ adapters, now = Date.now, makeCode = () => randomBytes(6).toString("hex") }) {
  const registry = new Map(adapters.map(adapter => [adapter.name, adapter]));
  const getAdapter = name => registry.get(name);

  function scopeFor(adapter, payload, binding) {
    const scope = grantScope.safeParse(adapter.scope?.(payload, binding));
    return scope.success ? scope.data : undefined;
  }

  function frozen(adapter, payload) {
    try {
      const parsed = adapter.schema.safeParse(JSON.parse(payload));
      if (parsed.success && JSON.stringify(parsed.data) === payload) return parsed.data;
    } catch { /* A mismatched request never dispatches. */ }
    return null;
  }

  const liveGrants = (state, chatId) => chat.safeParse(chatId).success
    ? (state.permissionRouting?.grants ?? []).filter(item => item.chatId === chatId && liveGrant(item, now())) : [];
  const grantView = (item, label) => ({
    id: grantIdentity(item), permission: label ?? item.label ?? "Existing standing permission (operation unavailable)",
    expiresAt: item.persistent ? null : new Date(item.expiresAt).toISOString(), remainingUses: item.persistent ? null : item.remaining,
    ...(item.persistent ? { untilRevoked: true } : {}),
  });
  const capabilities = [...registry.values()].flatMap(adapter => adapter.standingCapabilities ?? []);

  function revokeGrant(state, chatId, id, label) {
    const item = liveGrants(state, chatId).find(grant => grantIdentity(grant) === id);
    if (!item) return "That standing permission is no longer active. I made no other changes.";
    const routing = state.permissionRouting;
    routing.grants = routing.grants.filter(grant => grant !== item);
    for (const request of routing.requests) {
      if (request.chatId === chatId && request.status === "claimed" && request.grantId === id) request.grantRevoked = true;
    }
    return `Revoked: ${item.label ?? label ?? "standing permission " + id}. Any action already sent to its service may still finish.`;
  }

  return {
    supports: name => registry.has(name),
    async inventory(state, chatId) {
      const active = liveGrants(state, chatId);
      const unresolved = active.filter(item => !item.label);
      const recovered = unresolved.length
        ? await Promise.all([...registry.values()].filter(adapter => adapter.describeLegacyGrants)
          .map(adapter => Promise.resolve(adapter.describeLegacyGrants(unresolved.map(item => item.scope))).catch(() => new Map())))
        : [];
      return {
        active: active.map(item => grantView(item, recovered.map(labels => labels.get(item.scope)).find(Boolean))),
        canBePreapproved: capabilities,
        requiresOwnerApproval: true,
        standingGrantLimit: state.permissionRouting?.standingGrantLimit ?? defaultStandingGrantLimit,
        maxHours: 24,
        maxFutureUses: 5,
      };
    },
    setStandingGrantLimit(state, chatId, limit) {
      if (!chat.safeParse(chatId).success) return "Use your direct iMessage chat to manage permissions.";
      if (!standingGrantLimitSchema.safeParse(limit).success) return "Use a whole number of zero or more for the standing approval limit.";
      const routing = records(state, now());
      routing.standingGrantLimit = limit;
      const active = routing.grants.length;
      return `The standing approval limit is now ${limit}. ${active} active standing approvals remain.` +
        (active > limit ? " Existing approvals stay active. You can add new ones once there is room." : "");
    },
    revokeGrant,
    revokeStanding(state) {
      if (!state.permissionRouting) return;
      state.permissionRouting.grants = [];
      state.permissionRouting.revision = (state.permissionRouting.revision ?? 0) + 1;
    },
    async prepare(name, args, { signal } = {}) {
      const adapter = getAdapter(name);
      const parsed = adapter?.schema.safeParse(args);
      if (!parsed?.success) return null;
      const preview = await adapter.preview(parsed.data, signal);
      signal?.throwIfAborted();
      if (!preview?.details || (preview.binding !== undefined && !fingerprint.safeParse(preview.binding).success)) return null;
      const payload = JSON.stringify(parsed.data);
      return boundPayload.safeParse(payload).success ? { adapter: name, payload, ...preview } : null;
    },
    hasPolicy(state, proposal, chatId, approvalMode) {
      const adapter = getAdapter(proposal.adapter);
      const payload = adapter && frozen(adapter, proposal.payload);
      if (!payload || !chat.safeParse(chatId).success) return false;
      const scope = scopeFor(adapter, payload, proposal.binding);
      return Boolean((approvalMode === "proceed" && adapter.allowProceed) ||
        (scope && state.permissionRouting?.grants.some(item => item.chatId === chatId && item.scope === scope && liveGrant(item, now()))));
    },
    route(state, proposal, chatId, privacyRevision, approvalMode) {
      const at = now();
      const adapter = getAdapter(proposal.adapter);
      const payload = adapter && frozen(adapter, proposal.payload);
      if (!payload || !chat.safeParse(chatId).success || !activePrivacy(state, { privacyRevision }) ||
          (adapter.admits && !adapter.admits(payload, chatId, proposal.binding))) {
        return { text: "I couldn’t bind that action to this conversation. Nothing ran." };
      }
      const routing = records(state, at);
      const identity = digest(JSON.stringify([proposal.adapter, proposal.payload, proposal.binding ?? null]));
      if (routing.requests.some(item => item.status === "unknown" && item.fingerprint === identity)) {
        return { text: "The previous attempt has an unknown outcome. Check the source before retrying this action." };
      }
      const duplicate = routing.requests.find(item => item.chatId === chatId && item.fingerprint === identity &&
        item.payload === proposal.payload && item.privacyRevision === privacyRevision);
      if (duplicate?.status === "claimed") return { text: "That action was already started. Use Permission status to check it." };
      if (duplicate) {
        return { text: `That action is already waiting for approval. You can say yes to run it once. The older “Approve permission ${duplicate.code}” wording still works.`,
          ...(duplicate.status === "pending" ? { promptCode: duplicate.code } : {}) };
      }
      if (routing.requests.length >= 8) {
        const oldestSettled = routing.requests.findIndex(item => !["pending", "claimed"].includes(item.status));
        if (oldestSettled >= 0) routing.requests.splice(oldestSettled, 1);
      }
      if (routing.requests.length >= 8) {
        return { text: "The permission list is full. Pending requests expire after 30 minutes. Nothing ran." };
      }
      const request = requestSchema.parse({
        code: makeCode(), chatId, adapter: proposal.adapter, payload: proposal.payload, binding: proposal.binding,
        fingerprint: identity, label: adapter.label,
        requestedAt: at, expiresAt: at + permissionRequestTtlMs, status: "pending", privacyRevision,
        grantLabel: grantLabel.safeParse(proposal.grantLabel).data,
      });
      if (routing.requests.some(item => item.code === request.code)) return { text: "I couldn’t create a unique approval. Nothing ran." };
      routing.requests.push(request);
      const scope = scopeFor(adapter, payload, request.binding);
      const grant = scope && routing.grants.find(item => item.chatId === chatId && item.scope === scope);
      if (proposal.inRequest && grant) {
        request.grantId = grantIdentity(grant);
        if (!grant.persistent && --grant.remaining === 0) routing.grants = routing.grants.filter(item => item !== grant);
        return redeem(request, "grant", routing.revision ?? 0);
      }
      if (proposal.inRequest && approvalMode === "proceed" && adapter.allowProceed) return redeem(request, "proceed", routing.revision ?? 0);
      return { promptCode: request.code, text: `${proposal.details}\n\nDo you approve? You can say yes or no. The older “Approve permission ${request.code}” and “Decline permission ${request.code}” wording still works.` +
        (scope ? ` To also allow this same operation up to five more times in the next 24 hours, say “yes for 24 hours”.` : ""),
      ...(adapter.continuation ? { pending: true } : {}) };
    },
    command(state, command, chatId) {
      if (!chat.safeParse(chatId).success) return { text: "Use your direct iMessage chat to manage permissions." };
      const at = now();
      const routing = records(state, at);
      if (command.action === "revokeOne") return { text: revokeGrant(state, chatId, command.id) };
      if (command.action === "revoke") {
        routing.grants = [];
        routing.revision = (routing.revision ?? 0) + 1;
        for (const item of routing.requests.filter(item => item.status === "pending")) finish(item, "declined", at);
        return { text: "Standing permissions were revoked and pending requests were cancelled. An action already started may still finish." };
      }
      const own = routing.requests.filter(item => item.chatId === chatId);
      if (command.action === "status") {
        return { text: [...own.slice(-5).map(item => `${item.code} · ${item.label} · ${item.status === "claimed" ? "started, outcome unconfirmed" : item.status}`),
          ...liveGrants(state, chatId).map(item => {
            const grant = grantView(item);
            return `${grant.permission} · ${grant.untilRevoked ? "until revoked" : `${grant.remainingUses} uses left · expires ${grant.expiresAt}`} · ID ${grant.id}`;
          }),
          `Active grants in this chat: ${liveGrants(state, chatId).length}. Standing approval limit: ${routing.standingGrantLimit ?? defaultStandingGrantLimit}.`].join("\n") };
      }
      const request = own.find(item => item.code === command.code);
      const adapter = request && getAdapter(request.adapter);
      if (request?.status === "claimed") {
        const payload = adapter?.claimedStatus && frozen(adapter, request.payload);
        if (payload) return { text: adapter.claimedStatus(payload, request) };
      }
      if (adapter?.continuation && request.status === "confirmed") return { text: "That approval was already used." };
      if (adapter?.continuation && request.status === "unknown") {
        return { text: "The approved code operation has an unknown outcome. Check the source before trying again." };
      }
      if (request?.status !== "pending" || !activePrivacy(state, request)) {
        return { text: "That approval is no longer pending in this chat. Nothing ran." };
      }
      if (command.action === "decline") {
        finish(request, "declined", at);
        return { text: "Declined. Nothing ran." };
      }
      const payload = adapter && frozen(adapter, request.payload);
      if (!payload) {
        finish(request, "blocked", at);
        return { text: "That exact action is unavailable. Nothing ran." };
      }
      const standingDefault = grantScope.safeParse(adapter.standingByDefault?.(payload, request.binding)).data;
      if (command.standing || standingDefault) {
        const scope = standingDefault ?? scopeFor(adapter, payload, request.binding);
        if (!scope) return { text: "This action supports one-time approval. Reply with the one-time approval to run it." };
        const grants = routing.grants.filter(item => item.chatId !== chatId || item.scope !== scope);
        const limit = routing.standingGrantLimit ?? defaultStandingGrantLimit;
        if (grants.length === routing.grants.length && grants.length >= limit) {
          return { text: `The standing permission list has reached its limit of ${limit}.` +
            (standingDefault ? " Revoke a standing permission or raise the limit to enable browser access." : " A one-time approval is still available.") };
        }
        routing.grants = [...grants, {
          chatId, scope, expiresAt: at + day, remaining: 5, ...(standingDefault ? { persistent: true } : {}),
          id: digest(request.code).slice(0, 16), label: request.grantLabel,
        }];
      }
      return redeem(request, "owner", routing.revision ?? 0);
    },
    canDispatch(state, claimed) {
      const current = state.permissionRouting?.requests.find(item => item.code === claimed.code);
      return current?.status === "claimed" && sameClaim(current, claimed) && current.payload === claimed.payload &&
        current.permissionRevision === (state.permissionRouting.revision ?? 0) &&
        !current.grantRevoked && now() < current.expiresAt && activePrivacy(state, current);
    },
    canRetainSession(state, claimed) {
      const current = state.permissionRouting?.requests.find(item => item.code === claimed.code);
      return getAdapter(claimed.adapter)?.continuation === true && ["claimed", "confirmed"].includes(current?.status) &&
        sameClaim(current, claimed) && current.approval === "owner" && !current.grantRevoked &&
        current.permissionRevision === (state.permissionRouting.revision ?? 0) &&
        now() < current.expiresAt && activePrivacy(state, current);
    },
    async execute(request, signal, canProceed, canRetain) {
      const adapter = getAdapter(request.adapter);
      const payload = adapter && frozen(adapter, request.payload);
      if (!payload || signal?.aborted) return { status: "blocked", text: "The approved action was stopped before dispatch." };
      try {
        const result = await adapter.execute(payload, { signal, binding: request.binding, canProceed, canRetain, request });
        if (result?.status === "confirmed" || result?.status === "blocked" ||
            (adapter.continuation && result?.status === "unknown")) return result;
      } catch { /* A dispatched action without a receipt cannot safely replay. */ }
      return { status: "unknown", text: "I couldn’t confirm whether the approved action succeeded. Check the source before trying again." };
    },
    settle(state, request, status) {
      const stored = state.permissionRouting?.requests.find(item => item.code === request.code);
      if (stored?.status !== "claimed" || !sameClaim(stored, request) || stored.payload !== request.payload) return false;
      finish(stored, status, now());
      return true;
    },
  };
}
