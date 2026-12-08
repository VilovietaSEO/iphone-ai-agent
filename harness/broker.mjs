import { z } from "zod";
import { actionTools } from "../assistant/build-action-tools.mjs";
import { credentialFree } from "../packets/check-packet-usable.mjs";
import { actorSchema, backendSchema, boundedJsonSchema, effectSchema, operationFrameSchema,
  operationNameSchema, operationResultSchema } from "./run-contract.mjs";

const preapproved = new Set(["owner-approved", "session-approved", "standing-approved"]);
const denied = "This operation is blocked. No action was taken.";
const unknown = "The operation's outcome is unknown. Verify it before trying again.";

function errorFrame(sequence, error) {
  return { kind: "result", sequence, ok: false, error };
}

function freezeJson(value) {
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) freezeJson(item);
    Object.freeze(value);
  }
  return value;
}

function typedReason(value) {
  return typeof value === "string" && /^[a-z][a-z0-9_]{1,79}$/u.test(value) ? ` (${value})` : "";
}

function operationSignature({ name, inputSchema }) {
  const required = new Set(inputSchema.required ?? []);
  const fields = Object.entries(inputSchema.properties ?? {}).map(([key, schema]) => {
    const type = schema.enum ? schema.enum.map(value => JSON.stringify(value)).join("|")
      : Object.hasOwn(schema, "const") ? JSON.stringify(schema.const) : schema.type ?? "schema";
    return `${key}${required.has(key) ? "" : "?"}: ${type}`;
  });
  return `${name}({${fields.join(", ")}})`;
}

function successFrame(sequence, value) {
  return operationResultSchema.safeParse({ kind: "result", sequence, ok: true, value });
}

function reference({ runId, operationId, sequence, digest }) {
  return { runId, operationId, sequence, digest };
}

function fromReceipt(sequence, claim) {
  if (claim.state === "confirmed") {
    if (!Object.hasOwn(claim, "result")) {
      return errorFrame(sequence, "The operation already completed. Its result was not retained.");
    }
    const restored = successFrame(sequence, claim.result);
    if (restored.success) return restored.data;
  }
  return errorFrame(sequence, claim.state === "blocked" ? denied : unknown);
}

export class HarnessOperationBlocked extends Error {}

export function createConnectedHarnessOperations({ mcp, validatedReads = [] } = {}) {
  const actions = mcp ? actionTools({ mcp }) : [];
  return [
    ...validatedReads.map(tool => ({
      name: `connected.${tool.name}`, description: tool.description, schema: tool.schema, effect: "read",
      approval: "required", backends: ["local"], prepare: args => ({ service: tool.name, connectionId: args.connectionId ?? null }),
      run: (args, context) => tool.run(args, context),
    })),
    ...actions.map(tool => ({
      name: `connected.${tool.name}`, description: tool.description, schema: tool.schema, effect: "write",
      approval: "required", backends: ["local"], allowProceed: false,
      prepare: args => ({ service: tool.needs, action: tool.name, connectionId: args.connectionId }),
      async run(args, context) {
        if (!(await context.verifyAuthorization())) throw new HarnessOperationBlocked();
        const result = await tool.run(args);
        if (result?.error) {
          if (result.error === "This connected action was rejected. Nothing was sent or changed.") {
            throw new HarnessOperationBlocked();
          }
          throw new Error("Could not confirm the connected action.");
        }
        return result;
      },
    })),
  ];
}

