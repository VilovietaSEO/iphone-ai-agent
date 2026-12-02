# Operations, evidence and verification

Read for production readiness, instrumentation, realistic tests, rollout, recovery or performance claims. A useful reliability program observes the product journey and important failure modes without requiring a platform team to maintain it.

## Observable behavior

Use existing logging/metrics/activity owners first. Relevant signals include request rate, successful and failed latency, error class, saturation, oldest queue age, work in flight, dependency waits, last meaningful progress, cancellation settlement, children/handles and resource high-water/retained use. Choose what distinguishes this problem; do not instrument every method.

Correlate safe request/job/effect IDs across processes. Use monotonic time for durations and wall-clock timestamps for cross-system events, acknowledging skew. Traces should explain where time went, including queues and adoption. Low CPU is not proof of idle work; missing final output is not proof of a stalled stream. Sample high-volume signals and bound diagnostic retention/cardinality. Keep payloads, keys, hidden reasoning and personal data out of logs by default.

A health endpoint can prove process reachability yet say nothing about blocked useful work. Name whether a probe checks liveness, readiness, dependency access or a complete user operation. Do not make an expensive provider call or full secret-store validation the universal health check.

Google SRE's monitoring guidance emphasizes user-facing behavior and useful signals rather than every internal metric. Apply that principle at the scale of this application, not a mandatory enterprise monitoring stack. Sources are indexed separately.

## Journey-oriented qualification

For the changed capability choose a real sequence: user input, current context/permission, discovery/admission, execution, visible result and saved/recalled state. Include a failure or replay/restart case that can falsify the change. Focused boundary checks complement this journey when they expose a race, malformed frame, resource lifetime or authority regression.

Use production-like prose/data shapes where appropriate, but disposable identities and safe fixtures for mutations. Keep diagnostics outside user memory/history unless the test explicitly needs that path and has cleanup. Tests that merely match wording, source line counts or headings do not prove the behavior. A UI screenshot is appearance evidence, not a provider receipt.

Do not rerun a broad suite merely to check a prompt reference or moved file. Start with the affected owner and widen only for new changes/failures or milestones. When a broader test fails, distinguish missing environment prerequisites, fixture mismatch and substantive behavior. Reproduce on an exact previous source/artifact if attributing the failure to baseline. Report both outcomes, including the impact of any real pre-existing failure.

When startup code, resource lookup or packaging changes, smoke-test the assembled release artifact in a clean location or environment where build-tree paths and developer-only overrides are unavailable. Launch through the supported entrypoint and exercise the first user-visible path that resolves the affected assets. Check the exact launched artifact and any relevant helper. Use an isolated install or disposable environment if replacing a user's live install would exceed scope. [Apple release-build testing](https://developer.apple.com/documentation/xcode/testing-a-release-build)

## A controlled comparison

Record operation and artifact identity, workload/payload, state/uptime, hardware and background work, warm/cold state, timing boundary, sample count and correctness. Include errors and timeouts rather than discarding them. If before/after were not comparable, disclose that and limit the conclusion. Component gains and forecasts do not establish a user-path gain.

A repeated workload can expose costs a fresh-start smoke misses. Match duration and settling conditions for memory; match concurrency and bytes for latency/throughput. If ordinary use is interactive, also check unrelated responsiveness while work runs. A faster failure is not a useful success.

Use temporary profiling code only if existing tools cannot answer the causal question, and keep it outside shipped code unless it serves a continuing operational need. Do not convert one-off scaffolding into a permanent framework by accumulation.

## Delivery proof layers

| Layer | Evidence | Cannot substitute for |
|---|---|---|
| Designed | Reviewable model, invariants, tradeoffs | Implemented behavior |
| Source-audited | Exact path and revision | Running artifact identity |
| Fixture/integration-tested | Exercised owners, inputs, results and failures | Installed/device/provider behavior |
| Workload-measured | Declared representative measurement | Universal performance or indefinite stability |
| Packaged/signed | Successful build, identities, verification | Active installed version |
| Installed-verified | Exact executable/version, authenticated owner and real local path | Remote provider/customer outcome |
| Provider-verified | Target account, operation receipt/readback | Other permissions, accounts, devices or all features |

A test at a stronger layer may still leave other dimensions unproved. Record the exact terminal state rather than compressing all dimensions into “works.”

## Rollout and state preservation

Use existing packaging/deployment scripts and requested delivery skills. Retain a rollback path that is compatible with the current persisted state. Verify the running binary/build, not just the candidate directory; updater/service registration can keep an old helper alive. Authenticate the owner using its supported client; do not manufacture privileged IPC.

Use scoped before/after counts, revisions/hashes or representative readbacks as appropriate. Counts can show missing rows but cannot prove content integrity. Include existing jobs/history and settings in restart verification when affected. Don't query/decrypt production data just to fill a report; use least-sensitive proof.

New dependencies and backward compatibility require an update/retirement owner. A safe rollback must account for state written by the new version and uncertain external effects; restoring a binary does not undo those effects. Reconcile before retrying.

## Recovery, cost and operation

Name the failure to tolerate, detection signal, existing recovery owner, acknowledged durability, restart/failover behavior and recovery objective. Reuse established backup/restore/job-recovery mechanisms. Database-design owns actual storage recovery plans and restore proof. Remote provider state may require a separate reconciliation process and cannot be restored from a local database backup alone.

Track the few costs that dominate: compute/occupancy, egress, retention, retries/duplicate calls and operator time. Set alerts or budgets against product impact and observed capacity, not copied scale thresholds. A solo-maintained service needs a recovery procedure it can actually run; a complex dashboard is not a restore drill.

Close the bounded objective when the journey and relevant failures are proven at the requested layer, with limitations explicit. Keep unrelated findings queued. Do not add extra behavior because an optimization made it convenient.
