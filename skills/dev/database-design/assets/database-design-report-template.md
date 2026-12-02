# Database design report: <system>

- Date: <ISO date>
- Mode: <DESIGN | AUDIT | INCIDENT | MIGRATION_PLAN | MAINTENANCE_PLAN | AUTHORIZED_CHANGE>
- Scope: <repositories, services, databases, environments>
- Authority: <read-only or exact authorized changes>
- Engines/providers: <PostgreSQL/Neon, SQLite/libSQL/Turso, other>
- Strongest proven state: <designed | source-audited | fixture-tested | test-database-proven | migration-applied | production-verified>

## Conclusion

State the recommended architecture or direct diagnosis, the most important integrity/recovery risk, and the next safe action. Separate observed facts from proposals.

## Evidence and source authority

| Surface | Identity/version | What it proves | What it does not prove |
|---|---|---|---|
| Repository instructions | | | |
| Migration source | | | |
| ORM/schema mirror | | | |
| Runtime client | | | |
| Tests/fixtures | | | |
| Provider/live database | | | |
| Official documentation | | | |

## Database and data-flow map

| Database/data plane | System-of-record facts | Writers | Readers | Propagation | Allowed staleness | Reconciliation | Recovery owner |
|---|---|---|---|---|---|---|---|

Describe cross-database operations explicitly. If no atomic commit spans them, say so.

## Workload and decision drivers

| Dimension | Evidence/current | Expected/assumed | Design implication | Confidence |
|---|---|---|---|---|
| Read/write and result shape | | | | |
| Peak/burst concurrency | | | | |
| Transaction size | | | | |
| Latency/SLO | | | | |
| Working set/cache | | | | |
| Serverless/offline/edge | | | | |
| Consistency/freshness and acknowledgement point | | | | |
| Tenant/geographic shape | | | | |
| Retention growth | | | | |
| RPO/RTO | | | | |
| Cost constraints | | | | |

## Engine and boundary decision

Record the selected engine/provider, exact driver/SDK and version, connection/access mode, topology, and credible alternatives. Compare consistency, concurrency, SQL features, migration safety, operational burden, recovery, portability, and cost. For Turso/libSQL/SQLite, explicitly distinguish ordinary SQLite, legacy remote libSQL, legacy Embedded Replicas, current Turso Database, Turso Sync, or the current remote/serverless route. State why any database split is worth its distributed-system cost.

## Runtime request path

| Stage | Evidence | Latency/wait | Capacity or failure mode | Action |
|---|---|---|---|---|
| Connect/pool/admission | | | | |
| Initialization/migration checks/upkeep, when on the open path | | | | |
| Parse/plan/statistics | | | | |
| Lock/execute/I/O/cache | | | | |
| Result transfer/decode | | | | |
| Downstream application work | | | | |

For repeated-opening investigations, record the initializer/runtime/upkeep/recovery owners, affected caller set and opens per operation, first-init/restart/warm timings, phase median/p95, contention, retained-connection query baseline, source/build/fixture identity, measurement variation and proceed/no-change criterion. Keep opening savings separate from end-to-end latency and direct-factory proof separate from actual-worker readback.

## Logical model

| Entity/fact | Stable identity | Owner/tenant | Cardinality | Mutable or append-only | History/versioning | Lifecycle |
|---|---|---|---|---|---|---|

Describe relationships and state machines. Define `NULL`, unknown, zero, empty, deleted, expired, and failed meanings.

## Invariant register

| Invariant | Failure impact | Enforcement layer | Schema object/code path | Concurrent proof | Gap/action |
|---|---|---|---|---|---|

## Proposed physical schema

For each table, list purpose, primary/business keys, columns and units, nullability/defaults, checks, foreign keys/actions, indexes, JSON contract/version, tenant scope, timestamps, soft-delete/history behavior, and retention. Include SQL only when it makes the decision more precise; parameterize example queries and mark dialect.

## Identity, authentication, authorization, and OAuth

Use when people, service principals, organizations, credentials, sessions, API keys, OAuth, or OIDC are in scope.

| Object or flow | Authority | Secret/plaintext need | Stable key/uniqueness | Lifecycle | Atomic/race protection | Tenant scope | Retention | Test evidence |
|---|---|---|---|---|---|---|---|---|

