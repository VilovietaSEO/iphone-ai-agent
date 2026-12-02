# Neon and Turso operating notes

Read this reference when the selected engine or provider includes Neon/PostgreSQL, Turso/libSQL, or SQLite. Verify current provider behavior from official documentation before relying on limits, plan features, preview status, defaults, or recovery windows. The links below were checked on 2026-09-08; they are starting points, not permanent contracts.

## Keep four layers separate

1. **SQL-engine semantics**: PostgreSQL or SQLite behavior such as constraints, transaction isolation, locking, vacuuming, and query planning.
2. **Driver semantics**: pooling, prepared statements, timeout/cancellation behavior, transaction APIs, retries, and result types.
3. **Access/topology semantics**: direct or pooled; embedded or remote; primary, replica, or independently writable sync client.
4. **Provider semantics**: Neon branches and scale-to-zero; Turso Cloud transport, synchronization, PITR, plan limits, and managed features.

A provider-compatible SQL statement can still fail because the driver uses a transaction pooler, a timeout does not cancel the server operation, a feature is deprecated, or a plan omits the control-plane capability.

## Neon/PostgreSQL

### Runtime and DDL connections

Use a pooled runtime connection for bursty serverless application traffic when the driver and query behavior are compatible. Use a direct connection for migrations, `pg_dump`, and session-dependent administration unless the current tool explicitly supports transaction pooling. Neon uses PgBouncer transaction pooling; session state does not persist across transactions, so session-level `SET`, `LISTEN`, session advisory locks, and other connection-bound behavior need a direct route or a compatible design.

Do not equate “10,000 client connections” with 10,000 simultaneous active queries. The pool fronts a smaller number of PostgreSQL server connections; waiting time and the compute's actual connection capacity still matter. Size application pools across all serverless instances, workers, previews, and operator tools rather than configuring each process as if it were alone.