export function createHarnessBroker({ store, operations = [], authorize, verifyAuthorization, scrub = value => value }) {
  const privateText = value => credentialFree(value) && scrub(value) === value;
  function safeGuestResult(value) {
    if (typeof value === "string") return privateText(value);
    if (Array.isArray(value)) return value.every(safeGuestResult);
    if (value && typeof value === "object") {
      return Object.entries(value).every(([key, entry]) => privateText(key) && safeGuestResult(entry));
    }
    return true;
  }

  if (!store) throw new TypeError("A harness run store is required.");
  const registry = new Map();
  for (const operation of operations) {
    const name = operationNameSchema.parse(operation.name);
    if (registry.has(name) || typeof operation.run !== "function" || !operation.schema?.safeParse ||
        !["none", "required"].includes(operation.approval ?? "required")) {
      throw new TypeError("Expected distinct typed harness operations with an approval policy.");
    }
    effectSchema.parse(operation.effect);
    const backends = new Set((operation.backends ?? ["local"]).map(value => backendSchema.parse(value)));
    const inputSchema = z.toJSONSchema(operation.schema, { io: "input", unrepresentable: "any" });
    registry.set(name, Object.freeze({ ...operation, backends, inputSchema }));
  }
  const busy = new Set();

  function forRun({ runId, actor, backend, session, scope }) {
    const owner = Object.freeze(actorSchema.parse(actor));
    const location = backendSchema.parse(backend);
    const saved = store.readRun({ runId, actor: owner });
    if (saved.backend !== location) throw new TypeError("The broker backend does not match the stored run.");
    const available = new Map([...registry].filter(([, operation]) => operation.backends.has(location)));
    const tools = [...available.values()].map(operation => ({
      name: operation.name, description: operation.description, inputSchema: operation.inputSchema,
    }));

    async function onOperation(input, { signal } = {}) {
      const frame = operationFrameSchema.parse(input);
      const { sequence } = frame;
      const key = `${runId}:${sequence}`;
      if (busy.has(key)) return errorFrame(sequence, "This operation is already being processed.");
      busy.add(key);
      try {
        const context = { runId, actor: owner, backend: location, session, scope, signal };
        const operation = available.get(frame.name);
        const args = operation?.schema.safeParse(frame.args);
        if (args?.success) freezeJson(args.data);
        let blocked = signal?.aborted || !args?.success;
        let binding = null;
        let reason = operation && !args?.success && !signal?.aborted ? " (invalid_arguments)" : "";
        const prior = store.readOperation({ runId, actor: owner, sequence });
        if (!prior && !blocked) {
          try {
            binding = boundedJsonSchema.parse(await operation.prepare?.(args.data, context) ?? null);
          } catch (error) {
            blocked = true;
            if (error instanceof HarnessOperationBlocked) reason = typedReason(error.message);
          }
        }
        const recorded = store.recordOperation({ runId, actor: owner, frame, effect: registry.get(frame.name)?.effect ?? "read",
          binding: prior ? prior.binding : binding });
        const ref = Object.freeze(reference(recorded));
        if (prior) {
          const last = store.readAudit({ runId, actor: owner }).findLast(event => event.operationId === ref.operationId);
          if (last?.outcome !== "pending") {
            return fromReceipt(sequence, store.claimOperation({ actor: owner, ref, approval: "denied" }));
          }
          if (!blocked) {
            try {
              const current = await operation.prepare?.(args.data, context) ?? null;
              store.recordOperation({ runId, actor: owner, frame, effect: operation.effect, binding: current });
            } catch {
              blocked = true;
            }
          }
        }
        const dispatch = { ...context, ref, binding: freezeJson(recorded.binding) };
        const approvalRequest = { ...dispatch, operation: operation?.name, args: args?.data,
          effect: operation?.effect, allowProceed: operation?.allowProceed !== false };
        let approval = "denied";
        if (!blocked && !signal?.aborted) {
          if (operation.approval === "none") approval = "not-required";
          else if (typeof authorize === "function") {
            try {
              const decision = await authorize(approvalRequest);
              if (preapproved.has(decision)) approval = decision;
            } catch {}
          }
        }
        const canDispatch = async () => {
          if (signal?.aborted || approval === "denied") return false;
          if (approval === "not-required") return true;
          if (typeof verifyAuthorization === "function") {
            try {
              return (await verifyAuthorization({ ...approvalRequest, approval })) === true && !signal?.aborted;
            } catch {
              return false;
            }
          }
          return operation?.name.startsWith("computer.") === false && approval === "owner-approved";
        };
        if (!(await canDispatch()) || signal?.aborted) approval = "denied";
        const claim = store.claimOperation({ actor: owner, ref, approval });
        if (claim.state !== "claimed") {
          if (claim.state === "blocked" && reason) return errorFrame(sequence, denied + reason);
          return fromReceipt(sequence, claim);
        }

        let result;
        try {
          if (signal?.aborted) throw new HarnessOperationBlocked();
          result = await operation.run(args.data, { ...dispatch, approval, verifyAuthorization: canDispatch });
        } catch (error) {
          const outcome = error instanceof HarnessOperationBlocked || operation.effect === "read" ? "blocked" : "unknown";
          store.settleOperation({ actor: owner, ref, claimId: claim.claimId, outcome });
          return errorFrame(sequence, (outcome === "blocked" ? denied : unknown) +
            (error instanceof HarnessOperationBlocked ? typedReason(error.message) : ""));
        }
        if (operation.reportsOutcome && result?.status !== "confirmed") {
          const outcome = result?.status === "blocked" ? "blocked" : "unknown";
          store.settleOperation({ actor: owner, ref, claimId: claim.claimId, outcome });
          return errorFrame(sequence, (outcome === "blocked" ? denied : unknown) + typedReason(result?.reason));
        }
        const response = successFrame(sequence, result);
        const releasable = response.success && safeGuestResult(result) && privateText(JSON.stringify(result));
        store.settleOperation({ actor: owner, ref, claimId: claim.claimId, outcome: "confirmed",
          ...(releasable ? { result, retainResult: operation.retainResult === true } : {}) });
        if (releasable) return response.data;
        return errorFrame(sequence, response.success
          ? "The operation completed. Its result contains protected data."
          : "The operation completed. Its result exceeded the allowed shape or size.");
      } finally {
        busy.delete(key);
      }
    }

    return { tools, onOperation };
  }

  return {
    forRun,
    describe: include => [...registry.values()].filter(({ name }) => include(name)).map(operationSignature),
  };
}
