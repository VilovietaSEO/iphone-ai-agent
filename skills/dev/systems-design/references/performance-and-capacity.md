# Performance and capacity

Read for latency, throughput, CPU/I/O, repeated setup, cache/pool proposals or cost. Do not optimize from a suspicious filename, a single slow click or a large process number.

## Reconstruct time before selecting a remedy

```text
input -> admission/queue -> identity/validation -> prepare/load/decrypt
      -> execute/remote wait -> encode/transfer -> decode/adopt/render
```

Record monotonic durations at meaningful boundaries with one safe operation identity. Sequential stages contribute to the critical path; overlapping spans cannot be added as if serial. Distinguish queue time from service time, wall time from CPU time, and server completion from UI adoption. A two-second UI observation can include automation/render settling; label it instead of calling it two seconds of SQL or IPC.

Use the smallest discriminating experiment: same input with/without one repeated step, retained versus newly created handle, a direct component call versus the real caller, or an equal workload on the previous artifact. A benchmark of a factory that secretly runs migrations is measuring much more than connection establishment. Delegate that slice to database-design.

## Build a cost ledger for the hot path

For each repeated operation record calls per journey, typical/tail duration, bytes in/out, allocated/copied bytes, resource held, and why it repeats. Useful questions:

- Is a validated/prepared value discarded and reconstructed by the next layer?
- Is root discovery, schema parsing, package scanning, key access, directory enumeration or client creation occurring per item or per chunk?
- Is metadata retrieved through a full payload/decryption/remote operation unnecessarily?
- Does the caller require complete documents, or only summaries? Preserve the actual contract; do not silently reduce it.
- Does batching remove round trips or introduce a long snapshot/lock lifetime?
- Is a whole collection materialized when streaming one row/entry would suffice?
- Does polling do expensive work even when nothing changed?

Removing duplicate work requires matching identity, principal, operation and validity lifetime. Reuse within a current operation can be simpler than a persistent cache, but still cannot skip live permission/cancellation checks.

When one worker tick mixes idle maintenance, ready work and recovery, establish the freshness requirement for each. Reduce only the cadence whose delay the product can tolerate. Keep ready work responsive and preserve current authorization, durable receipt recovery and retry behavior. Explain which repeated operation now runs less often, its old and new call rates under the measured workload, and the maximum added delay. Verify an idle interval and a ready or recovering operation so reduced work has an observable cause and preserved behavior.

## Bounded collection journeys

Growth in stored data must not force one interactive request to load, transfer or retain the full corpus. Choose the representation needed for the user decision: metadata, relationships, aggregates or a selected detail. Preserve full-output semantics when they are actually required; a complete export or analysis can scale in total work while processing incrementally. A smaller sample is a product-contract choice, never a silent performance fix.

Trace database read -> server transformation -> serialization -> proxy/transport -> client decode/cache -> rendering. For each affected boundary record the owner, representation, maximum items and encoded bytes, maximum record size, peak live memory and concurrency, enforcement point, continuation/backpressure, and overflow/cancellation behavior. Distinguish compressed wire bytes, decoded payload size, in-memory copies and rendered node/edge count. Set explicit budgets from product needs, actual dependency limits and measured headroom; disclose estimates as estimates.

Database Design supplies projections, deterministic row/byte-bounded reads, oversized-record handling and integrity/freshness for derived relationships. Systems Design checks that the rest of the journey preserves those bounds. In particular:

- Do not fetch complete documents to draw a metadata graph. Use the existing relationship owner or justify a derived projection with update/delete, freshness and rebuild ownership.
- Do not concatenate all database pages into one giant JSON response, retain all chunks behind a nominal stream, or append indefinitely to a client cache/graph. Bound live buffers, in-flight pages and retained/rendered results. Apply backpressure through the actual producer chain and release resources on completion/error/cancellation.
- Make the output contract explicit: complete, incremental or partial; stable continuation and end state; size errors and recovery. For graph exploration, define how nodes/edges outside the current view are reached and label any sampling or aggregation. Preserve authorization and the declared consistency semantics across pages.
- A transport switch, compression, longer timeout, background job or more memory can move the limit without addressing growth. Assess the actual limiting boundary and total retained work before choosing one.

For an authorized change, choose representative synthetic workloads and assert observable invariants rather than merely the presence of pagination code:

| Case | Required evidence |
|---|---|
| Corpus grows beyond a response budget | Each database/API result stays within its declared encoded-byte/item limits; transfer and peak retained/rendered state for one interaction stay within budgets as total corpus grows |
| One oversized record; variable-width/escaped data | Explicit bounded detail/chunk/error behavior occurs before the protected boundary; no silent record loss or retry loop |
| Several pages through the real caller | No unbounded final concatenation, buffer or client accumulation; declared continuation/end state and completeness have no unexplained missing/duplicate records or relationships |
| Slow consumer, cancellation or failed page | Producer admission/backpressure and cleanup preserve memory bounds; partial state is visible and retry/resume respects ordering, authorization and consistency |

