---
name: database-design
description: "Design, audit, evolve, optimize, or troubleshoot relational databases and SQL data systems, with explicit Neon/PostgreSQL and generation-aware Turso/libSQL/SQLite guidance. Use for database architecture, schema design, user/account storage, OAuth/OIDC, sessions, authorization, multi-tenancy, normalization, constraints, naming, indexes, query plans, speed, transactions, race conditions, idempotency, migrations, cleanup, retention, erasure, backups, object/blob placement, connection pooling, database boundaries, or a database design report: 'design the schema for', 'review my database', 'why is this query slow', 'is this migration safe', 'Postgres or SQLite for this', 'how should we store users and sessions'."
---

# Database Design

In this assistant this is a thinking and review skill. You read a repository only when it is one of your projects, and you have no shell and no database connection of your own. A command named below, such as the inventory script, `psql`, `sqlite3` or a migration runner, runs only through `site_command`, when the owner has switched that program on for the site tools and there is a project to run it in; otherwise it is something you recommend or the owner runs and reports back. Nothing here authorizes a call against a live database.

## Purpose

Turn product behavior, data ownership, workload, failure modes, and operational constraints into an evidence-backed relational database design or audit. A completed run leaves a reviewable design report, explicit invariants and lifecycle policies, engine-specific decisions for PostgreSQL/Neon or SQLite/libSQL/Turso, and a truthful boundary between proposed, locally tested, migrated, and live-proven state.

## Instruction

