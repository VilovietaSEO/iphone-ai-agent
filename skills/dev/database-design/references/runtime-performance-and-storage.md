# Database runtime, performance, and data placement

Read this reference when diagnosing speed, capacity, query plans, connection pressure, lock contention, storage growth, replication/sync, or when choosing between relational columns, JSON, large values, object storage, search, cache, and analytical projections.

## Follow the complete request path

Database latency is the sum of several stages. Diagnose them separately:

```text
caller -> DNS/TLS/connect or pool wait -> admission -> parse/bind
       -> rewrite -> plan -> execute -> lock/I/O/cache -> result transfer
       -> decode/serialize -> downstream application work
```

Do not call a request “a slow query” until evidence identifies the stage. An index cannot repair pool starvation, cold compute, N+1 round trips, a lock holder, oversized results, client serialization, or remote sync behavior.

## Logical DBMS components

### Connection, protocol, and admission

The database accepts and authenticates sessions, receives statements and bound values, and admits work to finite server resources. Connection pools reduce setup/backend cost and apply admission pressure; they do not create CPU, I/O, memory, or write concurrency.

Budget connections across application instances, serverless concurrency, workers, schedulers, previews, migrations, administration, failover headroom, and provider limits. Observe connection creation, acquisition wait, active versus idle connections, queue depth, timeout class, and transaction duration separately.

### What connection pooling optimizes

A pool retains established connections for reuse. In a typical application pool, work checks out a connection, executes its query or transaction, and releases the connection back to the pool rather than closing it. Reuse amortizes connection setup. For networked PostgreSQL this can include network establishment, optional TLS, authentication, session configuration and creation of a PostgreSQL backend process. Determine the actual transport and pool topology before assigning costs; do not turn illustrative handshake timings into a universal latency claim.

A bounded pool also limits the number of database connections it opens. At capacity, borrowers may queue, time out or be rejected according to the implementation and configuration. This provides admission control only within that pool's scope; request queues still need bounds, deadlines and overload behavior. Count all application instances and distinguish client connections from PostgreSQL server connections behind a proxy pooler.

| Mechanism | Work it reduces or controls | Evidence to seek |
|---|---|---|
| Connection reuse | Repeated connection/session/backend setup | New connections per operation; setup latency and resource cost |
| Bounded pool admission | Simultaneous connections and competition for database resources | Checked-out/idle connections, queue depth, acquisition wait, timeouts, throughput and database saturation |
| Query batching or protocol pipelining | Separate request/response round trips or serial network waits | Round-trip count and transfer latency; exact driver protocol behavior |
| Query/index tuning | Rows/pages processed and execution work | Representative plans, rows, I/O, locks and execution time |

Pooling itself does not combine multiple queries into one round trip. Batching and pipelining are separate capabilities that may coexist with pooling. It also does not make an individual query's plan faster or remove the cost of holding locks. Treat each mechanism as a candidate for a measured bottleneck, not an interchangeable speed switch.

Reuse a pool across requests within its intended process/runtime lifetime; constructing a pool per request recreates churn. Return checked-out connections on success, error and cancellation, discard broken connections through the driver's supported mechanism, and keep one transaction on the same checked-out connection. Avoid slow external work while holding it. A leaked checkout or long transaction can exhaust a pool even when the database has spare capacity.

Distinguish an application pool from a proxy such as PgBouncer. Session pooling reserves a server connection for a client's session; transaction pooling lends one for a transaction, so later transactions may use different server sessions. Check session state, prepared statements, advisory locks and migration compatibility against the actual mode/configuration rather than assuming session affinity.

Tune from workload and database capacity. A larger pool can reduce acquisition waits when the database has spare capacity, or worsen contention, memory pressure and tail latency when it is saturated. Compare connection churn, checkout duration, acquisition wait, query execution, throughput and error rate before/after; do not count time moved from database execution into a queue as an improvement. A retained local SQLite connection may avoid local setup or application initialization, but it has no PostgreSQL network handshake/backend process to amortize and a pool does not remove its writer constraints. Use the separate opening-cost investigation below for that case.

