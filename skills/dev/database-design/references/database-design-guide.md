# Database design guide

This is a reasoning guide, not a recipe. Use the parts that answer the current system's risks and decisions. A small, single-user SQLite application does not need every mechanism in a multi-tenant PostgreSQL control plane; a billing or authentication path cannot omit integrity merely because the first deployment is small.

## 1. Start with truth, not tables

A database is the durable part of a system's argument about reality. Good design begins with four questions:

1. What facts must remain true even when two requests arrive together, a worker crashes, or a retry happens after a timeout?
2. Which database is authoritative for each fact?
3. Who may create, change, observe, expire, or erase it?
4. What evidence proves a change completed?

Tables, columns, ORMs, and providers come after those answers. A tidy diagram can still encode an impossible workflow; ugly legacy tables can still protect correct invariants. Review behavior and failure before aesthetics.

### The minimum design artifacts

A serious design should make these objects inspectable:

- a system/data boundary map;
- a workload, consistency, RPO, and RTO table;
- a logical entity and relationship model;
- an identity/auth/session/authorization model when actors or delegated access exist;
- an invariant register with enforcement owners;
- important state machines;
- a query/index matrix;
- a data-placement and derived-store matrix;
- transaction, race, and idempotency sequences;
- a lifecycle/retention/erasure matrix;
- a migration and compatibility plan;
- an observability and recovery plan;
- a list of unresolved assumptions and their validation route.

## 2. Decide what deserves a database boundary

One database is usually simpler: one transaction domain, one migration stream, one backup/restore target, one identity model, and fewer credentials and incidents. Multiple databases can be correct when workloads or ownership genuinely diverge.

### Credible reasons to split

- an analytical workload would destabilize latency-critical transactions;
- a separately owned service has an independent release and recovery boundary;
- data residency, security, or legal retention differs materially;
- edge/offline reads require a local replica or embedded store;
- a provider-specific capability is essential and cannot fit the primary engine;
- availability requirements demand that one function survive another data plane;
- scale or cost evidence shows a material benefit that application/query design cannot achieve within one database.

### Weak reasons to split

- the feature has a different product name;
- a developer prefers another ORM;
- a table is large without measured query or maintenance harm;
- JSON feels messy;
- microservices are fashionable;
- a new provider is easy to provision;
- the team wants “future scale” without a workload model.

### Every split creates a distributed contract

For each fact crossing databases, define:

- system of record;
- producer and consumers;
- propagation mechanism and operation ID;
- ordering guarantee;
- allowable staleness;
- duplicate and out-of-order behavior;
- deletion/erasure propagation;
- reconciliation query/job;
- behavior during partial outage;
- replay/backfill procedure;
- observability and ownership.

Do not say “transaction” for a cross-database sequence unless a real distributed commit protocol exists. Most application systems instead use local atomic commits plus outbox/inbox, idempotent consumers, and reconciliation.

## 3. Choose the engine from workload and failure behavior

### PostgreSQL is a strong default when

- many writers need concurrent transactions;
- relational constraints and richer types matter;
- row locks, isolation levels, `RETURNING`, RLS, partitioning, or advanced indexes solve real problems;
- analytical joins and operational queries share governed data;
- the team can operate migrations, pooling, vacuum, and query plans;
- the database is a central network service.

### SQLite, libSQL, or a Turso mode is strong when

- the selected engine/access mode fits the measured writer and conflict model;
- a local file, embedded application, edge read, or simple remote SQL service is valuable;
- operational simplicity or local control is worth the selected mode's constraints;
- the schema and query surface fit SQLite semantics;
- ordinary SQLite or legacy libSQL paths can serialize or admission-control writes where required;
- current Turso Database concurrent writes or Turso Sync local-first behavior are explicitly selected and tested rather than inferred from the provider name.

SQLite, legacy libSQL, legacy Embedded Replicas, the current Turso Database engine, Turso Sync, and current remote SDKs have different write and consistency behavior. Resolve the package, version, connection path, and sync topology through [neon-turso-operating-notes.md](neon-turso-operating-notes.md) before applying an engine rule.

### Ask these questions instead of “which is faster?”

| Dimension | Questions |
|---|---|
| Correctness | Which isolation, constraints, locks, or single-writer semantics protect the invariants? |
| Concurrency | How many simultaneous reads, writes, long transactions, workers, and migrations exist? |
| Latency | Is latency local disk, network round trip, cold compute, pool wait, lock wait, or query work? |
| Scale | Which tables, indexes, tenants, and query shapes grow, and at what measured rate? |
| Availability | What may remain read-only or stale during primary/provider failure? |
| Recovery | What RPO/RTO is required, and has restore been exercised? |
| Portability | Which dialect-specific features are deliberate dependencies? |
| Operations | Who owns migrations, monitoring, vacuum/checkpoint, branch/database cleanup, and incidents? |
| Cost | Which compute, storage, row, request, egress, branch, or replica units drive the bill? |

## 4. Model the domain before the physical schema

Keep three design levels distinct:

1. **Conceptual:** entities, facts, events, relationships, ownership, actors, and lifecycles without committing to tables.
2. **Logical:** relations, candidate keys, cardinality, optionality, normalization, temporal truth, and invariants.
3. **Physical:** engine types, columns, indexes, partitions, row/document placement, and provider-specific implementation.

A physical schema is not a complete logical model, and an ORM relationship is not proof of a live foreign key.

