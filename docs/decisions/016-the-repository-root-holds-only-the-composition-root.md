# 016. The repository root holds only the composition root

## Context

The root held 70 JavaScript files, including application modules, tests for individual domains and compatibility entry points. The composition root also owned Messages intake. Two of the largest files combined several jobs, making it hard to trace an operation to its owner.

## Decision

Keep `main.mjs` and its two end-to-end tests at the root. Put other modules in domain folders with their tests. Name operations with a verb and a noun, and name state holders for what they hold. Each domain README explains its files and terms.

Call canonical modules directly and remove the compatibility shims. Extract Messages intake and split the packet store at its existing boundaries. Ship these mechanical changes together and document the later orchestrator splits separately.

## Consequences

Imports and source paths change. The release keeps the same CLI and tool behavior. Git records the moves so contributors can follow earlier revisions. The private assistant follows this layout, and its release uses the same domain boundaries.