Separate principals, login/provider identities, contact verification, authenticators, sessions, memberships, authorization policy, OAuth clients/grants/codes/tokens, refresh-token families, revocation, recovery, and security events. Include state transitions and replay/rotation/merge/erasure behavior. Do not include raw bearer secrets.

## Data placement and derived stores

| Data family | Relational/JSON/object/search/cache/analytics | Authority | Size/access reason | Freshness | Rebuild/reconcile | Delete/erasure propagation | Security |
|---|---|---|---|---|---|---|---|

## Query and index matrix

| Query/job | Frequency/concurrency | Filters and joins | Order/limit | Projection/bytes | Expected/actual rows | Plan/statistics | Proposed change | Write/storage cost |
|---|---|---|---|---|---|---|---|---|

Record cold/warm state, N+1 or round-trip count, pool/lock wait, estimate error, temporary spill, and before/after latency where relevant. A proposed index without representative plan and statistics evidence is not a proven optimization.

For growing collection reads, record required representation, row/encoded-byte and single-record limits, enforcement before database transfer, cursor/consistency/completeness, and oversized-record behavior. Identify any derived relationship freshness/rebuild owner and the Systems Design handoff for downstream resource bounds.

| Boundary case | Declared budget/semantics | Target and workload | Observed rows/encoded bytes | Completeness/error evidence | Proof layer/gap |
|---|---|---|---|---|---|
| Collection exceeds one response | | | | | |
| Single oversized or variable-width record | | | | | |
| Continuation/end/concurrent change, as applicable | | | | | |

## Transaction, race, and idempotency analysis

| Mutation | Read/check/write sequence | Race or uncertain-outcome window | Atomicity/lock/isolation | Idempotency scope and fingerprint | Stored receipt/replay | Retry owner |
|---|---|---|---|---|---|---|

Include timeout cancellation semantics and lock order. Draw the sequence when prose could hide a gap.

## Asynchronous work and external effects

| Job/effect | Claim/lease | Attempts/backoff | Durable state | External idempotency | Stale recovery | Terminal reconciliation |
|---|---|---|---|---|---|---|

## Tenancy, privacy, and security

Describe tenant keys in rows and uniqueness, query-scope enforcement, RLS decision, database roles, least privilege, sensitive-field storage, encryption/hash needs, fixture policy, audit access, and provider credential boundaries.

## Lifecycle, retention, and erasure

| Data family | Class | Retention begins | Duration/legal hold | Terminal predicate | Batch/delete owner | Downstream copies | Space reclamation | Proof |
|---|---|---|---|---|---|---|---|---|

Keep soft delete, hard erasure, blob deletion, backup expiry, and vacuum/space reclamation separate.

## Migration and compatibility plan

| Phase | Schema/code change | Compatibility window | Backfill/validation | Lock/rewrite risk | Roll-forward | Rollback/restore | Receipt |
|---|---|---|---|---|---|---|---|

Use expand/backfill/switch/contract when appropriate. Name the migration authority, non-production rehearsal target, direct/pooled connection route, and expected schema-diff/readback evidence.

## Operations and maintenance

| Signal | Source/query | Baseline | Threshold | Owner/action | Retention |
|---|---|---|---|---|---|

Cover connection creation/pool waits, normalized query latency, rows scanned/returned and result bytes, plan/estimate drift, statistics age, locks or busy errors, retries, cache/spill, table/index/large-value storage growth, WAL/checkpoints/vacuum, cleanup lag, job backlog, migration version, replica/sync freshness and conflicts, backup age, and provider costs. State query/trace redaction rules.

## Backup and recovery

State backup mechanism, retention, encryption, RPO, RTO, restore isolation, cutover and rollback procedure, last restore drill, validation queries/application smoke, and temporary-resource cleanup.

## Findings and recommendations

| Priority | Finding | Evidence | Consequence | Recommended change | Authority/status |
|---|---|---|---|---|---|

Order integrity, security, data loss, and recovery risks before performance and polish.

## Verification

Record static checks, schema parity checks, migration rehearsal, constraint tests, concurrent/retry tests, identity/token/session replay and rotation tests when applicable, tenant-denial tests, representative query plans/statistics, cleanup/erasure tests, sync/failover consistency tests, restore drill, provider receipts, and live application readback separately.

## Uncertainty and open decisions

List missing evidence, assumptions, current provider facts needing recheck, and decisions requiring the user's authority. Do not convert unknowns to defaults silently.