### Entities, facts, and events

- An **entity** has identity and persists through changes: account, project, order, document.
- A **fact** describes current or historical truth: membership, balance, publication status.
- An **event** records that something occurred: payment accepted, job claimed, token rotated.
- A **projection** is derived for a read need: current balance, daily rollup, search document.
- A **receipt** proves a requested operation reached a durable outcome.

Do not collapse these roles casually. A mutable row is convenient for current state but cannot reconstruct history. An append-only ledger is auditable but may be expensive for every read. A common robust pattern is one immutable ledger plus an atomically maintained current projection, with a reconciliation routine that can recompute or compare them.

### Identity

Each table should have a stable way to name one row. Distinguish:

- internal storage key: compact integer or UUID optimized for relationships;
- public opaque ID: safe for URLs, APIs, logs, and external references;
- natural/business key: email, provider event ID, slug, domain, date bucket;
- idempotency key: identity of one requested effect, not identity of the entity;
- external provider ID: scoped to provider and account/tenant.

Natural keys can change or have ambiguous normalization. Preserve them with unique constraints when they truly define identity, but do not make every relationship depend on a mutable string. Public IDs should be unguessable when enumeration is sensitive and should never expose internal row counts by accident.

### Relationships and cardinality

State whether every relation is one-to-one, one-to-many, or many-to-many and whether each side is optional. A join table should usually have uniqueness across the pair and carry relationship attributes such as role, ordering, effective dates, or provenance.

Avoid polymorphic `entity_type + entity_id` relationships for facts that need referential integrity unless the operational benefit clearly exceeds the loss of foreign keys. Alternatives include separate relationship tables, a shared supertype table, or a versioned document with application-owned validation.

### Normalization and denormalization

Normalize when facts have independent lifecycles or would otherwise be repeated inconsistently. Typical warning signs include comma-separated lists, repeated groups, duplicated provider payload fields with no reconciliation owner, and a table that mixes several state machines.

Denormalize when a named, measured read path justifies it. Every duplicate needs:

- an authoritative source;
- creation/update mechanism;
- expected freshness;
- repair/rebuild path;
- mismatch monitoring;
- deletion propagation.

A cached count or balance without a reconciliation story is not merely a performance optimization; it is a second truth claim.

## 5. Use naming to preserve meaning

Follow the established repository convention unless it is actively harmful. Within SQL, lower `snake_case` avoids quoted-identifier friction across PostgreSQL and SQLite.

### Tables

Use consistent plural nouns (`projects`, `credit_ledger`) or an existing singular convention. Join tables should name both sides (`project_memberships`) and domain events should say what they record (`billing_events`, `erasure_runs`). Avoid vague containers such as `data`, `items`, `records`, `misc`, or `metadata` as primary table names.

### Columns

- primary key: `id` when local, `<entity>_id` when referenced;
- public identity: `public_id` or a domain-specific opaque name;
- external identity: `<provider>_<entity>_id`;
- timestamps: `<event>_at`, not ambiguous `<event>_date` when time matters;
- booleans: `is_`, `has_`, `can_`, or an explicit state when more than two meanings exist;
- counts: `<thing>_count`;
- money/quantity: `<name>_minor`, `<name>_mc`, `<name>_bytes`, `<name>_ms`, with documented unit;
- hashes/fingerprints: name the content and algorithm/encoding when interoperability matters;
- state: `status` only when the table has one clear lifecycle; otherwise `delivery_status`, `billing_status`, `reconciliation_status`.

### Constraints and indexes

Use deterministic names that identify table, columns/purpose, and kind. Examples: `orders_status_check`, `memberships_org_user_key`, `jobs_status_next_attempt_idx`. Names should help an error or query plan reveal the violated rule without reading migration history.

## 6. Make types and null semantics explicit

### Null is a state, not a convenience

For each nullable column, say whether `NULL` means unknown, not applicable, not yet produced, redacted, or absent by policy. Do not mix these meanings if business behavior differs. A separate status or evidence row may be clearer.

Remember:

- `CHECK` constraints often accept `NULL` unless `NOT NULL` is separate;
- unique-null behavior differs by engine and dialect feature;
- `NULL = NULL` is not true in ordinary SQL comparisons;
- `NOT IN` can behave unexpectedly when its set includes `NULL`; prefer `NOT EXISTS` for anti-joins when nullability is possible.

### Time

Store event time, receipt time, and processing time separately when they answer different questions. Use UTC for durable instants and keep the user's timezone as a separate preference or source attribute. In PostgreSQL, use `timestamptz` for instants. In SQLite, choose and enforce one canonical ISO 8601 or integer epoch encoding per column/table. Store a date only for a calendar concept such as billing day or reporting bucket.

Generated application timestamps and database timestamps can differ. Use database time for lock expiry, ordering, and transaction-consistent changes when multiple workers' clocks may drift. Test daylight-saving and month-boundary calculations at the business layer.

### Money and measured quantities

Use integers in the smallest supported unit when exact arithmetic is required, or constrained `numeric` when variable precision is necessary. Name the unit. Store currency with amounts when multiple currencies exist; never sum across currencies without an explicit conversion fact and timestamp. Use integers for milliseconds, bytes, milli-credits, and counters, with non-negative checks where appropriate.

### Enumerated state