Primary source: [Neon connection pooling](https://neon.com/docs/connect/connection-pooling).

### Autoscaling and scale to zero

Treat cold activation latency, working-set cache, and connection ceilings as part of the workload model. A low minimum compute that cannot hold the working set may scale eventually while still producing poor initial latency. Scale-to-zero saves compute but adds activation latency; choose it from traffic and SLO evidence rather than enabling or disabling it by habit.

Primary source: [Neon compute management](https://neon.com/docs/manage/endpoints/).

### Branches are environments, not migrations

Use Neon branches to isolate development, previews, migration rehearsals, query tuning, and recovery inspection. Every branch has its own connection identity. Branch creation does not replace ordered migration files, compatibility planning, production apply receipts, or post-migration application proof. Give temporary branches an owner and expiry/cleanup policy. Use schema-only or anonymized data when production rows would expose sensitive information.

Compare intended and actual schema before promotion, and retain the schema diff receipt. A branch that passed a migration proves the migration on that branch and data shape; it does not prove production execution or application compatibility under production traffic.

Primary sources: [Neon branching](https://neon.com/docs/guides/branching-intro), [Neon schema diff](https://neon.com/docs/guides/schema-diff), and [Neon branching workflow primer](https://neon.com/docs/get-started-with-neon/workflow-primer).

### PostgreSQL transactions

`READ COMMITTED` is adequate for many row-local updates when conditional writes or row locks protect invariants. Use `SELECT ... FOR UPDATE` when a read-modify-write must serialize around particular rows, with a consistent lock order across code paths. Use `SKIP LOCKED` for competing job consumers only when skipped rows will remain visible to later claims. Use stronger isolation for true multi-row predicate invariants, and retry the whole transaction on serialization failure.

Never hold a transaction open across model calls, HTTP calls, browser work, or user interaction. Bound retry count and use jitter; a deadlock or serialization retry repeats the complete transaction function, not the last statement.

Primary sources: [PostgreSQL transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html) and [PostgreSQL explicit locking](https://www.postgresql.org/docs/current/explicit-locking.html).

### Constraints and tenant integrity

Use `NOT NULL`, `CHECK`, `UNIQUE`, foreign keys, and exclusion constraints for durable facts. Remember that PostgreSQL `CHECK` passes on `NULL` unless a separate null prohibition exists; cross-row rules belong in unique/exclusion constraints, foreign keys, transactions, or carefully governed triggers. A foreign key does not automatically create an index on the referencing columns. Choose `CASCADE`, `RESTRICT`, `SET NULL`, or `SET DEFAULT` from ownership and history semantics, not convenience.

When uniqueness should apply only to live rows, a partial unique index can encode `WHERE deleted_at IS NULL`. Include the tenant identity in business uniqueness when the same natural key may exist in different tenants.

Primary source: [PostgreSQL constraints](https://www.postgresql.org/docs/current/ddl-constraints.html).

### Indexes and plans

Default B-tree indexes fit equality, range, and ordering workloads; GIN, GiST, BRIN, hash, expression, partial, and covering indexes require a matching operator/query shape. Composite order begins with selective equality and join predicates, then range/order columns, but validate against the real queries and distribution. Do not create every plausible index: each index consumes storage and adds work to inserts, updates, deletes, vacuum, and migrations.

Use `EXPLAIN` for plan inspection and safe `EXPLAIN (ANALYZE, BUFFERS)` only on authorized representative execution. Compare estimated versus actual rows, loops, heap fetches, buffer use, sorts/spills, and time. Large estimate errors require a statistics investigation: verify `ANALYZE` freshness and consider extended statistics for correlated predicates. Inspect aggregate index usage before removing an index; low use may be correct for integrity, rare incidents, or monthly maintenance.

Primary sources: [Using EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html), [Planner statistics](https://www.postgresql.org/docs/current/planner-stats.html), [`ANALYZE`](https://www.postgresql.org/docs/current/sql-analyze.html), and [Examining index usage](https://www.postgresql.org/docs/current/indexes-examine.html).

### Vacuum, bloat, and retention

PostgreSQL MVCC leaves dead tuples after updates and deletes. Autovacuum is correctness and performance infrastructure: it reclaims reusable space, updates planner statistics, maintains the visibility map, and prevents transaction-ID wraparound. Monitor tables with high churn or long transactions; tune per-table thresholds when defaults lag workload. Prefer ordinary vacuum and root-cause analysis; `VACUUM FULL` rewrites and takes an exclusive lock, so it requires an explicit maintenance plan.

Large retention deletes can generate heavy WAL, dead tuples, replica lag, and index churn. Use bounded batches or time partitioning when volume and query behavior justify it. Partitioning is operational complexity: primary/unique constraints must include partition keys, global uniqueness is limited, and attach/detach/index operations have lock implications.

Primary sources: [PostgreSQL routine vacuuming](https://www.postgresql.org/docs/current/routine-vacuuming.html) and [PostgreSQL partitioning](https://www.postgresql.org/docs/current/ddl-partitioning.html).

### RLS and least privilege

RLS can enforce tenant boundaries below application code, but it is not self-proving. Define policies for every operation, understand table-owner and privileged-role bypass, and exercise denied paths. Neon Data API and Neon RLS/JWT integrations are separate provider routes; confirm which one is active before writing policy assumptions.

Primary source: [Row-Level Security with Neon](https://neon.com/docs/guides/row-level-security).

### Recovery

Neon history, branches, snapshots, and point-in-time mechanisms can support recovery, but available windows and feature status vary by plan and date. A restore may create a new branch or change branch identity even when the connection string is preserved. Poll provider operations to completion, retrieve the resulting branch identity, verify data and application behavior, then clean up orphaned/temporary resources only after acceptance.

Primary sources: [Neon branching and recovery overview](https://neon.com/docs/guides/branching-intro) and [Neon database versioning with snapshots](https://neon.com/docs/ai/ai-database-versioning).

## Turso, libSQL, and SQLite

### Resolve the actual engine and access mode first

Do not apply one concurrency or consistency rule to everything named Turso, libSQL, or SQLite. Inspect dependency/package names and versions, connection construction, local path, remote URL, sync calls, deployment runtime, and current provider documentation. Record one of these modes or an evidenced current equivalent:

| Mode | Location and write path | Concurrency and consistency consequence |
|---|---|---|
| Ordinary SQLite file | SQLite in process; writes to one local file | Multiple readers and one simultaneous writer; short transactions and busy handling matter |
| Legacy libSQL remote client | Network client; service executes writes remotely | Remote latency and transaction boundaries; do not infer local SQLite behavior from the API shape |
| Legacy Embedded Replica | Reads local; writes go to remote primary | Not local/offline writes; define synchronization and read-your-writes behavior |
| Current Turso Database embedded | Rewritten Turso engine in process; writes local | Current SDK docs state MVCC concurrent writes; validate the selected SDK/version rather than importing SQLite's one-writer rule |
| Turso Sync | Current engine reads/writes locally; explicit `push()` and `pull()` to cloud | Offline capable; current conflicts resolve last-push-wins, which may be insufficient for business invariants |
| Current remote/serverless SDK | Queries execute over the wire | Capability can differ from embedded engine; verify current concurrent-write, transaction, and retry behavior |

Current TypeScript documentation identifies `@tursodatabase/database`, `@tursodatabase/sync`, and `@tursodatabase/serverless` as current packages and `@libsql/client` as the legacy/ORM-compatible path. Other language SDKs have their own matrices. Never infer mode only from a `.db` suffix or `libsql://` URL.

Primary sources: [Turso SDK introduction](https://docs.turso.tech/sdk/introduction) and [Turso TypeScript SDK reference](https://docs.turso.tech/sdk/ts/reference).

### Ordinary SQLite and legacy libSQL writer behavior

Ordinary SQLite can serve many concurrent readers but only one writer at a time. Design for short transactions, bounded write batches, low round trips, and one defined retry/admission owner. Increasing client concurrency can worsen contention; it is not equivalent to write parallelism.

Use a short implicit batch when a fixed group of statements must succeed or roll back together. Use an interactive transaction only when later statements truly depend on earlier results, and keep it free of remote calls. Choose immediate/write mode when acquiring the writer up front is preferable to failing during a deferred read-to-write upgrade. For a legacy remote libSQL route, confirm which transaction and batching guarantees the selected SDK and service actually expose.

Primary source: [SQLite transactions](https://www.sqlite.org/lang_transaction.html).

### Current Turso Database concurrent writes

The rewritten embedded Turso Database engine is not ordinary SQLite internally even though it targets SQLite compatibility. Current SDK documentation states that the embedded engine and Sync path support concurrent writes with MVCC, while legacy libSQL does not and current remote/serverless support can differ. Design and test conflicts using the exact current package, engine version, deployment, and transaction API.

Concurrent-write capability does not remove business conflicts. Conditional updates, uniqueness, transaction boundaries, idempotency, and retry policy still protect invariants. Treat preview or experimental transaction modes and type features as dated provider behavior and verify them before reliance.

### Turso Sync local-first behavior

Turso Sync performs reads and writes against a local database and synchronizes through explicit `push()` and `pull()` calls. Define bootstrap behavior, offline acceptance, push/pull ownership and schedule, checkpoint policy, revision/freshness signals, network failure behavior, and whether external effects may occur before synchronization.

Current conflict resolution is last-push-wins. During pull, documented behavior rolls local state back to the last synchronized point, applies remote changes, and atomically replays unpushed local changes. Last-push-wins is a transport conflict policy, not a domain merge policy. For balances, permissions, inventory, one-time credentials, ordered workflows, or other lost-update-sensitive data, add version/ownership checks or choose a single-authority write path whose correctness can be proved.

Primary sources: [Turso Sync usage](https://docs.turso.tech/sync/usage), [Turso Sync conflict resolution](https://docs.turso.tech/sync/conflict-resolution), and [Turso partial sync](https://docs.turso.tech/sync/partial).

### WAL, checkpoints, and busy behavior

For ordinary local SQLite, WAL lets readers and the writer proceed concurrently, but still permits only one writer. Long read transactions can prevent checkpoint completion and allow the WAL to grow. Checkpoint policy, `busy_timeout`, transaction duration, filesystem placement, and clean connection closure are operating decisions. WAL requires shared memory on one host and is not appropriate on a network filesystem.

`SQLITE_BUSY` or an interactive-transaction timeout is a contention signal. Diagnose the holder, transaction duration, retry ownership, and write amplification before increasing timeouts. A nonzero busy timeout can absorb short contention, but long waits hide an overloaded write path. Turso Sync has a distinct checkpoint that bounds its local WAL while preserving sync state; use the selected SDK's current contract.

Primary sources: [SQLite write-ahead logging](https://www.sqlite.org/wal.html), [SQLite transactions](https://www.sqlite.org/lang_transaction.html), and [Turso Sync usage](https://docs.turso.tech/sync/usage).

### Foreign keys, type discipline, and planner statistics

SQLite foreign-key enforcement may need to be enabled on every connection; verify `PRAGMA foreign_keys` rather than assuming a default. Index child foreign-key columns for efficient parent deletes/updates. Because SQLite uses dynamic typing, use `STRICT` tables when compatible, `CHECK` constraints, canonical encodings, and parser validation for timestamps, booleans, enums, and money.

Store UTC timestamps in one sortable representation across a table—ISO 8601 text or integer epoch—with conversions at boundaries. Do not mix formats and then compare lexically. Use integer minor units for money and explicit integer units for duration/quantity.

After schema or index changes, and periodically for long-lived connections, follow current `PRAGMA optimize` guidance so query-planner statistics remain useful. Inspect plans with `EXPLAIN QUERY PLAN`; do not parse its human-oriented output as a stable application contract.

Primary sources: [SQLite foreign keys](https://www.sqlite.org/foreignkeys.html), [SQLite STRICT tables](https://www.sqlite.org/stricttables.html), [SQLite ANALYZE and PRAGMA optimize](https://www.sqlite.org/lang_analyze.html), and [SQLite EXPLAIN QUERY PLAN](https://sqlite.org/eqp.html).

### Migrations

Use an ordered migration ledger and verify the complete expected schema, not only the latest version marker. Prefer additive changes, create-copy-swap patterns where `ALTER TABLE` is limited, and application versions that tolerate old and new schemas during rollout. For current Turso Database and Sync, verify schema synchronization and mixed-client compatibility rather than assuming ordinary SQLite deployment behavior. Managed features change; verify the current recommended route instead of copying an older guide.

Avoid running large schema work alongside write-heavy jobs. Measure lock time, conflict behavior, sync effects, and backlog. A startup migration can cause every serverless instance to race on DDL unless one migration owner and a lock/receipt are defined.

### Local SQLite initialization versus runtime connections

Apply this pattern only after proving ordinary local SQLite and a worthwhile repeated-opening cost; remote libSQL and Turso modes need their own SDK contract. Separate four responsibilities: per-connection configuration, full store initialization/migrations, ongoing upkeep, and exclusive recovery. Opening another connection does not grant recovery ownership.

Keep the authoritative ordered migration runner at startup, before dependent workers. Preserve standalone initialization callers. A runtime-only connector should open the existing target without CREATE, apply required connection-local settings (including foreign keys and busy handling), and retain file-permission protections. If writes are required, verify actual writable mode rather than assuming the read/write open flag guarantees it. SQLite's C API documents a possible read-only fallback; inspect the selected driver's behavior.

Classify settings by scope. WAL mode persists in the database; a design may let startup activate it and ordinary connections verify the expected mode rather than repeatedly renegotiate it. Foreign-key enforcement and busy handling must be configured for each connection according to the actual driver. This is an application lifecycle choice, not a SQLite requirement that initialization can occur only once.

Check readiness against the actual opened store using the existing migration authority. A bounded expected-version check can guard a post-startup route; it does not validate every migration or establish structural parity. Do not create a second readiness ledger or use an unqualified process-global once flag as proof: two paths, replacement/missing files, failed initialization and restart can invalidate that assumption. Runtime missing/unready errors should remain errors rather than silently creating or migrating a store. An unexpectedly replaced store needs initialization/identity validation through its owner.

Inventory hidden upkeep before splitting the API. Retain its calls and semantics in a bounded opening optimization unless separately authorized to change its owner/cadence. Expiring approvals, restoring waiting work and deleting orphan artifacts are behavior, not schema checks. Preserve the existing recovery lock/custody and retry rules; ordinary workers must not gain takeover or replay authority.

Verify with real disposable files and actual owners: fresh, older and current schemas; two independent paths; failed initialization/restart; overlapping connections; no creation or migration of missing/unready runtime stores; required settings; and retained upkeep/recovery boundaries. Include a discriminating test (for example, an isolated fixture trigger that rejects an initializer write while allowing the runtime connector) so a test cannot pass when both APIs still initialize. Also exercise a changed worker and read back durable jobs/history and uncertain effects. Design assessments are not passed tests.

Engine mechanics checked 2026-10-26: [SQLite open flags and read-only fallback](https://www.sqlite.org/c3ref/open.html), [per-connection foreign keys](https://www.sqlite.org/foreignkeys.html), [persistent WAL mode](https://www.sqlite.org/wal.html#persistence_of_wal_mode), and [busy timeout](https://www.sqlite.org/c3ref/busy_timeout.html). The lifecycle split above is application design guidance, not a provider performance guarantee.

### Retention and space reclamation

Delete expired rows in indexed, bounded batches and observe writer latency. Deleted SQLite pages normally become reusable rather than immediately shrinking the file. `VACUUM` rebuilds the database, can require substantial additional disk, fails around active locks/transactions, and can change rowids for tables without explicit integer primary keys. `auto_vacuum` has creation/configuration constraints and fragmentation tradeoffs. Treat space reclamation separately from logical retention.

Primary source: [SQLite VACUUM](https://sqlite.org/lang_vacuum.html).

### Replicas, sync, and consistency

Legacy Embedded Replicas read locally while writes go to the remote primary. They are now documented as a legacy feature; new sync designs should evaluate the current Turso Sync path. State when replication or synchronization occurs and how read-your-writes is achieved. Never assume two clients share the same freshness point.

Turso Sync differs: each client can write locally, then push and pull. Record which client or business boundary owns a row, what happens when two clients update it, how last-push-wins affects invariants, and how irreversible external effects reconcile. Test offline edits, concurrent pushes, pull with unpushed local changes, client crash, and replay.

Primary source: [Turso Embedded Replicas](https://docs.turso.tech/features/embedded-replicas/introduction).

### Recovery

Turso PITR creates a new database rather than overwriting the existing one. The application needs a new connection target/token, verification, cutover, and eventual cleanup of the old database. Current recovery windows are plan-dependent; verify them before relying on a stated RPO.

Primary source: [Turso point-in-time recovery](https://docs.turso.tech/features/point-in-time-recovery).

## Portable SQL and deliberate dialect use

Portable concepts include tables, primary keys, foreign keys, nullability, transactions, basic indexes, and parameterized statements. Important differences include generated IDs, timestamp types, booleans, JSON operators, partial/expression indexes, deferrable constraints, exclusion constraints, `RETURNING`, `ALTER TABLE`, transaction isolation, row locks, `SKIP LOCKED`, RLS, partitioning, vacuum behavior, and upsert syntax/semantics.

Do not force lowest-common-denominator SQL when a provider-specific feature materially enforces correctness or operability. Isolate dialect-specific DDL and query helpers, document the dependency, and test it on the selected engine. Conversely, do not paste PostgreSQL locking or type assumptions into SQLite/libSQL code.
