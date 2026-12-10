import { createHarnessApproval } from "./approval-adapter.mjs";
import { operationFrameSchema, operationResultSchema } from "./run-contract.mjs";

const callKey = (chatId, runId, sequence) => `${chatId}:${runId}:${sequence}`;
const blocked = { status: "blocked" };

export function createHarnessContinuation(options) {
  const active = new Map();
  let publishToOwner;
  const approval = createHarnessApproval({
    ...options,
    async publish(request) {
      const { actor, args, signal } = request;
      const call = active.get(callKey(actor.chatId, args.runId, args.sequence));
      if (!publishToOwner || !call || call.origin.signal.aborted || signal?.aborted) return blocked;
      call.authority = args.authority;
      call.waiting = true;
      await call.origin.changeWaiting(1);
      if (call.origin.signal.aborted || signal?.aborted) return blocked;
      return publishToOwner({ ...request, signal: AbortSignal.any([signal ?? call.origin.signal, call.finished.signal]) }, call.origin);
    },
  });

  const adapter = {
    ...approval.adapter,
    async execute(args, context) {
      const call = active.get(callKey(context.request?.chatId, args.runId, args.sequence));
      const matches = call?.authority === args.authority && context.binding === args.authority;
      const result = await approval.adapter.execute(args, context);
      return matches && call.forwarded ? { ...result, ownerReply: call.origin.reply } : result;
    },
  };

  function attachPublisher(publish) {
    if (publishToOwner || typeof publish !== "function") {
      throw new TypeError("A Messages continuation requires one owner publisher.");
    }
    publishToOwner = publish;
  }

  function forRun(broker, options, origin) {
    const { actor, runId } = options;
    if (actor.kind !== "messages" || !origin || origin.chatId !== actor.chatId || origin.signal.aborted) {
      throw new TypeError("A code continuation requires its verified Messages turn.");
    }
    const bound = broker.forRun(options);
    return {
      tools: bound.tools,
      async onOperation(input, { signal } = {}) {
        const frame = operationFrameSchema.parse(input);
        const sequence = frame.sequence;
        const key = callKey(actor.chatId, runId, sequence);
        const operationSignal = signal ? AbortSignal.any([origin.signal, signal]) : origin.signal;
        if (active.has(key)) {
          return { kind: "result", sequence, ok: false, error: "This operation is already being processed." };
        }
        const call = { origin, finished: new AbortController() };
        active.set(key, call);
        try {
          const result = await bound.onOperation(frame, { signal: operationSignal });
          const forwarded = operationResultSchema.parse(result);
          if (forwarded.sequence !== sequence) throw new TypeError("The operation result did not match its request.");
          call.forwarded = !operationSignal.aborted;
          return forwarded;
        } finally {
          approval.observeResult({ runId, actor, sequence });
          active.delete(key);
          call.finished.abort();
          if (call.waiting) origin.changeWaiting(-1);
        }
      },
    };
  }

  return { adapter, attachPublisher, forRun, authorize: approval.authorize,
    verifyAuthorization: approval.verifyAuthorization, permissionChanged: approval.permissionChanged };
}
