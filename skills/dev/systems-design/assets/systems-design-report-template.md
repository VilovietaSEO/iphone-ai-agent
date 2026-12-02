# Systems design: <named journey or decision>

## Recommendation and state

- Mode and requested terminal state:
- Direct conclusion and smallest justified action (including no change):
- Strongest proven state:
- Scope exclusions and material unknowns:

## Evidence and operating context

| Surface | Identity/time/environment | Observed fact | Limits |
|---|---|---|---|

Workload: measured versus assumed rate/burst, concurrent work, payload/result shape, duration, warm/cold state, uptime, dependency conditions and maintenance constraints. Define success, latency/resource/recovery objectives only where relevant.

## Owners and execution path

Diagram or concise path with source links. Name authority, execution, canonical state, adapters, queues/dependencies and result adoption. Identify active fallback/legacy paths and trust boundaries.

| Fact/effect or resource | Canonical owner | Reader/caller | Lifetime/consistency | Recovery |
|---|---|---|---|---|

## Invariants and relevant failures

| Must remain true | Current enforcement | Violating case | Verification | Gap |
|---|---|---|---|---|

## Cause and cost

| Stage/resource | Frequency/units/bound | Baseline and workload | Hypothesis/comparison | Evidence and uncertainty |
|---|---|---|---|---|

Separate queue/service/adoption time, copied/live/peak memory, component/whole-journey savings and forecast/measurement. Include timeouts/errors and disclosed workload differences.

For growing collection journeys, include a boundary budget table and attach measured evidence or mark the gap:

| Boundary/owner | Required representation | Item/encoded-byte/single-record budget | Peak memory/concurrency budget | Enforcement and continuation/overflow | Observed maximum/proof layer |
|---|---|---|---|---|---|

Record increasing-corpus, oversized-record, downstream reassembly and slow-consumer/cancellation cases where applicable. Name the Database Design contract; distinguish complete, incremental and partial output, client retention/rendering bounds, and unavailable runtime measurements.

## Alternatives and decision

| Option (include no change) | Mechanism/benefit | Correctness/security/lifecycle cost | Operational cost | Decision/evidence |
|---|---|---|---|---|

## Bounded implementation or recommendation

| File/module/contract | Responsibility/change | Preserved behavior/data | Verification |
|---|---|---|---|

Compatibility, current-authority checks, cancellation/effect uncertainty, relevant failure/restart behavior, archival exclusion and rollback. Queue discovered work that is outside closure.

## Verification and delivery

| Claim | Exact artifact/target/workload | Result | Proof layer | Residual limit |
|---|---|---|---|---|

Record affected integration journey, meaningful failure/recovery checks, before/after state and performance, existing failures, and installed/provider results only when exercised. No aggregate green that hides failing prerequisites.

## Workflow notes

One separately addressable note per stage: objective; action/output; evidence; result; next step. Keep notes here or link the existing plan. Mark conditional application not applicable for read-only work. Revisit dependent conclusions when their source evidence changes.

## Remaining work

Only unresolved in-scope work blocks the requested outcome. List adjacent discoveries separately, with a reason or measurement trigger for future work.