- Begin with the system's real write paths, reads, jobs, integrations, migrations, tests, and retention obligations. Treat an ORM schema, migration directory, deployed database, application types, and documentation as separate evidence surfaces until parity is verified.
- Keep design, read-only audit, incident diagnosis, migration preparation, and live mutation as distinct modes. A request for advice, review, architecture, or a report does not authorize DDL, backfills, deletes, provider changes, branch operations, restores, or production queries.
- Design interactive collection reads so corpus growth does not require transferring or retaining the whole corpus in one request. Database Design owns SQL projections, deterministic continuation, row and byte budgets, oversized-record handling, and any derived relationship model with freshness/rebuild ownership. Systems Design owns budgets and completeness through transport, serialization, server memory, and client adoption; passing SQL checks alone does not prove that journey. Use the bounded collection read contract in [references/runtime-performance-and-storage.md](references/runtime-performance-and-storage.md#bounded-collection-reads) when collection size or payload growth affects the read path. Use [recurring reconciliation and polling](references/runtime-performance-and-storage.md#recurring-reconciliation-and-polling) when background reads revisit growing history or repeatedly find no eligible work.
- Put business invariants in the strongest practical layer: database constraints for facts that must survive every caller; transactions and locks for multi-row state changes; application validation for context-dependent policy; durable receipts for externally retried effects. Do not use retries as a substitute for atomicity or indexes as a substitute for a data model.
- Choose PostgreSQL/Neon, SQLite/libSQL/Turso, or multiple databases from observed workload and ownership boundaries—not fashion. State the consistency, concurrency, latency, operability, recovery, cost, and source-of-truth consequences of every split.
- Never expose credentials or connection strings. Before any database or provider call, resolve the exact project/database/branch/environment, classify production risk, inspect the current tool or CLI contract, and use the least-privileged read-only route unless the user explicitly authorized a bounded mutation.
- Read [references/database-design-guide.md](references/database-design-guide.md) as the design framework. Read [references/identity-auth-and-oauth.md](references/identity-auth-and-oauth.md) when users, credentials, sessions, API keys, organizations, authorization, OAuth, or OIDC are in scope. Read [references/runtime-performance-and-storage.md](references/runtime-performance-and-storage.md) when performance, capacity, plans, replication/sync, JSON, blobs, search, cache, or analytics placement matters. Read [references/neon-turso-operating-notes.md](references/neon-turso-operating-notes.md) when Neon, Turso, PostgreSQL, SQLite, or libSQL is in scope. Treat code from a comparable existing system as evidence of decisions, strengths, defects, and unresolved risks; never inherit a pattern merely because an existing product uses it.

## Workflow

### Step 1. Classify the outcome and authority

Classify the request as `DESIGN`, `AUDIT`, `INCIDENT`, `MIGRATION_PLAN`, `MAINTENANCE_PLAN`, or `AUTHORIZED_CHANGE`, allowing more than one only when the user actually requested a combined outcome. Record the target repository or service, intended environment, engines/providers, audience, requested artifact, and strongest allowed terminal state. Default to read-only for every mode except an explicit `AUTHORIZED_CHANGE`; even then, separate source edits, test-database execution, provider control-plane changes, and production data/DDL authority. Stop before a live call when the exact database, branch, role, or environment cannot be proved.

### Step 2. Inventory the operating surface

Read repository instructions first, then locate schema definitions, ordered migrations and rollbacks, connection factories, query/repository code, transaction helpers, background jobs, cleanup and erasure code, fixtures, database tests, deployment configuration, and provider bindings. The helper [scripts/inventory_database_surface.py](scripts/inventory_database_surface.py) creates a mechanical path-and-line inventory of the scoped repository. Running it needs `python3` switched on for the site tools and a project to run in: copy it into the project that holds the repository, run it there through `site_command`, and keep that copy out of every commit. Use its output as discovery evidence, not a quality verdict. Exclude dependencies, archives, secrets, generated builds, and unrelated databases. When it cannot be run or cannot read the target, read the script for its categories, reproduce them by reading and searching the files yourself, and report the fallback.

Build a source-authority map naming, for each database, the schema source of truth, runtime client, migration executor, deployment owner, identity/tenant boundary, backup/restore owner, and evidence needed to claim live parity. Conflicting schema sources are a finding to reconcile, not permission to pick whichever looks newest.

### Step 3. Reconstruct behavior and invariants

Trace representative writes and reads from entrypoint through authentication, validation, authorization, SQL/ORM execution, durable receipt, retry, and cleanup. Model the important nouns, relationships, states, state transitions, money or quantity units, clocks, external identities, and deletion obligations. When identity exists, separate stable principals, login/provider identities, credentials, sessions, grants, tenant memberships, and security events instead of treating one user or token table as the security model. For each invariant, say whether it is currently enforced by a type, parser, database constraint, unique index, transaction, lock, idempotency receipt, job claim, or convention only. Preserve observed facts, reasonable inferences, and unresolved questions separately.

Proceed when the design can explain what must never become false and which actor owns each change. If key write paths or authoritative migrations remain unavailable, produce a bounded partial audit rather than inventing a complete model.

### Step 4. Characterize workload and choose boundaries

Describe read/write ratio, peak and burst concurrency, transaction size, query/result shape, latency sensitivity, offline/edge needs, serverless connection shape, analytical scans, working set, retention volume, tenant count, geographic behavior, acknowledged-durability point, consistency/freshness needs, RPO, and RTO. Use the decision framework in the guide to assess PostgreSQL/Neon versus the exact SQLite/libSQL/Turso engine and access mode. Treat a multi-database design as a distributed system: declare the system of record for each fact, propagation direction, allowable staleness, reconciliation method, failure behavior, and whether a cross-database operation can ever be called atomic.

Do not recommend a split merely because data has a different feature name. Split only across a stable ownership, scaling, security, availability, lifecycle, or workload boundary whose benefit exceeds duplicated migrations, monitoring, reconciliation, credentials, and incident surfaces.

### Step 5. Design the logical model

Separate conceptual, logical, and physical design. First model entities, facts, events, relationships, ownership, and lifecycle; then resolve stable identity, candidate and surrogate keys, cardinality, optionality, history/effective time, normalization, and derived projections; only then choose engine types, indexes, partitions, and storage representation. Normalize facts that change independently; denormalize only for a measured read path with a named refresh/reconciliation owner.

Classify data placement using [references/runtime-performance-and-storage.md](references/runtime-performance-and-storage.md): typed relational columns for constrained and queried facts; bounded versioned JSON for genuinely variable documents; object storage plus relational metadata for large artifacts; and search, cache, or analytics as derived projections with freshness, rebuild, deletion, and reconciliation. Do not use JSON or a second store to escape relationships, constraints, tenant keys, or lifecycle ownership.

Apply the naming and type conventions in the guide consistently with the repository's established dialect. State meanings for `NULL`, empty, zero, unknown, pending, failed, deleted, and expired. Do not let one status column encode unrelated state machines, and do not store money, durations, or quantities without an explicit unit.

### Step 6. Design integrity, tenancy, and security

Specify primary keys, business uniqueness, foreign keys, `NOT NULL`, `CHECK`, and referential actions from the invariant map. For soft-deleted rows, decide whether uniqueness applies across all history or only active rows and encode that decision with a supported partial/filter mechanism where applicable. Index referencing foreign keys when their delete/update paths or joins require it; do not assume the database creates those indexes automatically.

For multi-tenant data, make tenant ownership explicit in schema, query predicates, unique constraints, caches, jobs, and object-storage keys. Decide whether application scoping is sufficient or PostgreSQL row-level security is warranted; if RLS is used, test both allowed and denied paths with the actual runtime role and ensure owners or privileged roles do not silently bypass policy. Hash or encrypt sensitive values according to their lookup/use needs, minimize replication of provider payloads, and keep secrets outside rows, logs, fixtures, and reports.

When identity or delegated access exists, use [references/identity-auth-and-oauth.md](references/identity-auth-and-oauth.md) to model principals separately from external identities, contact points, credentials, sessions, organizations/memberships, OAuth clients and grants, authorization codes, access-token references, refresh-token families, revocation, recovery challenges, API keys, and security events. Store verification digests rather than raw bearer secrets when plaintext is unnecessary. Make one-time consume, session/key rotation, authorization-code exchange, refresh rotation/reuse detection, invitation acceptance, account merge, suspension, and erasure atomic or durably reconcilable.

Save an invariant register in the report with columns for invariant, owning table or relation, enforcement layer, tenant boundary, violating example, verification evidence, and unresolved gap. That register is the receipt for this step; prose assurances alone are insufficient.

### Step 7. Design queries and indexes together

Match the optimization to its mechanism: connection pooling reuses established connections and bounds database admission; batching reduces round trips; query/index changes reduce execution work. Read the pooling section of [references/runtime-performance-and-storage.md](references/runtime-performance-and-storage.md) when connection churn or pool saturation is in scope. Verify the selected driver/pooler's exhaustion, transaction and session behavior; a larger pool is not automatically faster, and local SQLite does not incur PostgreSQL's network/authentication/backend setup path.

List the important query shapes with frequency/concurrency, equality filters, ranges, joins, ordering, limits, selected columns/bytes, expected cardinality, and consistency route. Follow the request path in [references/runtime-performance-and-storage.md](references/runtime-performance-and-storage.md) so pool/admission wait, parse/plan, locks, execution, cache/I/O, result transfer, and application processing remain distinct. Look for N+1 round trips, unbounded results, broad projections, offset pagination, chatty writes, and missed bulk paths before adding infrastructure. For growing collections, record the representation required by the caller, maximum rows and encoded bytes per result, maximum individual value, deterministic continuation and consistency semantics, and explicit overflow behavior. A row limit alone is insufficient for variable-size content; do not fetch full bodies to derive metadata or relationships on every interactive read.

When repeated connection opening is suspected, use that reference's opening-cost comparison before proposing a pool or framework. Separate handle creation/configuration, migration checks, hidden upkeep, contention, and retained-connection query cost. Stop if absolute savings at the observed opening frequency are negligible or within measurement variation. If separating startup initialization from runtime use, read the connection-lifecycle guidance in [references/neon-turso-operating-notes.md](references/neon-turso-operating-notes.md); preserve per-connection settings, upkeep and recovery ownership, and reject missing/unready stores through the runtime-only path.

Design the smallest indexes that serve verified hot paths and integrity requirements, accounting for composite prefixes, partial predicates, sort order, covering/expression opportunities, write amplification, and engine support. Require representative `EXPLAIN` evidence before claiming improvement; use executing analysis only on an authorized safe target. Compare estimated and actual rows, verify PostgreSQL `ANALYZE`/extended-statistics needs or SQLite `PRAGMA optimize`, and record before/after latency, rows, bytes, waits, correctness, and write cost.

### Step 8. Design transactions and concurrency

For every multi-step mutation, draw the read/check/write/receipt sequence and identify the race window. Prefer a single conditional statement or database-enforced uniqueness when possible; otherwise define the transaction boundary, isolation need, lock order, retryable errors, and idempotency contract. An idempotency key must have a scope, canonical request fingerprint, unique constraint, stored terminal receipt, replay behavior, mismatch behavior, and retention period.

Keep transactions short and free of slow network calls. On PostgreSQL, use row locks, advisory locks, stronger isolation, or `SKIP LOCKED` only for a named contention model. For SQLite/libSQL/Turso, first prove whether the code uses ordinary SQLite, legacy remote libSQL, legacy Embedded Replicas, current Turso Database, Turso Sync, or a current remote/serverless SDK. Apply ordinary SQLite's one-writer/busy guidance only to modes where it is true; for current Turso MVCC or Sync, test the selected SDK's concurrent-write and conflict behavior, including last-push-wins where documented. A caller-side timeout does not cancel an in-flight write unless the driver/provider proves cancellation, so reconcile uncertain outcomes by durable operation identity before retry.

### Step 9. Design durable asynchronous work

Model jobs, webhooks, schedulers, and external effects with explicit states, attempt counts, leases or claim tokens, next-attempt time, terminal receipts, and stale-claim recovery. Use an outbox/inbox or equivalent durable handoff when a database commit and external action must be coordinated. Make delivery at-least-once behavior harmless through idempotent consumers and payload-bound receipts; never represent “request timed out” as “nothing committed.” Separate concurrency admission, work claiming, settlement, and cleanup so each can be reconciled independently.

### Step 10. Design lifecycle, cleanup, and erasure

Classify each table or data family as authoritative current state, immutable ledger, mutable operational state, derived projection, ephemeral job data, telemetry, artifact metadata, or legal/audit record. Assign retention start event, duration, terminal-state predicate, deletion/anonymization method, batch size, scheduling owner, indexes supporting the sweep, failure receipt, and recovery behavior. Treat retention as part of schema design, not a later cron detail.

Use bounded, resumable cleanup that cannot monopolize the writer or delete active work. Distinguish logical deletion, archival, physical erasure, object cleanup, and storage-space reclamation. Verify downstream blobs, replicas, search indexes, analytics projections, and legal holds separately. Do not run `VACUUM FULL`, SQLite `VACUUM`, mass deletes, restore, branch reset, or destructive provider operations merely because a report recommends them.

### Step 11. Design migrations and compatibility

Identify the authoritative migration format and executor. Prefer forward-compatible expand/backfill/switch/contract changes for live systems: add nullable or default-safe structures, deploy dual-compatible code, backfill in bounded resumable batches, validate, switch reads/writes, then remove old structures in a later change. Estimate table scans, rewrites, lock modes, transaction duration, connection route, and rollback feasibility for each operation.

For Neon/PostgreSQL, use the repository's direct unpooled DDL route when required and test on an isolated branch or approved non-production database with schema diff and representative data. For SQLite and legacy libSQL, account for supported `ALTER TABLE` behavior, writer blocking, and client-version compatibility. For current Turso Database and Sync, verify schema synchronization and mixed-client behavior instead of assuming ordinary SQLite deployment semantics. A rollback file is not proof of reversibility when data has been transformed or discarded; define restore and roll-forward options.

### Step 12. Design maintenance, observability, and recovery

Specify service-level signals for connection creation/use/acquisition waits, normalized query latency, estimate error and plan drift, rows scanned/returned/changed, result bytes, lock waits/busy errors, transaction retries, cache behavior and temporary spill, table/index/large-value size, dead tuples or freelist/WAL/checkpoint growth, statistics/vacuum age, cleanup lag, job backlog, replication/sync freshness and conflicts, migration version, and backup age. Set thresholds from workload and recovery objectives, not folklore. Include provider cost/capacity such as compute wake/cold latency, working-set fit, pooled versus direct connections, network transfer, rows read/written, storage, and branch/replica sprawl. Use safe normalized operation identities; do not capture secret parameters or sensitive query text in logs/traces.

Define backup ownership, retention, encryption, restore target, recovery point objective, recovery time objective, and a restore drill. Provider backup existence is not restore proof. Require a periodic restore into an isolated target, integrity checks, application smoke tests, exact cutover/rollback instructions, and cleanup of temporary recovery resources.

Acquire current evidence through the repository's read-only health script or observability client first; when live access is authorized, use `psql` and PostgreSQL catalog/statistics views, `sqlite3` and bounded `PRAGMA` reads, or the Neon/Turso provider console or API appropriate to the proved target. Save a redacted maintenance-and-recovery evidence table naming the source, observation time, environment, measured signal, threshold or objective, and last restore-drill receipt; label every unavailable signal rather than guessing it.

### Step 13. Research unresolved current behavior

When design depends on provider limits, supported SQL, pooling behavior, migration features, backup retention, pricing, or recently changed tooling, verify current official Neon, Turso, PostgreSQL, SQLite, ORM, and driver documentation. For public documentation, use your search tools to discover official pages and your page-reading tools to read them; read the tool's own description immediately before use and freeze a bounded URL set first. A read-only fan-out may include at most eight independent URLs with concurrency capped at four, input-ordered aggregation, per-URL success/failure evidence, and no automatic query substitution. If a page cannot be read or comes back incomplete, stop or label the source gap when nothing yields attributable primary-source evidence.

Do not hard-code plan limits or preview features into the design without an `as of` date. Separate SQL-engine guarantees from provider behavior and local application conventions.

### Step 14. Produce the design or audit report

Copy [assets/database-design-report-template.md](assets/database-design-report-template.md) and fill only sections supported by the run. Lead with the recommendation and risk posture, then include the system/data boundary map, invariant register, logical model, query/index matrix, transaction/race analysis, lifecycle matrix, migration strategy, operational plan, verification evidence, unresolved decisions, and phased recommendations. Tie every finding to a code path, schema object, query plan, test, runtime observation, or primary source. Rank actions by integrity and recoverability before performance polish.

For `AUDIT` or `INCIDENT`, do not silently turn recommendations into edits. For `DESIGN`, provide alternatives and decision drivers without pretending forecasted scale is measured. For `AUTHORIZED_CHANGE`, freeze the accepted design and exact mutation scope before editing source or touching a database.

### Step 15. Apply only an authorized bounded change

Skip this step unless the user explicitly authorized implementation or database mutation. Preserve unrelated dirty work, follow repository-specific migration and decision-record conventions, and use the narrowest existing script, migration runner, CLI, or provider tool. Before an MCP or provider call, inspect its current schema and record the exact target identity, required field sources, action/cost boundary, expected operation receipt, and safe recovery path. Never parallelize schema or data mutations unless the provider guarantees independent idempotent writes and the design names the reconciliation boundary.

Use a non-production branch/database first where possible. Preserve before-state counts or hashes, migration output, affected-row counts, error codes, and after-state queries without capturing secrets or personal data. An ambiguous timeout or disconnected client yields `outcome_unknown`; reconcile the migration/version/idempotency receipt before any retry.

### Step 16. Verify the strongest claimed state

Cold-read the result against [references/database-design-guide.md](references/database-design-guide.md). Trace one happy-path mutation, one concurrent/retried mutation, one cleanup or erasure path, one migration failure or rollback path, and one database/provider outage path. When identity exists, also trace credential/session rotation or revocation, one-time challenge/code replay, cross-tenant denial, and account lifecycle propagation. For source changes, run schema/type checks and focused unit/integration tests. For a test database, branch, or exact Turso mode, verify constraints, isolation, duplicate/replay/conflict behavior, representative plans and statistics, migration apply/readback, and cleanup using synthetic identities with guaranteed teardown.

Label the terminal state precisely: `designed`, `source-audited`, `fixture-tested`, `test-database-proven`, `migration-applied`, or `production-verified`. A generated diagram, passing linter, successful migration command, provider operation acceptance, and healthy application readback are separate claims.

For connection-lifecycle changes, verify fresh/older/current stores, multiple database paths, failed initialization and restart, overlapping connections, and missing/unready runtime stores. Prove the runtime route skips initialization with a test that would fail if initialization ran, then exercise an actual changed worker/caller and read back jobs/history and uncertain effects. Direct factory tests alone do not prove worker routing; isolated opening-cost results do not prove installed or production request latency.

## Final Verification

- For collection reads, verify the declared row/byte budgets, a single oversized record, exact continuation/completeness under the declared consistency model, and tenant scope using the boundary cases in the runtime reference. Hand downstream buffering and rendering proof to Systems Design; do not claim end-to-end safety from a paginated query.

- Confirm the report names the system of record for every important fact and does not imply cross-database atomicity without a real protocol.
- Confirm each critical invariant has an enforcement owner, every retryable mutation has an idempotency/reconciliation boundary, and every retained data family has an explicit lifecycle.
- Confirm identity systems separate principals, credentials, sessions, authorization, and tenant isolation; OAuth/OIDC designs bind grants/codes/tokens to subject, client, audience, scope, lifecycle, and atomic replay protection without retaining unnecessary bearer secrets.
- Confirm PostgreSQL/Neon and SQLite/libSQL/Turso guidance is dialect-appropriate and current provider claims carry primary-source evidence and an `as of` date.
- Confirm performance claims identify the measured request stage, representative plan/statistics evidence, result size, concurrency state, correctness, and write/storage cost rather than treating indexes as universal remedies.
- Confirm schema sources, migrations, runtime clients, and live state are not called equivalent without parity evidence.
- Confirm no credentials, connection strings, private row data, or production identifiers entered the report, fixtures, or logs.

## Report Format or Wrap-Up

Lead with the mode, direct database recommendation or conclusion, target scope, and strongest proven state. Report the databases and authorities inspected; key invariants and failure modes; selected engine and boundary decisions; schema, query/index, concurrency, lifecycle, migration, security, observability, and recovery recommendations; files or database objects changed only when authorized; validation commands and receipts; unresolved questions and production risks; and the next safe action. Distinguish observed fact, inference, proposal, local proof, provider acceptance, and live application proof.
