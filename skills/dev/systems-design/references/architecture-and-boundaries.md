# Architecture and boundaries

Read for an architectural decision, unclear ownership, portability, topology or distributed-state design. Start from the journey and the repository's vocabulary; an industry diagram is not evidence that this product needs its boxes.

## Establish the constraints that select a design

Name the outcome and acceptable loss/failure behavior. Relevant inputs can include concurrent users/jobs, bursts, payload size, offline operation, response latency, durability, privacy, availability, geographic placement, supported devices, platform permissions, provider quotas, operating budget and who will maintain it. Distinguish measured constraints from forecasts. Test a range when a future demand is uncertain.

A single developer's maintenance capacity is a system constraint. Include credentials, updates, monitoring, restores, dependency incidents, compatibility and retirement in the cost of a new service. A process with fewer lines is not necessarily a simpler operated system.

## Four maps, one relevant slice

| Map | What to name | What it prevents |
|---|---|---|
| Product path | User trigger, visible result, asynchronous continuation | Optimizing a path the product never uses |
| Execution | Process/thread/task/queue, adapter, remote dependency | Blocking an accept loop or creating duplicate executors |
| Fact/effect ownership | Canonical fact, write/admission owner, derived projections, external authority | Two stores or schedulers deciding the same lifecycle |
| Trust/deployment | Caller identity, privilege, package/version, device/network boundary | Treating a socket or signed file as complete caller authority |

A compact diagram plus source links is often sufficient. Follow the active path as well as fallback paths. A frontend forwarding most calls does not prove all legacy handlers are retired.

## Choose the smallest useful boundary

| Candidate | It earns its place when | Cost to examine |
|---|---|---|
| Function/module separation | Responsibility and interfaces are clearer within one owner | Visibility, dependency direction, duplication |
| Library/crate/package | Stable reusable contract or measured independent build need | Versioning, feature unification, generics/codegen, cycles |
| Dedicated thread/task lane | Blocking or ordering must be isolated in the same trust/process owner | Queue wait, saturation, cancellation, shutdown |
| Separate process | Privilege, crash containment, OS lifecycle or incompatible runtime requires it | Authentication, IPC, serialization, spawn cost, upgrades |
| Separate service | Independent ownership, availability, security or scaling boundary is real | Network failures, state consistency, deployment/on-call burden |
| Replica/cache/projection | A known read/freshness/load need justifies derived state | Invalidation, staleness, authorization, rebuild, deletion |
| Partition/shard | Measured single-boundary capacity or locality cannot be met simply | Routing, skew/hot keys, rebalancing, cross-partition operations |

Keep a modular single owner when it fits. Do not make features separate services merely because they have different names. Conversely, keeping everything in one process is not a virtue when permissions or crash isolation require separation.

## Shared backend and platform adapters

Define the portable domain contract before distributing implementation across platforms. Typical shared responsibilities include policy, workflow admission/execution, scheduling, integration calls, receipts, recovery and state transitions. Platform adapters may provide secure storage primitives, permission prompts, device APIs, audio, notifications and UI. Respect the selected architecture rather than mandating Rust or any other language everywhere.

An adapter returns observations or a concrete platform-operation result; it should not secretly implement another scheduler, retry policy, authorization store or conversation executor. UI owns rendering, navigation and unsubmitted input, but does not become authoritative because it displays a status. Keep platform identities and cancellation/error contracts explicit.

A phone can be a companion, an offline local owner, or both for different capabilities. Establish which; do not infer it from the UI language. A reconnect needs reconciliation, not blind replay of queued effects. Define what is usable when the host is offline and which device owns durable history and changes.

## Distributed state and external effects

For each important fact name its canonical writer, consistency requirement, permitted staleness and recovery path. Explain how projections update, rebuild and delete. A projection must not acquire authority merely because it is faster to read. If a local database and remote provider both change, identify the acknowledged point and durable identity used to reconcile; there is no implicit cross-boundary transaction.

Order matters only within the scope that requires it: account, conversation, document, job or effect. Avoid a global serial bottleneck for independent work. Conversely, parallelism must not bypass per-subject ordering or compare-and-set revision checks.

Use existing jobs/outbox/inbox/receipts when available. Add a durable handoff only where a crash between local commit and external execution could lose or duplicate a required effect. Consult database-design for storage atomicity rather than inventing a second state machine here.

## Networked and multi-region choices

Trace DNS/connect/TLS, proxy, endpoint, request/response size and connection reuse before adding endpoints or replicas. Account for slow clients, mobile reconnects, dependency timeouts and version skew. HTTP success, stream completion and committed provider effect are distinct states.

If availability requires multiple failure domains, specify failover detection, canonical writes, split-brain prevention, routing and recovery objectives. Replication is not automatically backup, and multi-region does not automatically improve write latency. State whether stale reads, unavailable writes or conflict reconciliation are acceptable. Add consensus, quorum or sharding only for a concrete coordination/capacity requirement, using a proven implementation rather than building a generic coordinator.

## Decision closure

A useful decision names the constraint, selected mechanism, rejected simpler alternative, preservation obligations and a way to disprove the expected gain. It can say no change. Keep adjacent owners as discovered-not-converted unless they block the named retirement or journey. A destination tree is a proposal, not a quota of files to create.
