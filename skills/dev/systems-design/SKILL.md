---
name: systems-design
description: "Design, audit, diagnose or optimize software architecture and execution across applications, shared backends and services. Use for execution ownership, latency, memory, compute, concurrency, IPC, queues, caching, reliability, security boundaries, modularity, build performance, compatible cutovers and production readiness: 'why is this slow', 'do we have a memory leak', 'should we add a cache or a queue', 'who owns this job', 'is this design ready for production', 'review my architecture'. Routes SQL-specific design to database-design; preserves existing owners and proves the actual journey before claiming improvement."
---

# Systems Design

In this assistant this is a thinking and review skill. You read a system's source only when its repository is one of your projects, and you cannot observe a running system yourself. A measurement, a build or a test named below runs only through `site_command`, when the owner has switched that program on for the site tools; otherwise the owner runs it and sends you the result. Keep what you inspected, what the owner reported and what nobody observed visibly apart.

## Purpose

Design, audit, diagnose or optimize the execution of a real software system. Leave a reviewable account of its owners, request paths, resource lifetimes, failure behavior and tradeoffs, followed by the smallest sufficient recommendation or authorized change and evidence for the outcome. Apply to local applications and shared backends as well as networked services; scale is a constraint to establish, not an excuse to add infrastructure.

## Instruction

- Start with a named user journey or decision and its actual execution path. Preserve the user's architecture and product behavior unless changing them is explicitly in scope. A fast component, tidy tree or successful build does not establish a working journey.
- Use existing owners, queues, contracts and recovery paths before creating replacements. A UI, adapter, transport or projection must not accidentally become a second execution or policy owner.
- Separate observations, hypotheses, forecasts, proposals and proof. Identify the exact source revision, running artifact, environment, workload and measurement boundary. A valid conclusion can be no change or insufficient evidence.
- Treat latency, throughput, memory, compute, I/O, energy, money, correctness and maintainability as related costs. Move cost off a critical path only when its new lifetime, queue and failure behavior are understood; work moved elsewhere is not necessarily work eliminated.
- Preserve independent security checks and current custody/authorization. Remove demonstrably redundant work, not checks whose principal, protected operation or freshness differs. Do not introduce caches, pools, microservices, generic schedulers or policy frameworks merely because they are familiar patterns.
- Keep scope finite. Log adjacent discoveries behind the named outcome. A map is discovery evidence, not a mandate to classify or convert every file. Earn file/process/crate boundaries from actual responsibilities and measured needs.
- `DESIGN`, `AUDIT` and `INCIDENT` are read-only unless the user also authorizes implementation. `AUTHORIZED_CHANGE` permits only the agreed source/runtime slice; installation, production data changes, publishing and provider mutations retain their own authority boundaries.

### Concepts that change decisions

**Ownership:** distinguish the authority that decides whether something may happen, the execution owner that admits/runs/settles it, the source of truth that stores its durable facts, and an adapter that performs platform mechanics or returns observations. One component can hold several responsibilities, but two components must not independently decide the same lifecycle. Trace the real caller; a similarly named legacy handler may still execute.

**Critical path and amplification:** completion is controlled by a dependency chain, not the sum of all concurrent work. Separate queue wait, useful service, validation/preparation, transport and adoption. Count how often each action runs per user operation and how many bytes or retained objects it creates. A cheap operation repeated thousands of times can dominate.

**Resource bound:** name the unit, scope, lifetime, admission and overflow behavior. A queue bounded by item count can still retain unbounded bytes; a bounded queue can have unbounded producers waiting outside it. Peak usage, steady retained usage and cumulative allocation are different measurements.

