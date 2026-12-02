# Modularity, build feedback and compatible evolution

Read for file trees, large modules, portability, build/test cost, replacing legacy owners or archiving. Organize around responsibilities; avoid a pre-drawn tree that rewards filling files.

## A useful file tree

Let entrypoints, domain owners, persistence, transports, platform adapters and tests reflect the repository's established conventions. Keep one implementation authoritative for each lifecycle. Prefer explicit dependencies and narrow interfaces; duplicated models, generic `utils` dumping grounds, cyclic imports and platform policy leaking into shared code deserve inspection.

A module earns separation when it has a coherent contract/lifetime, independently understandable responsibility, stable dependencies or measured change/build burden. A large file is a discovery signal, not a defect by line count. Tiny files can create navigation and dependency overhead. Measure the hot work before restructuring its entire neighborhood.

Show only affected destinations and why each exists. Do not classify every portable behavior as an obligatory conversion task. Distinguish files retained temporarily for compatibility from active alternate owners.

## Keep three kinds of boundary distinct

| Change | Can improve | Does not itself prove |
|---|---|---|
| Move test/helper code to sibling source files | Editing, responsibility clarity, reviewability | Smaller compiler target, less runtime RAM or faster link |
| Separate library/crate/package/target | Independent dependency/build/test scope | Faster total build or less duplicated codegen |
| Move execution to another process/service | Lifecycle/privilege/crash boundaries | Lower total resource use or simpler operations |

File movement must preserve public import paths, relative includes/resources, test module identities, conditional compilation and feature behavior. Visibility should be the narrowest needed to preserve the contract. Avoid creating a public API merely to place code in another file. For pure moves, byte/body comparison and type checking help distinguish relocation from accidental logic changes; those checks do not prove all runtime behavior.

## Measure the developer feedback path

Separate dependency acquisition, type checking, code generation, linking, signing/packaging, installation and test execution. Capture both cold and normal warm-edit paths where relevant. Preserve incremental/shared caches; do not clean target directories as a routine agent loop. Avoid concurrent compilers competing for the same cache and machine resources.

Select the cheapest check that answers the question. Type/reference checks need not build an entire unit-test executable. In Cargo, a runtime filter on a library test does not avoid compiling that test target. A named integration target avoids that unit-test bundle but still builds its library/dependencies and may be expensive itself. Verify the real target graph and features.

Use the repository's existing fast loop and affected integration targets; reserve broad checks for justified milestones. Do not suppress private test discovery or declare full-suite success from a selected target. A stale test fixture should be fixed with its original semantic value preserved; a real baseline failure should remain explicit.

Crate/package extraction is justified by repeated measured cost or a genuine reusable boundary, not a test count threshold. Consider dependency fan-out, generic monomorphization, features, link/debug settings and build scripts. Cargo's current build-performance guide offers options with tradeoffs; do not adopt nightly tools, reduce debuggability or add a build system without measuring the actual workflow.

## Move ownership without losing state

First trace active callers, contracts, source of truth, durable jobs/history, recovery and platform effects. Define the new owner's compatibility behavior before cutting over. A shared backend can keep narrow native adapters; moving wrappers does not mean deleting platform capabilities used by the canonical owner.

Prefer a bounded cutover for one named responsibility. Retain stable IDs, revisions, schedules/clock state, job claims, receipts, history and credential references according to the existing model. A re-created job is not necessarily the same job; a fresh state store can silently lose recovery. Read/write compatibility, replay and mixed-client behavior need proof.

If temporary dual reading/writing is unavoidable, name the canonical owner, divergence detection, rollback and removal condition. Do not accidentally leave two schedulers or two retry/effect owners. A conversion is incomplete when old callers still execute substantive policy even if the main path forwards correctly.

## Archive outside active products and harnesses

Archiving preserves source for future study; disabling handlers or refusing stale calls may leave them compiled/discoverable. Inspect build targets, glob patterns, resources, generated catalogs, installers, dynamic loading, test fixtures and AI/tool discovery. Remove archived execution from all active entrypoints and shipping targets, while keeping historical receipts and data interpretable. Do not use symlinks or wrappers that quietly reconnect the archive to the product.

Choose an existing archive convention outside app/runtime/discovery roots. Record former purpose, last active version, replacements and any intentionally unavailable capability. Keep the archive as history, not a second maintained owner. Do not build a permanent archive enforcement framework for a one-time move unless a concrete recurring failure justifies it.

## Verification that earns closure

Use compatibility and restart journeys to prove ownership: existing jobs/history load, one action executes through the canonical owner, old entrypoints are absent from active discovery/builds, platform adapters still function, and failures reconcile without duplicate effects. Exact source hashes or build target inspection can prove exclusion; they do not prove live capability. Keep rollout and user-device proof separate.

When the requested outcome is complete, queue remaining portable owners instead of enlarging the cutover. A discovered dependency enters scope only when it blocks correctness of the named retirement.