Database enums offer strong restriction but can complicate rolling changes. Text plus `CHECK` is flexible and portable; a lookup table is appropriate when states have data, ownership, or runtime configurability. Regardless of representation, define legal transitions separately. A `CHECK` that allows four values does not prevent `complete -> running`.

### JSON

Use JSON/JSONB for:

- immutable provider payload snapshots with provenance and version;
- bounded configuration whose fields evolve together;
- artifact bodies read as a whole;
- sparse optional attributes whose query needs are minor;
- append-only evidence or result details with an application schema.

Avoid JSON for primary relationships, tenant ownership, money, frequently filtered state, uniqueness, or fields that need foreign keys. Give every durable JSON contract a version, size expectation, parser, unknown-field policy, migration strategy, and indexing rationale. PostgreSQL JSONB is powerful but not a license to duplicate a document database inside every row. SQLite JSON functions validate/query text but do not create relational integrity automatically.

### Large values and derived stores

Choose storage by access and lifecycle, not convenience. Large media and binary artifacts usually belong in object storage with a relational metadata row for owner/tenant, stable object identity, digest, bytes, type, state, retention, and deletion receipt. Search indexes, caches, and analytics stores are derived projections: give each an authoritative source, freshness contract, rebuild/replay path, tenant scope, deletion propagation, and reconciliation owner. Read [runtime-performance-and-storage.md](runtime-performance-and-storage.md) for the complete placement matrix.

## 7. Put invariants in the database when possible

### Constraint selection

| Invariant | Preferred enforcement |
|---|---|
| Every row has identity | primary key |
| Value must exist | `NOT NULL` |
| Value must fit row-local rule | `CHECK` plus null decision |
| Business key is unique | unique constraint/index, tenant-scoped when needed |
| Child refers to real parent | foreign key |
| No overlapping intervals/geometry | PostgreSQL exclusion constraint when appropriate |
| Only one active row among history | partial unique index in PostgreSQL; engine-appropriate alternative elsewhere |
| Aggregate cannot go below zero | atomic conditional update or locked transaction, not a row-local check across rows |
| State transition is legal | conditional update/transaction plus database-allowed value set |
| External effect happens once | unique idempotency receipt plus payload comparison and replay |

### Referential actions express ownership

- `CASCADE`: the child has no independent meaning after parent deletion.
- `RESTRICT`/`NO ACTION`: deletion is forbidden until a deliberate workflow resolves dependents.
- `SET NULL`: the child remains meaningful without the parent and absence is modeled.
- soft deletion: history remains, but every active query and uniqueness rule must agree.

Do not use cascade to make deletion code shorter. Model audit, billing, legal, and identity histories conservatively. Test large cascades for locks and transaction size.

### Application validation still matters

Database constraints return precise failure, but application validation provides user-facing context and can enforce policy requiring external or current business knowledge. Use both where appropriate. Application validation is not sufficient for invariants when multiple code paths, scripts, workers, or future versions write the same tables.

## 8. Design tenant isolation as a full path

Tenant isolation is not accomplished by adding `org_id` to a few tables. Trace:

- authentication identity to tenant membership;
- tenant key on owned rows;
- tenant key in unique constraints;
- repository query predicates;
- foreign-key ability to cross tenants;
- cache and object-storage keys;
- job queues and idempotency scopes;
- exports and analytics;
- logs and admin/operator access;
- soft deletion and erasure;
- tests for allowed, denied, missing, and mismatched tenant cases.

Composite foreign keys that include tenant identity can prevent cross-tenant relationships at the database layer, though they add key/index complexity. RLS can provide defense in depth, but only with tested policies and roles. A privileged server role that bypasses RLS leaves application scoping as the real authority; document that honestly.

Keep provider administration and support impersonation auditable, time-bounded, and least-privileged. Avoid copying complete identity-provider payloads when a minimal projection is enough.

### Identity, sessions, and delegated authority

When users or machine clients exist, separate stable principals from contact points, external identities, authenticators, sessions, memberships, API keys, OAuth grants, and security events. Authentication, authorization, and tenant isolation are distinct controls. One-time codes and challenges must be consumed atomically; session, API-key, and refresh-token rotation need lineage, replay behavior, and uncertain-outcome recovery. Read [identity-auth-and-oauth.md](identity-auth-and-oauth.md) and include its identity/access receipt in the design.

## 9. Design queries before indexes

An index has meaning only relative to a query and data distribution.

For every important query, capture:

- tables and join keys;
- equality filters;
- range filters;
- partial predicates such as active rows;
- ordering and pagination;
- selected columns;
- expected and worst-case row counts;
- frequency and latency target;
- mutation cost and freshness needs.

### Composite indexes

For B-tree indexes, leading columns determine usable prefixes. Equality predicates commonly come before range/order predicates. Tenant ID often leads because nearly every query is tenant-scoped. But low-cardinality status can still be useful before `next_attempt_at` in a queue query, especially with a partial predicate. Validate against plans; rules of thumb are hypotheses.

### Partial indexes

Partial indexes reduce size and write cost when queries consistently target a subset: live rows, queued jobs, non-null idempotency keys, unresolved errors. The query predicate must imply the index predicate. Keep it stable; frequently changing predicate values can create churn.

### Covering and expression indexes

Included columns can avoid heap fetches for stable read paths but enlarge the index. Expression indexes require query expressions to match and can encode normalized lookup such as `lower(email)`. Store canonical values when normalization is a domain fact; use expression indexes when it is a query transformation.