Use small deterministic budgets for boundary fixtures; use representative scale/concurrency for actual journey measurements. Record the caller/artifact, input shape, page/response maxima, peak retained memory, rendered size, completion and failure evidence. Mark unavailable measurements. A green query test proves neither server serialization nor browser behavior; a browser view over a small cached dataset proves no capacity claim. These scenarios are required verification guidance when applicable, not evidence that a particular product has passed.

## Keep mechanisms distinct

| Mechanism | Addresses | Does not establish |
|---|---|---|
| Pool/reuse | Repeated setup and bounded acquisition | Fewer queries, a faster algorithm or more underlying capacity |
| Batch/pipeline | Round trips and serial waits | Atomicity, reduced total bytes or acceptable lock lifetime |
| Query/index/algorithm change | Rows/work performed | Reduced queue wait, signing or serialization cost |
| Streaming/borrowed data | Peak buffering and copies | Complete output, cancellation or retained-lifetime safety |
| Parallel work | Independent waits/work on spare capacity | Lower memory or safe ordering |
| Cache | Repeated derivation/read under a valid freshness rule | Current authorization or canonical state |
| Worker isolation | Responsiveness of another execution lane | Less total CPU, queueing or request completion time |

## Capacity and queueing

Use Little's Law only for a consistently defined, approximately stable system: average in-flight work L = arrival rate λ × average residence time W. Match units and boundary. It describes averages, not a p99 guarantee or a safe overload policy. During sustained arrival above capacity, backlog grows; a steady-state calculation no longer explains the transient.

Measure arrival/burst rate, service-time distribution, in-flight work, queue age/depth, active capacity and rejection/timeout rates. A slow dependency can hold memory, workers and connections while consuming little CPU. Increasing concurrency can lower waits on spare resources or amplify contention/tail latency on saturated resources.

A capacity envelope should state workload/payload, acceptable latency/error behavior, resource ceiling and headroom rationale. For local apps include foreground responsiveness, battery/energy and shared-machine pressure; for services include instance count, provider limits and geographic/network cost. Choose thresholds from the product and measured bottleneck, not a universal worker count.

## Caches are an optional derived system

Before adding a cache, identify the canonical owner and key, value size, scope, useful hit rate, validity/freshness, invalidation and revocation, memory/disk bound, concurrent-fill behavior, failure fallback and deletion. Count copies across process/client caches. Do not retain secrets or decrypted data for convenience.

A cache keyed only by a path can become stale after replacement or account/root change. A TTL is not proof of current permission. Negative caching can hide newly initialized state; a point-in-time absence observation is different and must remain non-authoritative. Do not apply a generic cache to signing, peer identity, current grants or custody checks without a security design.

If computation is already cheap at the observed frequency, cache maintenance may cost more than it saves. A no-cache decision is useful work.

## Benchmark record

Record artifact/revision and tool versions, device/resources, dataset/payload/count, client/provider state, uptime, cold/warm conditions, concurrency/background load, sample count, timing boundaries, correctness/error counts and measurement method. Report absolute values and variability before ratios. Small samples can demonstrate a case; they do not justify p99 claims. Instrumentation itself can change the workload.

Compare equivalent work: same complete output and checks, same state and contention where possible. Disclose unavoidable differences. Do not flush OS caches, delete build caches, restart services, disable security or apply production load just to manufacture a cold benchmark. Get the necessary authority for disruptive measurement.

A component improvement is not an overall speedup: if a phase occupies fraction f and is sped up by s, the ideal serial bound is 1 / ((1-f) + f/s), before added costs. Prefer reducing a dominant repeated cost over polishing a negligible phase. Stop when savings are within variation or immaterial to the objective.

## Operating cost and sustainability

Count cost per successful journey, including retries, duplicated model/provider calls, worker occupancy, database/remote egress, retained media, logs/traces, credentials/services and operator time. Cheaper unit compute with extra layers can cost more overall. Preserve output quality and effect semantics in comparisons. Estimate future scale as scenarios, not measured facts.

## AI and tool workloads

Separate local context preparation, credential/discovery/setup, provider queue/connect,
first meaningful model output, complete answer, tool execution and result adoption.
Record model/provider and relevant parameters, input/output/cached token accounting
when available, schema/media size, call count and cost per completed user outcome.
A provider's first byte may be a keepalive rather than useful content. Do not infer
successful tool use from an exposed catalog or successful initialization alone.

A smaller router/judge is worthwhile only when it replaces a specific decision
at acceptable quality and total latency/cost; placing it before a main model that
repeats the same decision adds work. Compare equal real context and relevant error
costs. Do not invent extra routing gates because a cheap model exists.

Context selection, compression and output limits change behavior and may discard
required evidence; they are not transparent performance fixes. Respect the current
owner's complete-input and model-capability contracts. Provider prompt-cache rules
are version/model specific: verify actual usage before claiming cache savings, and
do not make a mutable authorization or user-context snapshot authoritative to keep
a cached prefix stable. Model/skill/tool choices remain with the existing judgment
and execution owners unless replacing that decision is explicitly in scope.

For overload policies and runtime-specific worker behavior, consult the current sources linked in primary-sources.md; choose degradation only when the product contract allows it. Never silently drop part of an authoritative result to make a benchmark pass.
