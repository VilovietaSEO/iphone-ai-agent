# Practical PR Standard

Use these gates to decide whether a pull request is ready. Adapt commands and repository-specific requirements, but do not weaken the evidence labels.

## Readiness gates

| Gate | Required evidence |
| --- | --- |
| Purpose | One-sentence outcome plus an explanation of why the change is needed |
| Scope | One coherent outcome; unrelated work excluded; base/head identified |
| Diff review | Final branch diff inspected for accidental files, secrets, debug code, and scope drift |
| Verification | Exact commands and outcomes; required local checks pass or limitations are explicit |
| CI | Required checks pass before ready/mergeable status is claimed |
| Risk | Failure modes, rollout/rollback, compatibility, and data effects addressed proportionally |
| Record | Assumptions, decisions, known limitations, and follow-ups written on the PR |
| Review | Self-review always; human review when available and valuable; required human review for high-risk changes when a collaborator can provide it |
| Authorship | New commits authored and committed under the owner's own Git name; no Codex, Claude, bot, or AI attribution in commit messages or PR copy |

## Authorship and signatures

Use the owner's own Git name, as set for the repository, as the author and committer name for new commits. Reuse the locally configured Git email only when present; do not expose it in ordinary output or invent a replacement.

Audit the complete base-to-head commit range before publication. If older in-scope commits have another author/committer name or prohibited attribution, do not silently rewrite them; report the mismatch and obtain authorization for history editing.

Keep commits and PR descriptions free of AI co-author trailers, generated-by messages, promotional footers, and bot signatures. The human author owns the final diff and description after review.

Do not confuse these concepts:

- **Authorship:** the Git author/committer identity shown in commit metadata.
- **Sign-off:** a `Signed-off-by` trailer asserting the Developer Certificate of Origin; add it only when explicitly required and only for the human author.
- **Cryptographic signature:** GPG, SSH, or S/MIME proof that may produce GitHub’s “Verified” badge; require a configured valid key and verify the resulting commit.
- **PR creator:** the GitHub account used to open the pull request; this is controlled by the authenticated GitHub session, not by PR body text.

## Description by change type

### Bug fix

State what users or systems observed, the root cause, why the fix addresses that cause, and the regression test. Distinguish the symptom from the cause.

### Feature

Lead with user impact and the new behavior. Give end-to-end testing steps, note rollout or flag behavior, and include UI evidence when the user-visible surface changes.

### Refactor

Explain the complexity or duplication removed, identify the behavior intended to remain unchanged, and cite tests or comparisons that support behavioral equivalence.

### Breaking change

Put the warning before the ordinary summary. Name affected consumers, required migration steps, compatibility window, deployment order, rollback constraints, and any data transformation.

## Testing instructions

Write “how to test” for a human following the PR, not only for the author’s shell history. Include:

1. prerequisites, flags, seed data, accounts, or environment constraints
2. exact user or API steps
3. expected observable result
4. relevant automated commands and their outcomes
5. limitations, unavailable environments, or checks that remain pending

For a UI change, include screenshots, a recording, or a preview link that demonstrates the changed states. Cover responsive or error states when they are material. Do not attach sensitive customer data.

Link related issues or tickets when they exist so the requirement is traceable. Never create a fake issue reference to satisfy the template.

## Scope test

Keep changes together when they share a single user/developer outcome and must ship or roll back together. Split them when they:

- solve independent problems
- can ship or roll back independently
- mix mechanical refactoring with behavioral change in a way that hides either diff
- touch unrelated systems with different verification or reviewer needs
- would be easier to understand as a dependency chain of small PRs

Small is a reviewability property, not an arbitrary line-count limit.

## Review policy for a one- or two-person team

### Self-review is always required

Read the rendered PR body and the final diff after commits are complete. Check the changed behavior, failure paths, test quality, deployment effects, and accidental contents. Record the result honestly.

### Human review is recommended for high-risk work

When the second developer is available, request their review for:

- authentication, authorization, secrets, or security boundaries
- billing, payments, credits, or financial calculations
- destructive writes, migrations, irreversible data changes, or recovery logic
- production infrastructure, deployment, networking, or queue semantics
- public API or persisted contract changes
- broad refactors whose correctness is hard to establish through tests

Do not block routine, reversible, well-tested work merely to imitate a larger organization. Do not label an AI pass or the author’s own pass as independent peer approval.

## CI policy

Build and test every pushed commit when the repository supports it. Required checks should cover the risks present: formatting/lint, types, unit tests, integration tests, build, security scanning, and live/system tests where mocks are insufficient.

- Open a draft if CI is pending and a PR artifact is useful.
- Keep it draft if required checks fail or material questions remain.
- Investigate warnings; document a justified exception rather than silently ignoring it.
- Do not spend reviewer attention on known mechanical failures unless review is specifically needed to diagnose them.

## Ownership without bottlenecks

Use `CODEOWNERS` only where automatic routing adds safety. Avoid making one person the permanent critical path or sole holder of system knowledge. Prefer risk-based review requests, clear documentation, and shared ownership for a very small team.

## PR as the durable record

Keep decisions and conclusions on the PR. If discussion occurs in a call, chat, or meeting, add a concise PR comment explaining the decision, reason, and any follow-up. A future reader should understand why the implementation changed from its initial direction.
