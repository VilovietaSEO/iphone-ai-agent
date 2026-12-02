# Concurrency, IPC and reliability

Read for worker ownership, responsiveness, queues, protocols, streaming, cancellation, retries or external effects. Determine the actual runtime; async syntax does not prove nonblocking execution.

## Admission and execution

Trace accept/event/UI threads separately from worker lanes. Synchronous signing, filesystem traversal, crypto, blocking pipes, native APIs or CPU loops can monopolize a lane even when called by async code. Use an existing appropriate bounded lane where possible, keeping authenticated caller and request identity intact. Moving work off the accept loop improves unrelated responsiveness; it does not itself make that work cheaper or guarantee its deadline.

For each queue name producer and consumer, capacity in items and bytes, maximum in-flight work, waiting producers, ordering key, fairness, deadline, overload behavior and shutdown/drain owner. Include hidden queues in executors, connection pools and subprocess waiters. An unbounded thread/task spawn after a bounded queue defeats admission.

Different work may need different policies: interactive reads, ordered mutations, long provider operations and background upkeep. Preserve existing per-subject ordering and compare-and-set checks. Do not add a global mutex around unrelated operations to obtain easy consistency. Do not add a new scheduler to repair the existing owner's dispatch.

## Lock and resource lifetime

Map lock order and resources held while waiting. Avoid slow external calls while holding a shared lock, database transaction, actor turn or acquired permit unless the contract requires it. Recognize reentrant callbacks and locks acquired across FFI or sync/async boundaries. A snapshot or cursor may outlive a SQL statement's useful work; end it before another owner's fresh read when that distinction matters.

Concurrent readers can share immutable/prepared values within their valid scope; concurrent writers still need atomic owner-enforced checks. A read-before-write check outside the owning atomic boundary is not concurrency protection. Defer relational isolation/locking design to database-design.

Tokio's `spawn_blocking` is a supported way to move blocking work, but started blocking tasks are not aborted by aborting their handle; shutdown timeouts do not cancel them. Its default blocking capacity is not a CPU scheduling recommendation. Check the selected runtime/version and bound the workload rather than assuming offload solved termination. See primary-sources.md.

## IPC framing and peer identity

Specify protocol/version, authenticated peer, action identity, frame encoding, maximum length, error shapes and compatibility. Preserve the caller's original scope when dispatch crosses threads or processes. A local socket path, parent PID or JSON caller label alone is not proof of the current peer; use the system's established authenticated channel.

Bound lengths before allocating. Handle partial header/body reads, EOF, interrupted calls, invalid encodings, oversized/truncated replies and backpressure. A per-read timeout can be renewed forever by a dribbling sender. Use an absolute monotonic budget when the operation requires a total deadline, carrying the remaining time across frames/stages. Do not hard-code a metadata budget as the lifetime for all provider work.

Map all timing stages: package validation, spawn/connect, child authentication, write, read, decode, wait/reap. A timeout applied only after spawn cannot bound a slow pre-spawn scan. Parent request return, child exit and cleanup are separate observations. Close inherited descriptors and the appropriate pipe ends so EOF and shutdown work; avoid zombies and detached orphan work.

## Progress and streams

Distinguish transport activity, valid protocol events, model reasoning/content deltas, tool execution, provider progress and durable settlement. Byte arrival or keepalive can show a live connection while useful work is stalled. Reasoning metadata may be absent, delayed or unsupported. Do not expose hidden reasoning as user prose or log it unnecessarily.

Use the existing activity owner to record phase, last meaningful event, request identity and known status. Define idle-stall detection separately from total owner-set deadlines. A healthy long operation should not be retried just because no final answer exists yet; a periodic heartbeat must not extend work forever when the owner has a finite deadline. Preserve the requested UI behavior while fixing detection.

Streaming introduces partial-delivery states: the user may have seen content before a later error. Reconcile retry/fallback with the original request, tool effects and displayed transcript; do not append a duplicated whole answer or execute the same effect again merely because the stream failed.

## Cancellation and settlement

Track queued/admitted/running work, cancellation request, acknowledged cancellation, terminal result and retired worker as distinct states where they matter. Cancellation should release queue slots, borrowed buffers, sockets and permits, but cannot undo an already committed external effect. Recheck the current owner conditions at execution/effect boundaries instead of trusting a stale UI snapshot.

For background jobs include claim/lease ownership, process restart, stale claims and clock rules only as the existing system requires. Reuse the canonical job/effect lifecycle. Killing a process is not a durable failure receipt; acknowledging a stop does not prove the child has exited. A destructive termination must respect the authorized exact process identity, not a broad name match.

## Retry and fallback

Classify before retrying: transient transport/read failure, explicit provider failure, authentication/permission denial, invalid request, overload, timeout with unknown effect, or partial success. Retry at one responsible layer with an overall budget; nested retries can multiply load. Select delay/backoff/jitter from dependency behavior and latency needs, not one universal retry recipe. See the AWS source in primary-sources.md.

Read-only operations may tolerate a bounded retry if current scope remains valid. Mutation retry requires the provider/owner's idempotency or a reconciliation read of the original durable identity. Unknown remains unknown until reconciled. A new idempotency key on each retry does not prevent duplication. A fallback model/provider must preserve admitted tools, context, cancellation and effect receipts; it cannot bypass permissions or restart side effects blindly.

A circuit breaker can protect a repeatedly failing dependency when evidence supports it, but introduces shared state and recovery behavior. Do not add one for a single error or use it instead of observing retry amplification. Preserve required job work durably when the existing owner supports waiting rather than racing multiple workers.

## Relevant failure qualification

Choose cases that could falsify this change: saturation without an unbounded backlog, a partial frame that never completes, caller disappearance, request cancellation before and during execution, restart after effect/ before acknowledgment, identity/scope change, provider denial and duplicate delivery. Prove the actual owner settles and releases resources. Do not invent generic failure matrices that never exercise the changed path.