**Growing collections:** one interactive request must not require transferring or retaining the whole source corpus as it grows. Return the task-required representation with explicit item, encoded-byte and peak-memory budgets at affected boundaries. Systems Design owns enforcement across loading, serialization, queues, transport and client rendering; Database Design owns SQL projections, continuation and derived data integrity. Pagination is insufficient if later stages reassemble everything. Use [Performance and capacity](references/performance-and-capacity.md#bounded-collection-journeys) for the contract and boundary tests.

**Failure and uncertainty:** distinguish timeout, explicit error, accepted cancellation, observed worker exit and durable settlement. A lost response does not prove an effect did not occur. Activity is evidence about progress or liveness, not success or authority to retry.

**Proof:** source reasoning, fixture tests, representative workloads, signed packaging, an installed local journey and a provider/customer outcome establish different claims. Preserve the identity and limits of each. A restart changing memory is not a controlled leak fix; a file split is not a new compilation or runtime boundary.

### Supporting skills and ownership

Read a supporting skill when its slice is needed; do not run every related workflow.

- Investigation: trace unfamiliar behavior and discriminate causes from code/runtime evidence before designing. It supplies investigation, not implementation authority.
- `database-design`: owns relational models, connection/opening lifecycle, queries/plans, transactions, migrations, retention and recovery when storage is involved. Keep the system-level queue/serialization/ownership analysis here; do not relabel those costs as SQL problems.
- Integrations: customer authentication, provider capability/discovery contracts and tool surfaces belong to the design of that integration when one is being designed or changed. Endpoint availability is not proof of conversational invocation or provider completion.
- `mac-development`: supplies native lifecycle/platform guidance for a Mac-specific slice. Keep portable product policy in the chosen shared owner and platform mechanics in narrow adapters; this skill does not prescribe a universal implementation language.
- An execution spec: write one for a substantial accepted implementation that needs exact tasks, files and dependencies. Do not create a separate specification for a small understood fix.
- `make-changelog`, `make-pr`, `make-release`: use applicable delivery owners only for the requested terminal state. None turns an audit into release permission.
- `research-system-architecture-diagram`: use when the owner wants the owners, paths and boundaries drawn as an evidence-labeled diagram.

### References: read only the affected slices

Read each reference whose condition matches the current task before making that
slice's recommendation. Unrelated references need not enter the context.

- [Architecture and boundaries](references/architecture-and-boundaries.md): new designs, ownership disputes, service/process choices, portability or distributed state.
- [Performance and capacity](references/performance-and-capacity.md): latency, CPU, throughput, queueing, repeated setup, caches, I/O or cost.
- [Memory and FFI](references/memory-and-ffi.md): retained/peak memory, background-helper growth, allocation copies, buffers, native bridges or resource leaks.
- [Concurrency, IPC and reliability](references/concurrency-ipc-and-reliability.md): workers, locks, admission, streams, timeouts, cancellation, retries or external effects.
- [Security boundaries](references/security-boundaries.md): authentication, credential/status paths, package/peer identity, filesystem custody or optimization across trust boundaries.
- [Modularity, build and evolution](references/modularity-build-and-evolution.md): file trees, monoliths, shared backends, build/test costs, compatible cutovers or archiving.
- [Operations and verification](references/operations-and-verification.md): instrumentation, packaged startup, production readiness, rollout, recovery, representative tests or performance claims.
- [Qualification scenarios](references/qualification-scenarios.md): cold-review this skill or qualify it against concrete cases; these examples are not completed runtime tests.
- [Primary sources](references/primary-sources.md): verify runtime/platform-specific claims. Inspect the selected version's current official documentation; this index is a starting point, not a substitute for the installed contract.

## Format for Skill Output

Scale the artifact to the decision. A small repair can use concise findings in the existing plan; a larger design or audit can adapt [assets/systems-design-report-template.md](assets/systems-design-report-template.md). Omit irrelevant sections rather than filling them with speculation. Do not create another tracking system.

Lead with mode, named journey, recommendation and strongest proven state. Include applicable owner/trust and path maps, workload and stage/resource costs, important invariants, hypotheses, options including no change, bounded file responsibilities, failure/recovery behavior, verification and residual uncertainty. Mark predicted scale and unavailable evidence explicitly.

Keep a separately addressable note for each workflow stage in the same working artifact: stage/objective, action/output, evidence, `PASS`, `PARTIAL`, `BLOCKED` or `NOT_APPLICABLE`, and next step. You own these notes. Complete the evidence needed for a dependent stage before advancing; changed evidence invalidates dependent conclusions. These are work records, not new product approval gates or a runtime ledger.

## Workflow

### Step 1. Bound the outcome

Produce the named journey or architectural decision, mode, exact system/environment, constraints, observed problem or forecast need, permitted changes and completion condition. Read repository instructions. Record existing dirty work and protected state when edits are authorized. Put unrelated discoveries in the existing backlog. **Evidence/output:** a scope note grounded in the request and repository. **Exit:** the question can be answered without an open-ended repository census.

### Step 2. Map the actual owners and execution path

Trace representative entrypoints through authentication, admission, queues, preparation/validation, state access, computation/provider work, acknowledgment, result adoption and cleanup. Include separate processes, platform bridges, shutdown and background jobs only where they affect the journey. Read the architecture reference and affected technical references. **Evidence/output:** source-linked owner/path/trust map, distinguishing active, fallback, legacy and unknown paths. **Exit:** consequential facts and effects have a named owner or an explicit evidence gap; do not invent unavailable internals.

### Step 3. Establish workload and cause

For an existing problem, capture safe baseline observations and choose the smallest comparison that distinguishes plausible causes. For a new design, declare workload assumptions and sensitivity ranges instead of inventing production measurements. Follow the performance/memory references as applicable. **Evidence/output:** stage/resource measurements, concurrency/payload/lifetime context, supported hypotheses and uncertainties. **Exit:** a causal bottleneck or limiting constraint is supported, or a bounded evidence-limited conclusion explains what cannot yet be known.

### Step 4. Select the smallest sufficient design

Compare repairing/reusing the owner, local responsibility separation, a justified additional boundary, and no change. Evaluate the affected correctness, trust, resource, concurrency, failure, lifecycle and operating costs; do not force every domain into every task. Preserve the user's chosen architecture. **Evidence/output:** decision, expected mechanism and absolute benefit, tradeoffs, invariants and rejected alternatives. **Exit:** the choice addresses the supported constraint without creating an unexplained second owner or speculative infrastructure.

### Step 5. Define the bounded change

For a proposal, produce a reviewable plan. For an authorized change, identify exact files/responsibilities, contract compatibility, state preservation, handling of failure/restart/uncertain effects, rollback and realistic verification. Use the modularity/evolution reference for cutovers and archives. Keep archive code outside active build, packaging and AI/tool discovery. **Evidence/output:** bounded change contract in the existing plan or accepted spec. **Exit:** implementation can proceed without guessing ownership, deleting history or silently enlarging scope.

### Step 6. Apply only authorized changes

Skip as `NOT_APPLICABLE` for design/audit-only requests. Implement the bounded change through existing owners; preserve unrelated edits and provider/data authority. Use existing compiler/test tools and a narrow feedback loop. Revisit the design if implementation disproves its assumptions; do not patch around the contradiction or weaken checks to obtain green results. **Evidence/output:** scoped diff and appropriate local checks with failures disclosed. **Exit:** the accepted source slice is reviewable or the blocker/recovery is explicit. Production mutation and release are separate decisions.

### Step 7. Verify the claimed outcome

Cold-review against the original journey, invariants and relevant failures. Run substantive integration/end-to-end checks for the changed owner; add small boundary checks where they distinguish a real regression. Repeat representative performance measurements on the actual changed caller/artifact when claiming that layer. Follow the operations reference. **Evidence/output:** correctness/failure and before/after records, source/build/installed/provider identity, saved state readback, and remaining gaps. **Exit:** the requested outcome or partial result is reviewable and every claim is limited to exercised evidence. Do not label a failing broader suite green because selected checks pass.

## Final Verification

- Can the map explain who decides, executes, persists, retries, cancels, settles and recovers each important action? Is any former owner still reachable?
- Does the recommendation remove the identified cost or merely move it into a queue, background loop, cache or different process? Are absolute savings meaningful at the observed rate?
- Are resource bounds expressed in useful units with lifetimes and saturation behavior? Are producer waits, buffers, process counts, disk retention and dependency limits included when relevant?
- For growing collections, do measured database pages, API responses, buffers and client adoption stay within their declared budgets? Have an oversized individual record and downstream reassembly been checked, with explicit continuation/overflow and complete-versus-partial results?
- Are authorization, current custody, output completeness, ordering and durable-effect semantics preserved? Does unknown remain distinct from absent, denied and failed?
- Are measurements comparable or their differences disclosed? Are source organization, build feedback, live allocations and whole-process footprint kept distinct?
- Have the actual user path, a relevant failure and restart/recovery been exercised at the claimed layer? Were original-state data and compatible clients preserved?
- Does every new boundary, cache, queue or abstraction have a concrete job and operating owner? Can unused complexity be removed from the proposal? Have adjacent discoveries stayed outside closure?

## Report Format or Wrap-Up

State the result first. Summarize what changed or was recommended, why it matters, how it was verified and material limits. Link the existing plan/report and important files. Distinguish designed, source-audited, fixture-tested, workload-measured, packaged, installed-verified and provider-verified. Include precise residual failures and the next justified action; do not present a written design or validated skill as proof of production behavior.