### Pagination

Offset pagination becomes slower and unstable as data changes. Prefer keyset/cursor pagination with a unique deterministic order such as `(created_at DESC, id DESC)`. Bind all filter and tenant context into opaque cursors or revalidate it on use.

### Removing indexes

Check index usage, constraint ownership, rare operational queries, replicas, and observation duration. Redundant-prefix indexes may still differ by uniqueness, predicate, order, collation, or included columns. Remove only with a rollback plan and post-change monitoring.

### Plans and statistics

An index is an optimizer option, not a promise. On representative data, compare estimated and actual rows, loops, filtered rows, heap/table fetches, buffers, sorts/spills, and result bytes. In PostgreSQL, verify `ANALYZE` freshness and use extended statistics when correlated columns cause estimate errors. In SQLite, inspect `EXPLAIN QUERY PLAN` and follow current `PRAGMA optimize` guidance, especially after schema/index changes and for long-lived connections. Read [runtime-performance-and-storage.md](runtime-performance-and-storage.md) before claiming a speed improvement.

## 10. Transactions define indivisible business changes

The correct transaction boundary is the smallest set of database changes that cannot be allowed to disagree.

### Prefer atomic statements

Instead of read-then-write:

```sql
UPDATE inventory
SET available = available - :quantity
WHERE id = :id AND available >= :quantity
RETURNING available;
```

The affected/returned row is the receipt. This closes the race between checking and updating. A unique insert with `ON CONFLICT` can similarly arbitrate ownership or idempotency.

### Read-modify-write with locks

When the operation touches several dependent rows:

1. begin a short transaction;
2. find/replay the idempotency receipt if present;
3. lock authoritative mutable rows in a consistent order;
4. recheck the receipt or predicate after waiting;
5. validate state under the lock;
6. update all projections/ledgers;
7. insert the terminal receipt;
8. commit;
9. perform external effects after commit through a durable handoff.

The second idempotency check after lock acquisition matters: a concurrent request may have committed while this transaction waited.

### Isolation

- Read committed: each statement sees committed state; protect read-modify-write with conditional SQL or row locks.
- Repeatable read/snapshot: stable transaction snapshot, but conflicting writes or predicate rules may still require retry/design care.
- Serializable: detects executions inconsistent with serial order; the application must retry the whole transaction on serialization failure.

Choose isolation per invariant, not globally by fear. Stronger isolation can reduce anomalies but adds aborts and does not replace idempotency for network retries.

### Lock ordering and deadlocks

When operations lock multiple rows/tables, define a universal order—tenant, account, then row ID, for example. Keep transactions short. Log error class and operation identity, not sensitive payloads. Retry known transient errors with a bound; investigate persistent conflict rather than looping.

### SQLite, libSQL, and Turso writer behavior

Ordinary SQLite permits one writer at a time. A deferred transaction that reads and later upgrades can fail if another writer wins; `BEGIN IMMEDIATE` makes contention visible earlier. Legacy libSQL remote and Embedded Replica paths have different network and primary-write behavior. Current Turso Database documentation describes MVCC concurrent writes, while Turso Sync permits local writes followed by explicit synchronization and currently uses last-push-wins conflict resolution. Resolve the exact mode before designing admission, retries, or conflict handling; concurrent-write capability never replaces conditional updates, constraints, and idempotency for business invariants.

## 11. Idempotency is a stored protocol

An idempotency key alone does nothing. A complete idempotency contract includes:

- **scope**: tenant + operation family, or another collision boundary;
- **key validation**: length, allowed characters, entropy/derivation rules;
- **canonical request fingerprint**: semantically equivalent payloads normalize identically;
- **unique constraint**: database arbitration under concurrency;
- **state**: processing/complete/failed only if those transitions are meaningful;
- **receipt**: authoritative result, IDs, balance/state after, and safe response fields;
- **replay**: same key + same payload returns the original receipt, even after later changes;
- **mismatch**: same key + different payload is a conflict, never silent reuse;
- **uncertain outcome**: look up receipt before retry;
- **retention**: longer than the maximum client/provider retry window and audit need;
- **privacy**: keys and fingerprints must not expose secrets or raw personal data.

Idempotency should cover effect identity, not request transport. The same logical operation retried through HTTP, a job, or an MCP tool must converge if they share the operation identity.