Mechanics checked 2026-10-26: [PostgreSQL connection establishment](https://www.postgresql.org/docs/current/connect-estab.html), [node-postgres pooling](https://node-postgres.com/features/pooling), and [PgBouncer pooling modes](https://www.pgbouncer.org/features.html). Driver-specific examples establish that driver's contract, not a guarantee for every pool.

### Parser, analyzer, and rewrite

The parser/analyzer validates SQL names, types, operators, and permissions. The rewrite layer expands views and rules. A simple view query may become a larger relational expression. Bound parameters protect values, not arbitrary identifiers or SQL fragments; map dynamic table, column, order, and operator choices through fixed allowlists.

### Planner and optimizer

The optimizer considers scans, indexes, join order/algorithms, aggregation, sorting, parallelism, and other operators using statistics and a cost model. An index only supplies an option. The planner may correctly avoid it when the predicate matches much of the table, or incorrectly avoid/use it when cardinality estimates are wrong.

Compare estimated and actual rows at each plan node. Large estimate errors point to stale statistics, skew, correlation, expressions, parameter sensitivity, or a model/query mismatch. PostgreSQL extended statistics can describe dependencies and distinct combinations across correlated columns.

Primary sources: [PostgreSQL query path](https://www.postgresql.org/docs/current/query-path.html), [planner statistics](https://www.postgresql.org/docs/current/planner-stats.html), and [ANALYZE](https://www.postgresql.org/docs/current/sql-analyze.html).

### Executor and operators

The executor runs scans, joins, sorts, hashes, aggregates, and mutations. Inspect actual rows, loops, filtered rows, heap fetches, buffer hits/reads, temporary spill, memory, timing, and lock duration. A node executed thousands of times can dominate even when each loop is cheap.

Use PostgreSQL `EXPLAIN` without `ANALYZE` for a non-executing plan estimate. Use `EXPLAIN (ANALYZE, BUFFERS)` only when running the statement and its side effects are authorized; wrap write plans safely only when rollback and external effects are understood. SQLite's `EXPLAIN QUERY PLAN` is a diagnostic format, not a stable application API.

Primary sources: [PostgreSQL EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html) and [SQLite EXPLAIN QUERY PLAN](https://sqlite.org/eqp.html).

### Access methods and indexes

Choose an index from the exact predicates, operators, join keys, ordering, result bound, and distribution. Verify engine support and operator-class/collation compatibility.

- B-tree commonly serves equality, range, and ordering.
- Composite order must support the useful leading predicates and order.
- Partial indexes serve a stable subset only when the query predicate implies the index predicate.
- Covering/included columns may avoid table access but enlarge the index.
- Expression indexes require the query expression to match.
- PostgreSQL GIN/GiST/BRIN and other access methods solve specific operator and data-distribution problems.

Every index consumes storage and cache and adds insert, update, delete, vacuum/maintenance, migration, backup, and replication work. Preserve indexes that enforce uniqueness even when query usage is low.

Primary sources: [PostgreSQL multicolumn indexes](https://www.postgresql.org/docs/current/indexes-multicolumn.html), [partial indexes](https://www.postgresql.org/docs/current/indexes-partial.html), [examining index usage](https://www.postgresql.org/docs/current/indexes-examine.html), [SQLite query planner](https://www.sqlite.org/queryplanner.html), and [SQLite expression indexes](https://www.sqlite.org/expridx.html).

### Storage, pages, and large values

Rows and indexes occupy pages. Wider hot rows reduce the number of useful tuples per cached page. Updates may rewrite indexes and row versions. PostgreSQL may move or compress large values with TOAST, but selecting those fields still creates I/O, decompression, memory, and network costs.

Measure table, index, large-object/TOAST, WAL, free-page, and result-transfer growth. Avoid `SELECT *` on wide hot tables. Separate large rarely read bodies from frequently scanned metadata when evidence supports it.

Primary source: [PostgreSQL TOAST](https://www.postgresql.org/docs/current/storage-toast.html).

### Buffer/cache and working set

The active working set, access locality, and memory determine how much work is served from cache. A cold or undersized cache can dominate latency even after compute scales. Distinguish database buffer hits, operating-system cache, provider cold activation, and application cache.

Benchmark both a declared cold state and representative warm state. Do not present a warm-cache microbenchmark as typical without workload proof.

### Transactions, MVCC, and locks

MVCC lets readers observe consistent versions while writers create new ones, but old versions and locks persist while transactions remain open. Long transactions can delay vacuum/reclamation, retain WAL, hold locks, and create replica pressure. Isolation levels define visibility and anomaly behavior; they do not automatically enforce every business invariant.

Observe transaction age, lock holder/waiter, deadlocks or busy errors, serialization retries, hot keys/rows, and time spent inside the transaction. Keep external calls and user interaction outside the transaction.

### WAL, checkpoints, and crash recovery

Write-ahead logging records changes before data pages reach durable storage and supports crash recovery and replication. Bulk changes, delete sweeps, new indexes, full-row updates, and checkpoints can create write amplification and latency. Track WAL generation, checkpoint duration/frequency, replication consumption, and retained log caused by lagging consumers.

SQLite WAL allows readers and one writer to overlap, but long readers can block checkpoint completion and grow the WAL. Turso Sync exposes local WAL/checkpoint and sync statistics; interpret them according to the exact SDK and engine.

### Catalog and statistics

The catalog is the authoritative runtime description of tables, columns, constraints, indexes, roles, policies, and statistics. Migration preflight and parity inspection should query authoritative metadata rather than infer live state from filenames.

Statistics are maintained data. In PostgreSQL, monitor analyze freshness and increase per-column statistics targets only when evidence justifies the planning cost. Use extended statistics for correlated columns where relevant. In SQLite, use current `PRAGMA optimize` guidance, especially after schema/index changes and periodically for long-lived connections, rather than running broad `ANALYZE` rituals without context.

Primary source: [SQLite ANALYZE and PRAGMA optimize](https://www.sqlite.org/lang_analyze.html).

### Background maintenance

PostgreSQL autovacuum reclaims dead tuple space for reuse, updates planner statistics, maintains visibility information, and prevents transaction-ID wraparound. SQLite checkpointing and optional vacuum/auto-vacuum manage different concerns. Turso Sync checkpointing bounds local WAL while preserving sync state.

Logical deletion, reusable internal space, and a physically smaller file are different outcomes. Tune maintenance from table churn, latency, storage, and recovery evidence.

### Replication and synchronization

Replication may copy WAL, logical changes, pages, or statements. Sync may reconcile independently writable local databases. For every topology define authoritative writes, acknowledgement point, stale-read bound, read-your-writes route, failover loss window, ordering, conflict behavior, retry identity, and recovery/reconciliation.

Asynchronous PostgreSQL replicas can be stale and can lose acknowledged changes that had not replicated before failure. Synchronous replication reduces that exposure at the cost of commit latency and availability coupling. Turso Sync's documented last-push-wins behavior is a conflict policy, not proof that overwriting a concurrent business change is acceptable.

Primary sources: [PostgreSQL high availability](https://www.postgresql.org/docs/current/high-availability.html), [warm standby](https://www.postgresql.org/docs/current/warm-standby.html), and [Turso Sync conflict resolution](https://docs.turso.tech/sync/conflict-resolution).

## Design the query surface before tuning

For every important query or job, record:

| Field | Meaning |
|---|---|
| Operation identity | Stable route/job/use-case name |
| Frequency and concurrency | Normal, peak, and burst behavior |
| Filters and joins | Equality, ranges, tenant keys, join cardinality |
| Order and limit | Deterministic ordering and maximum result |
| Projection | Exact selected columns and expected bytes |
| Expected/actual rows | Normal and worst-case cardinality |
| Consistency | Primary, stale replica, local snapshot, or synchronized requirement |
| Baseline | Latency distribution, plan, reads, transfer, lock/pool wait |
| Write cost | Index and maintenance impact of proposed change |

Look first for unbounded results, N+1 round trips, duplicate queries, broad projections, application-side joins, offset pagination at large offsets, chatty write transactions, and missing bulk paths. Keyset pagination needs a unique deterministic order and a matching index. PostgreSQL bulk ingestion may use multi-row insert, prepared/batched execution, or `COPY` according to requirements.

## Bounded collection reads

An interactive request over a growing collection must return the representation its task needs within explicit resource budgets. A graph usually needs node metadata and relationships; a listing needs summaries; full bodies belong on a detail path when required. Do not silently replace an existing full-output contract with summaries. Complete exports and full-corpus analyses may do work proportional to corpus size, but need bounded processing/transfer and an explicit completion contract; moving them to a job does not by itself bound them.

Database Design owns the query and stored representation. Systems Design owns whether every downstream consumer preserves the bounds through response encoding, server retention, transport and client adoption. Agree on this contract before implementation:

| Contract field | Required decision/evidence |
|---|---|
| Representation | Exact projected fields; source of metadata, summaries or relationships; avoid recurring full-body reads merely to extract them |
| Limits | Maximum rows, encoded result bytes and individual record/value bytes; include escaping/encoding overhead and headroom below the actual driver/provider limit |
| Enforcement | Where size is constrained before an oversized result crosses the database transport; a check after fetching cannot protect that boundary |
| Continuation | Stable unique ordering/cursor, end marker and declared behavior for concurrent inserts, updates and deletes; snapshot or version strategy only where needed |
| Oversized record | Bounded detail/chunk route or explicit size error; cannot be fixed by lowering the page row count or silently skipping the row |
| Completeness | Complete versus partial state, continuation and error semantics; no cursor gaps, duplicate records or silent loss relative to the declared consistency model |
| Derived relationships | Canonical source, tenant scope, extraction/version owner, update/delete propagation, freshness and rebuild/reconciliation; add persistence only when justified |

Select only the fields required. Use deterministic keyset pagination where it fits, byte-aware pages or bounded chunks for variable-width data, and aggregates or maintained relationships when the task requires them. A small result can still scan the whole corpus; account separately for database work and transfer. Compression, a larger pool, retries or a transport switch do not establish these bounds. Verify current limits for the actual driver/access mode instead of embedding one provider's numeric cap as a universal rule.

For an authorized implementation, exercise safe fixtures or an isolated database with:

- A collection larger than one declared response budget: inspect every returned page's rows and encoded bytes, and assert the requested records/relationships are complete exactly once under the declared consistency semantics.
- One record larger than the budget, plus variable-width and multibyte/escaped values: verify chunk/detail/error behavior without full-value transfer through the bounded route, silent omission or an unadvancing cursor.
- Page boundaries, empty/end pages, and concurrent changes where supported: verify continuation, tenant filters and the declared freshness behavior. For a stored relationship projection, include update/delete and rebuild equivalence.

Use a deterministic small budget in fixtures rather than allocating production-sized payloads merely to trigger the boundary. Where a real provider limit matters, prove the selected query/driver route on an authorized target before claiming provider behavior. Record target, workload, maximum observed result bytes, completeness and failures; source inspection or a fake transport is not live proof. Systems Design must still check that pages are not accumulated into an unbounded final response or browser graph.

## Recurring reconciliation and polling

Budget returned rows/bytes, engine work per tick, and tick frequency independently. A small page can still examine growing history when eligible work is sparse or exhausted. Inspect the actual query with its continuation parameters and representative history. Check the first page, later pages, sparse eligible rows and repeated empty ticks after catch-up. Compare candidate visits, scan steps or equivalent engine counters, sort/temp work, elapsed time and lock duration as available. Static plans identify likely work, and runtime counters or matched history-size comparisons show how much work grows. [SQLite query plans](https://www.sqlite.org/eqp.html)

For a hot SQLite poll, follow the outer loop and each correlated lookup in `EXPLAIN QUERY PLAN`. An index name can appear on a `SCAN`; check whether a `SEARCH` uses the intended key columns. Verify the leading columns and partial predicate of existing indexes, and check whether the query starts from the small eligible relation or revisits unrelated history. When comparing a rewrite, use the app's SQLite build where practical, record per-execution VM steps and scan/sort counters on the same data and bindings, and check exact ordered results on nonempty fixtures as well as empty polls. Include eligibility, exclusions and ties where they affect which items fit under the limit. Report the reduction in database work separately from any process-memory result. [SQLite statement counters](https://www.sqlite.org/c3ref/c_stmtstatus_counter.html)

When work grows materially with irrelevant history, look for an indexed eligibility or change path that matches the filter and ordering. Reuse an existing durable work source or checkpoint when it fits. If adding a watermark, define how late changes and restarts become eligible and how failures replay without skipping or duplicating durable effects. Use one owner for bounded recovery and catch-up. If periodic polling remains necessary, verify cumulative idle cost at its real cadence as well as correctness and write overhead. Hand process retention attribution to Systems Design.

## Performance diagnostic loop

1. Reproduce the important operation with representative parameters, volume, skew, concurrency, and declared cold/warm state.
2. Split end-to-end time into connection/pool, database execution, waits, result transfer, and application processing.
3. Reduce query count and returned data before adding infrastructure.
4. Inspect the actual plan where safe; compare estimates with actual rows and find loops/spills/heap fetches.
5. Verify statistics freshness and correlation/skew representation.
6. Change the smallest query, index, schema, transaction, or topology element that addresses the measured cause.
7. Re-run correctness, concurrency, latency, and write-cost tests.
8. Record before/after evidence, rollback criteria, and a regression signal.

Do not optimize only average latency. Preserve tail latency, throughput, error rate, fairness, recovery behavior, and cost. A faster query that weakens tenant scoping or correctness is a regression.

### Case: faster lookup, still-slow request

An observed SQLite dispatch guard joined operation records to receipts by invocation. A disposable
snapshot comparison kept the query and results identical and added only the missing receipt-side
invocation index. The plan changed from a receipt scan to indexed searches. The observed distribution
was 1,182 invocation groups, at most 20 receipts per group; warm lookup time fell from 1.17–3.88 ms
to approximately 0.003–0.084 ms. These were isolated measurements, not production-request percentiles.

Installed MCP operations still took many seconds because package/source reconstruction and hashing
also ran on the request path. The index addressed the measured lookup but did not establish an
end-to-end latency fix. Use this distinction when evaluating an optimization: preserve exact result
semantics, measure the changed primitive, then measure its real caller. Do not copy this index or
add composite indexes, statistics work or pooling without evidence from the target workload.

## Repeated connection opening: measure before changing ownership

An application method named `open` may do much more than create a driver handle: permissions, connection settings, schema creation, migration scans, job reconciliation, expiry and artifact cleanup. Trace those phases and the actual post-startup caller set, including nested workers, before assigning cost or removing work. Keep standalone tools and tests that require full initialization distinct from runtime callers downstream of successful startup.

Use an authorized disposable store populated through real application owners. Compare first initialization, restart against an existing store, and repeated warm opens separately. Record engine/driver/build identity, source revision and relevant diff, fixture size/shape, build profile, machine load, warmups and sample count. Use enough repeated samples to characterize variation; no fixed count fits every workload. Report total and phase median/p95 milliseconds, contention waits, and a representative read on a retained connection. Temporary phase instrumentation can inform diagnosis without becoming a shipped telemetry API.

Before implementing, state the proceed/no-change criterion in absolute time and affected opens per request/job/startup. If savings are immaterial to that path or within run-to-run variation, a measured no-change conclusion completes the investigation. Percentage improvement alone is insufficient. A pool may be appropriate for a measured setup/admission problem, but is not the default repair for repeated migrations or upkeep; first consider separating initialization from ordinary connection use within the existing owner.

Compare the proposed path with the full path on matched fixtures, build profiles and load. Account for upkeep that changes the fixture as it runs; reset equivalent state or report that confound rather than crediting the new path for already-completed cleanup. Preserve tail latency, correctness and write/lock cost. If upkeep dominates, report that finding; moving it needs an explicit lifecycle/owner decision rather than silent removal from the benchmark or implementation.

For a pure opening/configuration cost, query-plan evidence may help rule out execution cost but does not prove the improvement. The decisive evidence is phase timing plus route and behavior checks. Use actual changed workers with controlled external replies and real disposable persistence where feasible; verify records, jobs, history and unknown external-effect state survive. A direct connection-factory benchmark establishes opening cost only, not installed request latency.

## PostgreSQL observability

Use normalized query statistics such as `pg_stat_statements`, current activity and wait events, lock views, table/index statistics, vacuum/analyze age, replica lag, WAL/checkpoint metrics, database size, and provider compute/cache/network signals. `auto_explain` can capture slow plans but adds overhead and can expose query text; configure and retain it deliberately.

Primary sources: [pg_stat_statements](https://www.postgresql.org/docs/current/pgstatstatements.html), [auto_explain](https://www.postgresql.org/docs/current/auto-explain.html), and [monitoring statistics](https://www.postgresql.org/docs/current/monitoring-stats.html).

## SQLite and Turso observability

Use query-plan inspection, busy/locked errors, transaction duration, WAL/checkpoint state, page/freelist counts, file growth, pragma state, and integrity checks for SQLite. For Turso, add remote latency, rows/bytes transferred, database/SDK mode, replica or sync revision, last push/pull, local WAL sizes, conflict behavior, and provider recovery state as exposed by the current product.

Never infer a current Turso engine from the `.db` suffix or `libsql://` URL alone. Inspect package names, versions, connection construction, remote/local paths, and sync calls.

## Data placement decision

### Typed relational columns

Use columns for values that are joined, filtered, ordered, constrained, indexed, tenant-owned, lifecycle-sensitive, or frequently updated independently. Columns make invariants and access paths visible.

### JSON documents

Use JSON for bounded evolving configuration, immutable provider snapshots, sparse optional attributes, or artifacts read as a unit. Require a schema/version, maximum size, unknown-field policy, parser, promotion rule for hot fields, retention, and explicit indexes. Do not hide money, tenant identity, state, foreign relationships, or business uniqueness inside JSON.

Primary source: [PostgreSQL JSON functions and operators](https://www.postgresql.org/docs/current/functions-json.html).

### Object/blob storage

Use object storage for large media and binary artifacts when transactional row storage provides no benefit. Keep database metadata for owner/tenant, stable object identity, content digest, byte size, media type, state, provenance, retention, encryption/access class, and deletion receipt. Use finalize/claim state so a failed upload does not create an authoritative row pointing to nothing or an orphaned object with no cleanup owner.

Do not put bearer secrets, personal data, or mutable authorization claims in object names or public URLs. Define how database restore, object versioning, erasure, and orphan reconciliation interact.

### Full-text/vector/search indexes

Use database-native search when the workload and scale fit; use a separate search system only when its ranking, query, availability, or scaling value exceeds synchronization cost. A separate search index is a derived projection with source identity, schema version, freshness, delete propagation, replay, and rebuild proof.

Primary source: [PostgreSQL full-text search indexes](https://www.postgresql.org/docs/current/textsearch-tables.html).

### Cache

A cache needs key scope, source, TTL/invalidation, stale allowance, stampede control, negative-cache behavior, tenant separation, and bypass/rebuild. Never let cache success become the only proof of a durable write. Authorization-sensitive caches must vary on every relevant policy dimension.

### Analytics and dimensional models

Separate analytics when scans, retention, schema shape, or workload interfere materially with OLTP. Define extraction identity, late-arriving changes, deletion/privacy propagation, replay/backfill, and reconciliation. Dimensional fact/dimension models serve reporting and aggregation; do not force them onto operational transaction paths.

Primary source: [Microsoft dimensional modeling overview](https://learn.microsoft.com/en-us/fabric/data-warehouse/dimensional-modeling-overview).

## Telemetry security

Use consistent database semantic attributes when useful, but keep statement capture, bind parameters, trace comments, database names, and peer addresses within the data-classification policy. Query text can contain literals, tenant identifiers, emails, tokens, or customer content. High-cardinality SQL comments and raw parameters create cost and leakage.

Never log passwords, token/API-key plaintext, connection strings, reset links, provider secrets, or unredacted sensitive result rows. Preserve safe operation names, duration, stage, row counts, error class, and opaque receipt IDs.

Primary sources: [OpenTelemetry database semantic conventions](https://opentelemetry.io/docs/specs/semconv/db/) and [OWASP Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).

## Performance and placement receipt

The report is complete only when it can show:

- the measured bottleneck stage rather than a generic “slow database” label;
- representative query/plan/statistics evidence;
- the proposed change and its correctness/write/storage cost;
- before/after latency, rows, bytes, waits, and errors where execution was authorized;
- explicit data placement for large/variable/search/derived data;
- topology freshness/conflict/failover assumptions;
- rollback and a regression monitor.
