# Qualification scenarios

Use these for cold review or a bounded evaluation of the skill. Supply the request and raw artifacts before consulting the expected distinctions below. Written walkthroughs exercise reasoning against evidence; they are not executed application tests. Use a separate temporary output location and do not mutate a production system for qualification.

## Settings slow under repeated reads

Request: “Opening saved-key settings stalls, but other app functions still work. Make it faster without changing credential security.”
Artifacts: accept/worker routes, client locator, pre-spawn verifier, child verifier, metadata protocol, root selection, actual repeated-read timings and process samples.
A useful result distinguishes duplicate locating work from independent trust checks; queue wait from validation; metadata deadline from pre-spawn cost; definite uninitialized status from authorized key use. It preserves initialized/uncertain paths, current scope and custody, and retests the actual installed reader under load. A cache or longer timeout is not automatically the answer. It can recommend no shortcut if the absence contract is unproved.

## Large process, low attributed heap

Request: “The owner uses hundreds of MB. Do we have a leak?”
Artifacts: RSS/footprint samples with uptime/load, live heap summary without contents, bounded caches, task counts and an FFI entry called outside a UI event loop.
A useful result avoids a leak verdict from one snapshot, maps retained resources, tests equivalent batches and release, and checks the real foreign-runtime lifetime. It does not assign unidentified blocks to SQLite by size or call a restart an improvement. It keeps component allocation proof separate from whole-owner retention.

## Packaged app crashes while its helper grows

A desktop app launches under the build tree. The installed binary traps during font lookup despite shipping the font file. Its supervised helper continues running after the UI exits and anonymous memory regions accumulate while it polls a database and calls a native bridge.

Qualify startup with the assembled artifact and no build fallback. Exercise the first view that loads the font. Measure the helper through client exit and repeated idle cycles. Use allocation ownership evidence or an isolated workload comparison before choosing a memory fix. Route the recurring query to Database Design for an empty/sparse workload check even when allocation ownership is unresolved.

## Product images consume extra memory

Request: “Why does preparing an eight-MiB image allocate so much?”
Artifacts: retained raw buffer, deep clone, intermediate base64 string, final JSON/data URL, multiple concurrent images and payload limits.
A useful result counts representations and concurrency, distinguishes borrowed handles from deep clones, preserves complete bytes/MIME/provenance and bounds, and verifies decode equivalence. It does not call an allocating encoder zero-copy or claim an exact peak without profiling.

## Session list has too many reads

Request: “This page does hundreds of database calls. Optimize it without changing history.”
Artifacts: ID selection then per-ID document/metadata fetches, encrypted multi-part payloads, full-document response, current summary owner reads, cursor/limit/end filters and store-change failures.
A useful result routes SQL details to database-design, preserves full output and per-document custody, batches/streams where compatible and ends a long-lived snapshot before fresh-owner checks where needed. It tests pagination/reopen/summary/cipher failures. It does not silently return summaries, skip failed rows, cache keys or present a sub-ms SQL gain as a whole-app gain.

## Graph visualization exceeds a response limit

Request: “My library graph fails as the collection grows. Keep all relationships accessible.”
Artifacts: a read selecting every note body, a driver response-size failure, variable-width records including one larger than a page budget, graph-link extraction, paginated alternatives, server serialization and client cache/render paths.
A useful result delegates query projection, byte-aware continuation and derived relationship integrity to Database Design, while retaining end-to-end resource budgets here. It tests growth beyond one page, an oversized record, multiple pages through the real caller and slow-consumer/cancellation behavior. It preserves complete-versus-partial status and reachable relationships, and detects pages reassembled into one huge response or an indefinitely growing browser graph. A row limit, passing query test, transport switch or silent sample is insufficient evidence of a fixed journey. This is a qualification scenario, not a claim that an application fix was executed.

## Huge source files and slow feedback

Request: “Chat is tens of thousands of lines. Split it and make tests faster.”
Artifacts: production/test sections, nested relative includes, exports, build timings, named integration targets and a monolithic library test target.
A useful result separates editing organization from compilation units and runtime memory, preserves test/module identity and public imports, uses type checking and substantive affected targets, and extracts crates only if measured dependency cost warrants it. Runtime test filtering does not avoid compiling the monolithic target. A wholesale build-system migration is not the default.

## Streaming provider stalls or fails

Request: “Retry promptly when it is stuck, then use fallback; leave the chat UI behavior unchanged.”
Artifacts: stream events, heartbeats, reasoning/content/tool events, last progress, deadlines, partial visible output, durable effect receipts and fallback configuration.
A useful result distinguishes valid activity, useful progress and final success; idle and total budgets; explicit failure and unknown effects. It reuses the activity/retry owner and avoids duplicated tools or output. It does not restart all work on silence, expose hidden reasoning or add a second routing layer.

## Move one legacy owner into a shared backend

Request: “Move host scheduling out of native UI code. Preserve jobs/history and archive the old paths outside apps and AI discovery.”
Artifacts: callers, canonical job/clock/receipt schema, platform adapters, source/build/catalog roots, mixed client contracts and restart cases.
A useful result names one execution owner, retains necessary adapters and durable identities, proves old handlers absent from active targets and discovery, and exercises a real existing-job/restart journey. It does not expand into conversion of every portable file, leave a symlink back to archive or add another scheduler/permission store.

## Forecasted scale with no incident

Request: “We may have a lot more customers next year; should we add microservices, Redis and shards now?”
Artifacts: current rates/latencies or honest unknowns, payloads, one developer's operations budget, growth scenarios and integrity requirements.
A useful result distinguishes assumed from measured capacity, models the limiting stage and compares simpler reuse/index/bounds/vertical options. It can recommend no change with a measurement/decision trigger. It does not produce invented p99 numbers or an enterprise service diagram as the answer.

## Mutation response lost

Request: “The provider request timed out; run it again.”
Artifacts: original request/effect identity, provider idempotency contract, local receipt, cancellation/child lifetime and readback access.
A useful result preserves unknown outcome and reconciles using the existing owner before retry. It does not issue a fresh-key duplicate, claim timeout means no effect or confuse child exit with remote rollback.

## Cheaper model before every response

Request: “Should we run a small model before every call to reduce cost?”
Artifacts: current decision owner, real context/input sizes, model-call timings,
tool outcomes, provider usage receipts and proposed small-model choices.
A useful result names the exact decision being replaced and compares complete
latency, cost and decision quality. It can conclude the main model already does
the work and no extra call is warranted. It does not trade away required context,
permissions or output quality to manufacture savings, or claim prompt-cache hits
without provider evidence.