Useful practitioner references are AWS's [Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) and Stripe's [idempotent requests](https://docs.stripe.com/api/idempotent_requests). Treat their mechanics and retention behavior as examples to adapt, not universal database guarantees.

## 12. Timeouts, cancellation, and uncertain outcomes

A client timeout means the client stopped waiting. It does not necessarily mean:

- the server stopped executing;
- the transaction rolled back;
- the network request never arrived;
- an external provider did not accept the effect;
- a background promise was cancelled.

Know the driver's real cancellation mechanism. `Promise.race` with a timer only abandons the result unless the underlying operation receives and honors cancellation. Connection close may or may not cancel cleanly and can still leave a committed transaction.

When outcome is uncertain:

1. retain the operation/idempotency identity;
2. label outcome `unknown`, not failed;
3. query the durable receipt or resulting invariant through an authoritative route;
4. retry only with the same identity when the contract supports replay;
5. escalate when reconciliation cannot distinguish applied from unapplied.

Never generate a new idempotency key merely to get past an ambiguous error.

## 13. Durable jobs, queues, and external effects

A database-backed job commonly needs:

- stable job ID and tenant/owner;
- payload or artifact reference plus schema version/hash;
- status with legal transitions;
- priority and available/next-attempt time;
- attempt count and maximum/terminal policy;
- claim/lease token and expiry;
- claimed/started/heartbeat/completed timestamps;
- result/receipt reference;
- safe error code and bounded error details;
- cancellation and deletion semantics;
- idempotency key and request fingerprint where creation may retry;
- retention and artifact cleanup.

Claim work atomically. PostgreSQL consumers may use `FOR UPDATE SKIP LOCKED` in a short claiming transaction; the long external work happens after commit. SQLite/libSQL designs may use a conditional update with a claim token and affected-row check. A stale worker may be superseded only after lease expiry, and its old token must not finalize the newer claim.

### Outbox/inbox

When a local database change must emit an external message:

- write business state and an outbox row in one transaction;
- publish asynchronously;
- include stable event identity;
- let the consumer insert/check an inbox receipt before applying;
- mark delivery with retryable state;
- reconcile stuck rows.

This gives at-least-once delivery with effect-level idempotency. “Exactly once” normally means deduplicated effects, not a transport that cannot duplicate.

The [Debezium outbox event router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html) is one mature implementation reference; the pattern still requires stable event IDs, consumer deduplication, schema evolution, and stuck-row reconciliation.

## 14. Lifecycle, retention, and cleanup

Every data family needs a lifecycle at creation time.

### Useful classifications

- authoritative current state;
- immutable financial/security/audit ledger;
- mutable operational state;
- derived rebuildable projection;
- ephemeral job/input/result;
- telemetry/log/event sample;
- user-owned content or artifact metadata;
- sensitive identity/contact data;
- legal/compliance record.

### A retention rule needs more than days

Record:

- the event that starts the clock (`created_at`, completion, expiry, account closure);
- terminal-state predicate;
- retention duration and reason;
- legal hold or exception;
- indexed selection query;
- batch size and time budget;
- deletion order across children/blobs;
- soft delete, anonymize, or hard delete choice;
- retry and partial-failure receipt;
- row and byte metrics;
- downstream propagation;
- backup expiry implications;
- restoration consequences.

### Bounded deletion

Large deletes can monopolize a SQLite writer or create PostgreSQL WAL, dead tuples, replica lag, locks, and autovacuum work. Delete in stable bounded batches, commit between batches, and yield to product traffic. Use a deterministic predicate/order so the sweep resumes. Ensure new/active rows cannot enter the selection window accidentally.

### Soft deletion

Soft delete is useful for undo, history, and asynchronous cleanup, but it is not erasure. Define:

- which queries exclude deleted rows;
- whether child rows remain visible;
- whether active uniqueness ignores deleted history;
- who can restore and within what window;
- when physical purge occurs;
- how caches, search, analytics, and blobs respond;
- whether legal/audit records are anonymized rather than deleted.

### Erasure

Complex erasure should be a durable resumable workflow with resolved target identities, phases, per-phase receipts, partial/failure state, legal exceptions, and a final verification pass. Avoid one enormous cascade whose timeout makes outcome unknowable. Keep the erasure audit record minimal and non-sensitive so proof survives without retaining the data being erased.

### Space reclamation is separate

Deleting rows changes logical contents. PostgreSQL standard vacuum makes dead space reusable; it does not usually shrink the file. `VACUUM FULL` rewrites with heavy locking. SQLite `VACUUM` rebuilds the file and needs additional disk/locking. Schedule reclamation from actual storage/cost evidence, not after every cleanup.

## 15. Schema migrations are compatibility programs

A migration succeeds only when database state, application versions, background workers, replicas, and rollback/recovery can coexist through deployment.

### Source of truth

Choose one ordered migration authority. ORM schema, generated types, SQL snapshots, documentation, and live introspection may mirror it, but they need parity checks. Do not let two tools both believe they own migration history.

Version every database artifact and keep changes small enough to rehearse, diagnose, and roll forward. [Evolutionary Database Design](https://martinfowler.com/articles/evodb.html) explains the broader practice; GitLab's [migration style guide](https://docs.gitlab.com/development/migration_style_guide/) and [batched background migrations](https://docs.gitlab.com/development/database/batched_background_migrations/) provide production-scale operating examples rather than universal engine rules.

### Expand/backfill/switch/contract

1. **Expand**: add new table/column/index/constraint in a backward-compatible form.
2. **Deploy compatible code**: write old and new or tolerate both shapes.
3. **Backfill**: process stable batches with a checkpoint, idempotency, and validation.
4. **Validate**: counts, constraints, hashes, sampled semantics, and application reads.
5. **Switch**: change authoritative reads/writes and observe.
6. **Contract**: remove old paths later, after rollback window and consumer inventory.

Not every migration needs all phases, but every skipped phase should be safe for a named reason.

### Preflight each operation

Ask:

- Does it scan or rewrite the table?
- Which lock mode and duration can occur?
- Does a default compute every existing row?
- Can the constraint be added/validated separately?
- Can an index be built concurrently or off-peak?
- What happens to old application instances?
- What happens if the process dies halfway through backfill?
- Is rollback possible without lost data?
- Would restore be safer than reverse SQL?
- Which direct/pooled route is valid?
- How will schema and application parity be verified?

### Migration runner ownership

One layer should own the transaction boundary. Migration files that include `BEGIN/COMMIT` while the runner also wraps them can produce surprising behavior. Some operations cannot run inside a transaction; route those through an explicit exception with separate recovery and proof.

Record migration identity, digest, target database/branch, start/end, result, and postconditions. A version ledger without structural verification can lie after manual drift.

### Rollback files

Rollback SQL is useful for additive DDL, but cannot resurrect discarded data or undo externally observed effects. Prefer forward fixes after a production migration when reverse application is riskier. Pair rollback with point-in-time restore/cutover options and state the data-loss boundary.

## 16. Connection management is capacity design

Pooling has two distinct benefits: reuse established connections to amortize setup, and bound connections so excess demand waits or fails under an explicit admission policy. It does not batch queries. Choose pooling, batching/pipelining, or query/index tuning from the measured stage; see [What connection pooling optimizes](runtime-performance-and-storage.md#what-connection-pooling-optimizes) for mechanisms, checkout lifetime, pooler modes and verification. More connections can worsen a saturated database, and shorter acquisition waits alone do not prove better end-to-end performance.

Count pools across processes and instances. A pool size of 25 across 100 serverless instances is not 25 connections. Consider:

- provider/server connection ceiling;
- transaction pooler behavior;
- concurrent active work, not only open clients;
- worker and cron fan-out;
- preview/test branches;
- idle and acquisition timeouts;
- cold start and pool creation;
- statement/session feature compatibility;
- long transactions occupying scarce connections;
- cancellation and broken-connection recovery.

Distinguish:

- connection timeout: could not acquire/connect;
- query timeout: execution exceeded a bound;
- lock timeout/busy: another transaction blocks progress;
- statement cancellation: server execution may be interrupted;
- caller deadline: caller returned, underlying work may continue.

Instrument them separately.

Connection lifecycle is also an ownership decision. A factory may bundle initialization/migrations, per-connection settings, upkeep and recovery. Before making repeated opens lighter, measure those phases and preserve their owners; do not equate a second handle with a second initializer or recovery authority. Use the opening-cost comparison in [runtime-performance-and-storage.md](runtime-performance-and-storage.md) and, for local SQLite, the initialization/runtime boundary in [neon-turso-operating-notes.md](neon-turso-operating-notes.md). A measured no-change result is preferable to unproved infrastructure complexity.

## 17. Maintenance and observability

Diagnose the complete path: connect or pool admission, parse/bind, plan, lock and execution, storage/cache, result transfer, decoding/serialization, and downstream work. Reduce query count and returned data before adding infrastructure. Record a representative baseline, cold/warm state, parameters, volume/skew, before/after plan and latency, correctness result, write/storage cost, rollback, and regression monitor. Use [runtime-performance-and-storage.md](runtime-performance-and-storage.md) for the operating loop.

### Correctness signals

- constraint violations by name;
- idempotency conflicts versus valid replays;
- ledger/projection reconciliation mismatches;
- orphaned foreign references if enforcement is absent;
- tenant-scope denial and cross-tenant test results;
- stuck state transitions and impossible statuses;
- migration version/structure drift;
- backup/restore verification age.

### Performance and capacity signals

- query latency distributions by normalized operation;
- connection use, acquisition wait, saturation;
- lock waits, deadlocks, serialization failures, `SQLITE_BUSY`;
- rows scanned/returned and plan changes;
- table/index bytes and growth rate;
- PostgreSQL live/dead tuples, vacuum/analyze age, replica lag;
- SQLite/Turso WAL/freelist/storage and writer duration;
- cleanup eligibility, deleted counts, truncation/lag;
- queue depth, oldest available job, claim expiry, retry count;
- provider compute, requests, rows read/written, storage, egress, branches/replicas.

### Logs and receipts

Use structured events with operation type, safe public/internal IDs, tenant when appropriate, stage, duration, outcome, retry class, and receipt ID. Do not log SQL parameters indiscriminately; tokens, emails, page content, provider payloads, and connection strings can leak. Hash or redact where correlation is needed.

### Health checks

A `SELECT 1` proves reachability through one route. It does not prove migrations, required extensions, permissions, write capacity, tenant isolation, cleanup health, or critical query performance. Design layered health:

- transport and authentication;
- schema/version and required objects;
- read/write on a safe probe surface where allowed;
- critical dependency/queue freshness;
- capacity and latency;
- business reconciliation.

## 18. Backup and disaster recovery

### Define objectives

- **RPO**: maximum acceptable data loss measured in time or operations.
- **RTO**: maximum acceptable time to restore service.
- **Recovery scope**: full database, tenant, table, row, branch, or accidental migration.

Provider retention must meet the objective. A daily export cannot meet a one-hour RPO. PITR may restore the whole database but not conveniently recover one tenant without reconciliation.

### A complete recovery design

- automated backup/PITR mechanism and current plan entitlement;
- retention and geographic/security boundary;
- encryption and key ownership;
- immutable or protected recovery copies where threat model requires;
- exact restore target and naming;
- credential/connection cutover process;
- dependency and cache invalidation;
- integrity queries and application smoke tests;
- reconciliation of external systems after the restore point;
- rollback from a failed restore/cutover;
- cleanup of old/orphaned temporary targets;
- periodic drills with measured RPO/RTO.

Never test restore by overwriting production. Restore into an isolated database/branch, verify, then practice the cutover decision. “Backups enabled” is configuration evidence; “restore drill passed” is operational evidence.

## 19. Security and privacy

### Least privilege

Separate runtime DML, migration DDL, read-only analytics/support, backup/replication, and operator roles. Do not give the serverless runtime schema-owner privileges for convenience. Rotate and scope credentials through the provider's supported secret system; never store them in migrations, fixtures, logs, or reports.

### Parameterization

Bind values through the driver. Identifiers cannot normally be parameterized, so use fixed allowlists or ORM/schema objects for table/column selection. Never interpolate user-controlled identifiers or fragments. Dynamic sorting/filtering should map an accepted enum to known SQL.

### Sensitive data

Collect the minimum. Decide whether a value must be displayed, compared, searched, or only verified:

- passwords: slow password hash, never reversible encryption;
- tokens/API keys: hash when only verification is needed; encrypt only when later use requires plaintext;
- emails/phones: normalized lookup value plus access controls; hash/HMAC projections when equality without disclosure suffices;
- provider payloads: extract needed fields, retain raw only with purpose and expiry;
- analytics identifiers: pseudonymize and define consent/retention;
- logs/receipts: store safe summaries and reason codes, not secret payloads.

Encryption at rest by the provider does not prevent overprivileged application reads. TLS does not fix secrets in logs. RLS does not fix a privileged bypass role. Security needs layered ownership and tests.

### Untrusted database files and telemetry

A SQLite-compatible database file can itself be untrusted input. If an application opens imported, downloaded, user-controlled, or attacker-modifiable database files, apply current SQLite defensive and schema-trust configuration, resource limits, integrity checks, version updates, and a sandbox appropriate to the threat. Do not enable extensions or trusted schema behavior merely to make an unknown file load. See [SQLite security considerations](https://www.sqlite.org/security.html).

Database logs and traces can leak SQL literals, bound parameters, tokens, connection strings, personal data, or high-cardinality tenant content. Record normalized operation identity, safe object/receipt IDs, duration, rows/bytes, waits, and error class; redact or omit statement text and parameters according to classification. Use [OpenTelemetry database semantic conventions](https://opentelemetry.io/docs/specs/semconv/db/) as a vocabulary, not permission to capture sensitive values, and follow [OWASP Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).

## 20. Testing database behavior

### Schema tests

- expected migrations apply in order from an empty database;
- upgrade from realistic prior versions;
- required tables, columns, types, defaults, constraints, indexes, triggers, extensions;
- ORM/schema mirror parity;
- forbidden drift or missing migration detection;
- rollback or forward-repair behavior where supported.

### Invariant tests

- valid minimum and maximum values;
- null, empty, zero, unknown, and invalid enum cases;
- duplicate natural/business keys;
- foreign-key and deletion behavior;
- cross-tenant relationship rejection;
- illegal state transitions;
- ledger/projection reconciliation.

### Concurrency and idempotency tests

- simultaneous same-key same-payload requests converge to one effect and one receipt;
- same key with different payload is rejected;
- different tenants can reuse a key if scope permits;
- competing balance/inventory updates never go negative or lose an update;
- stale job workers cannot finish a newer claim;
- serialization/deadlock/busy errors retry only the intended operation;
- timeout after commit is reconciled and replayed;
- client crash between database commit and external effect is recovered from outbox/job state.

### Migration tests

- production-shaped row counts and skew;
- old and new application versions during compatibility window;
- lock duration and blocked traffic;
- resumable backfill and partial restart;
- data parity counts/hashes plus semantic samples;
- query plans before and after;
- backup/restore path.

### Cleanup and erasure tests

- only terminal expired rows are selected;
- batch/resume boundaries do not skip or repeat harmfully;
- legal holds/exemptions survive;
- blobs and projections reconcile;
- partial failure resumes from receipts;
- active tenant data cannot be selected by another tenant's erasure;
- storage reclamation is measured separately.

### Test safety

Fail closed when the database URL/environment looks like production. Use synthetic public identities, exact created-row inventories, `try/finally` teardown, and post-test absence checks. Parallel tests need unique tenants/keys and must not share destructive cleanup predicates. Never print the connection string in a failure message.

## 21. Review common race conditions

### Check then insert

**Bad:** select for absence, then insert. Two requests can both see absence.

**Protect with:** unique constraint plus insert/upsert, interpreting the database result.

### Read balance then update

**Bad:** two requests read 10, each subtracts 7, each writes 3.

**Protect with:** conditional atomic update or locked row transaction; ledger and balance update together.

### Select then delete to consume

**Bad:** two consumers both read a one-time token before either deletes.

**Protect with:** atomic delete-returning, conditional claim, or transaction/lock; receipt for uncertain timeout.

### Insert replacement then revoke old

**Bad:** failure leaves two active credentials.

**Protect with:** one transaction and state constraints; idempotent rotation receipt and safe grace policy.

### Revoke old then insert replacement

**Bad:** failure leaves no valid credential.

**Protect with:** same as above; order alone cannot solve atomicity.

### Update then enqueue external work

**Bad:** crash after commit but before enqueue loses the effect; enqueue first can execute before commit or after rollback.

**Protect with:** transactional outbox and idempotent consumer.

### Lease without fencing token

**Bad:** stale worker completes after a replacement worker acquired the job.

**Protect with:** unique claim token/version checked by every heartbeat/finalization.

### Cleanup selects then deletes later

**Bad:** row becomes active or ownership changes between selection and deletion.

**Protect with:** repeat terminal/expiry predicate in conditional delete, or lock/claim a bounded batch.

### Timeout then new retry identity

**Bad:** original commits late and retry duplicates it.

**Protect with:** stable idempotency identity and receipt lookup; label unknown until reconciled.

### Cache/projection updated outside transaction

**Bad:** source changes but projection does not, or projection changes before source commit.

**Protect with:** atomic same-database update or outbox/rebuildable projection plus freshness/reconciliation.

## 22. Recognize design smells without turning them into automatic verdicts

- one giant table with many unrelated nullable groups;
- `metadata` JSON containing tenant, money, state, or foreign identities;
- status strings with no transition owner;
- no primary key or business uniqueness;
- IDs reused across providers without provider/account scope;
- every timestamp stored in a different format;
- amounts with implicit units or floating-point money;
- foreign keys declared but not enforced in SQLite;
- application-only uniqueness across multiple writers;
- broad cascade delete through audit/financial history;
- soft delete without partial uniqueness or query-scoping discipline;
- migrations generated and hand-written by competing systems;
- startup DDL from every application instance;
- interactive transaction around an HTTP/model call;
- caller timeout presented as database rollback;
- retry that generates a new idempotency key;
- unbounded cleanup or one cron launching many write-heavy tasks at once;
- indexes created without query shapes or removed from a short usage window;
- provider backup configured but never restored;
- multi-database dual writes with no outbox or reconciliation;
- test cleanup that could target production or another parallel test.

Each smell is a prompt to inspect evidence. Legacy constraints, scale, or engine features may justify a pattern; record that justification and its guardrails.

## 23. Prioritize recommendations

Use this default order unless the system context changes it:

1. credential exposure, cross-tenant access, or destructive authorization risk;
2. data loss, double spend/effect, impossible state, or unprotected invariant;
3. unrecoverable migration/restore gap;
4. uncertain-outcome retry and job/external-effect loss;
5. retention/erasure noncompliance or unbounded maintenance;
6. connection/writer saturation and production latency;
7. schema authority drift and cold-start operability;
8. query/index inefficiency;
9. naming, organization, and developer ergonomics.

High-severity findings need a narrow safe containment or reconciliation action, not just a future redesign.

## 24. Completion standards

### Designed

The model, invariants, boundaries, transactions, lifecycle, migrations, and recovery are specified with evidence and explicit assumptions.

### Source-audited

Relevant code, migrations, configuration, and tests were traced; no live database claim is made.

### Fixture-tested

Deterministic helpers or schema fragments passed representative local fixtures; provider/runtime behavior remains unproven.

### Test-database-proven

The design or migration passed on an exact non-production engine/provider target with constraint, concurrency, query-plan, migration, and cleanup evidence appropriate to scope.

### Migration-applied

The migration executor recorded success and structural/data readback on the named target. Application/live traffic proof may still be absent.

### Production-verified

The intended version and database identity are proven live, critical application behavior/readback passes, monitoring shows no material regression, and recovery/rollback remains available. Provider acceptance or a green deployment alone is insufficient.

## 25. Primary references

Recheck current versions and provider pages during each run.

- [PostgreSQL constraints](https://www.postgresql.org/docs/current/ddl-constraints.html)
- [PostgreSQL transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html)
- [PostgreSQL explicit locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- [PostgreSQL indexes](https://www.postgresql.org/docs/current/indexes.html)
- [PostgreSQL EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html)
- [PostgreSQL planner statistics](https://www.postgresql.org/docs/current/planner-stats.html)
- [PostgreSQL query path](https://www.postgresql.org/docs/current/query-path.html)
- [PostgreSQL routine vacuuming](https://www.postgresql.org/docs/current/routine-vacuuming.html)
- [PostgreSQL partitioning](https://www.postgresql.org/docs/current/ddl-partitioning.html)
- [SQLite transactions](https://www.sqlite.org/lang_transaction.html)
- [SQLite write-ahead logging](https://www.sqlite.org/wal.html)
- [SQLite foreign keys](https://www.sqlite.org/foreignkeys.html)
- [SQLite query planner](https://www.sqlite.org/queryplanner.html)
- [SQLite ANALYZE and PRAGMA optimize](https://www.sqlite.org/lang_analyze.html)
- [SQLite STRICT tables](https://www.sqlite.org/stricttables.html)
- [SQLite VACUUM](https://www.sqlite.org/lang_vacuum.html)
- [SQLite pragmas](https://www.sqlite.org/pragma.html)
- [OAuth 2.0 Security Best Current Practice](https://www.rfc-editor.org/info/rfc9700)
- [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [OpenTelemetry database semantic conventions](https://opentelemetry.io/docs/specs/semconv/db/)
- [Neon connection pooling](https://neon.com/docs/connect/connection-pooling)
- [Neon branch workflows](https://neon.com/docs/guides/branching-intro)
- [Neon schema diff](https://neon.com/docs/guides/schema-diff)
- [Neon compute management](https://neon.com/docs/manage/endpoints/)
- [Turso TypeScript SDK reference](https://docs.turso.tech/sdk/ts/reference)
- [Turso point-in-time recovery](https://docs.turso.tech/features/point-in-time-recovery)
