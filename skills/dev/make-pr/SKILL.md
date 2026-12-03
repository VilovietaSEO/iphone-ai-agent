---
name: make-pr
description: Prepare, verify, publish, and document focused GitHub pull requests from local Git work. Use when the user asks to make, create, open, prepare, publish, or ready a PR; turn current changes or commits into a PR; assess whether work is PR-ready; or establish a practical PR workflow for a solo developer or very small team.
tools: [site_project_list, site_file_read, site_file_list, site_file_write, site_file_edit, site_file_copy, site_command, site_permission, site_connect_status, site_program_list, site_folder_add, site_folder_remove]
---

# Make PR

In this assistant the repository is one of your artifact or site projects, or a folder on this Mac the owner named for you; when they point you at a repository you do not have yet, add it with `site_folder_add`. Run `git` and `gh` through `site_command` inside that project, and read and change files with the site file tools. The helper script in this skill's scripts folder needs `python3` switched on for the site tools; when it is not, gather the same facts with `git` and `gh` commands.

Turn local work into a focused, evidence-backed GitHub pull request. Optimize for a solo developer with an occasional collaborator: require honest self-review on every PR, use human review where it adds real safety, and keep merging outside the workflow unless the user explicitly asks.

## Interpret the request

- Treat “make/create/open a PR” as authorization to inspect the repository, isolate the intended scope, commit it, push the branch, and create the PR.
- Treat “prepare a PR” as authorization to make the local branch PR-ready, but stop before push or PR creation unless the request clearly includes publishing.
- Treat “is this ready for a PR?” as read-only review.
- Never treat PR creation as authorization to merge.
- Ask only when intended scope is materially ambiguous, multiple unrelated changes are intertwined, destructive history editing is required, or the target/base cannot be inferred safely.

## Gather context

1. Read repository instructions and relevant contribution guidance, including `AGENTS.md`, `CONTRIBUTING*`, `.github/PULL_REQUEST_TEMPLATE*`, `CODEOWNERS`, and CI definitions when present.
2. Run the context collector: copy `scripts/collect_pr_context.py` from this skill into the project with `site_file_copy`, run `python3 collect_pr_context.py` there through `site_command`, and keep that copy out of every commit.
3. Inspect the actual diff, not only file names or commit messages:
   - working changes: `git diff` and `git diff --cached`
   - committed branch changes: `git diff <base>...HEAD`
   - commits: `git log --oneline <base>..HEAD`
4. Determine the remote default branch and PR base. Respect an explicit user target.
5. Check `gh --version` and `gh auth status` before relying on GitHub operations.

Do not print secrets. If a diff appears to contain credentials, tokens, private keys, `.env` contents, or sensitive customer data, stop publication and report the file path plus a masked explanation.

The context collector is only the deterministic inventory layer. Use AI reasoning to scout the repository for the meaning of the change: read the diff, call sites, adjacent domain code, relevant tests, history, issue context available in the repository, CI requirements, and deployment or migration surfaces. Infer the problem, solution, risk, and appropriate verification from evidence; do not merely paraphrase file names or diff statistics. Keep scouting repository-local unless the user supplies or requests external issue, documentation, deployment, or product context.

## Establish one coherent scope

Apply the cohesion test: every included change should support one outcome that can be explained in a single sentence. Include tests, migrations, docs, generated artifacts, and compatibility changes that are necessary for that outcome.

- Exclude unrelated work. Never use `git add -A` in a mixed worktree without confirming the entire tree is in scope.
- Prefer explicit paths or patch staging.
- Do not split merely because a diff is large; split when changes have independent purposes, risk profiles, rollback paths, or review audiences.
- If unrelated work can be cleanly excluded, proceed without interrupting the user. If changes are intertwined and intent is unclear, ask before staging.
- Preserve all user work. Never discard, overwrite, reset, or rewrite unrelated changes.

## Prepare the branch and commits

1. Never commit directly to the remote default branch. Create a `work/<short-kebab-slug>` branch when needed, unless repository or user conventions specify another prefix.
2. Fetch the base before claiming the branch is current. Do not rebase, force-push, or resolve non-trivial conflicts without explicit authorization.
3. Stage only the intended files.
4. Enforce the human authorship policy below before committing.
5. Use one or more commits whose messages explain coherent steps. Do not squash or rewrite existing commits unless asked or required by a stated repository policy.
6. Re-run the context collector and inspect the staged/final diff before committing or pushing.

## Enforce human authorship

Attribute new commits to the owner, under the Git name set for this repository, never to Codex, Claude, an AI agent, or a bot identity.

1. Check that a Git name and email are set for this repository. If either is missing, stop and ask the owner for the name and the GitHub-associated email to use; never invent one.
2. Set them for this repository only, with `git config user.name` and `git config user.email`, and create commits under that identity. Never rewrite global Git configuration.
3. Verify each new commit with `git show -s --format='%an%n%ae%n%cn%n%ce%n%B' HEAD` while avoiding unnecessary email disclosure in chat. Confirm the author and committer names are exact and the message has no prohibited attribution.
4. Before push, audit every commit in the PR range with `git log <base>..HEAD --format=fuller`. Require the owner's name as author and committer and reject Codex, Claude, bot, or AI attribution in messages. If an existing commit fails, stop and request permission before rewriting or replacing history.
5. Do not add `Co-authored-by`, `Signed-off-by`, `Generated-by`, “Created with,” or similar Codex/Claude/AI attribution unless the user explicitly requests a legally meaningful human sign-off. Never add an AI identity as author, committer, co-author, reviewer, or PR footer.
6. Write the PR title and body in Alex’s authorial voice without promotional AI disclosure or tool branding. Scan the final title and body for prohibited attribution before creation.

Distinguish authorship from cryptographic signing. A GitHub “Verified” badge requires valid GPG, SSH, or S/MIME signing configured for Alex’s account. Do not claim a commit is cryptographically signed or verified merely because the author name is correct. If the user explicitly requires verified signatures, inspect signing configuration and stop for setup when no valid key is available.

## Verify proportionally to risk

Run the repository’s relevant checks and record exact commands and outcomes. Prefer focused tests first, then required lint, typecheck, build, integration, migration, or live-system checks dictated by repository instructions and the changed surface.

- Never convert “not run,” “blocked,” “mocked,” “pending,” or “failed” into a pass.
- A PR may be opened as draft with incomplete checks when that creates a useful collaboration artifact; state the limitation prominently.
- Treat auth, permissions, billing, destructive data operations, database migrations, deployment infrastructure, public API contracts, and security boundaries as high risk. Require stronger verification and recommend the occasional collaborator’s review when available.
- Read [references/pr-standard.md](references/pr-standard.md) for the readiness gates and risk guidance.

## Perform the self-review

Review `git diff <base>...HEAD` as if it came from someone else. Check for:

- scope drift, accidental files, secrets, debug code, and commented-out experiments
- correctness, failure paths, boundary validation, and backward compatibility
- missing or misleading tests
- schema, migration, API, configuration, deployment, observability, and documentation effects
- assumptions that should be made explicit

Fix clear in-scope problems and rerun affected checks. Do not fabricate a second reviewer. For a solo developer, record this as self-review; for a high-risk change with a collaborator available, request their review.

## Write and publish the PR

Use the repository template when one exists. Otherwise start from [assets/pull_request_template.md](assets/pull_request_template.md). Write for a future maintainer:

- Use a concise, outcome-oriented title.
- Explain the context: what problem this solves and why it matters now.
- State the solution, important assumptions, and intentional exclusions.
- Give reproducible testing steps a reviewer can follow, plus exact automated commands and honest outcomes.
- Add screenshots, recordings, preview links, or before/after evidence for visible UI changes. If evidence cannot be produced, state why.
- State risk, rollout/rollback needs, known limitations, and follow-up work.
- Link the issue or story when one exists; do not invent one.

Classify the dominant change type and tailor the description:

- **Bug fix:** explain the symptom, root cause, fix mechanism, and regression proof.
- **Feature:** explain user impact, new behavior, and end-to-end verification.
- **Refactor:** explain what was simplified and the evidence that observable behavior did not change.
- **Breaking change:** put a prominent breaking-change and migration section at the top, including affected consumers and rollback constraints.

For mixed PRs, choose the dominant type and explicitly call out secondary effects. See [references/pr-standard.md](references/pr-standard.md) for the full writing standard.

Push with upstream tracking and create the PR with `gh pr create --body-file <file>` or an available GitHub connector. Use a temporary body file so Markdown has real newlines.

Create a draft when required checks are pending/failing, the change has unresolved questions or TODOs, scope is still evolving, or the user asks for a draft. Otherwise create it ready for review. For solo routine changes, a completed self-review plus passing required checks is sufficient for ready status; peer approval is not a fictional gate.

After creation, inspect the rendered PR and check CI. Do not claim CI is green until the required checks actually pass. Keep consequential discussion and decisions on the PR; summarize any off-PR conversation there.

## Finish

Report:

- PR link, title, base/head, draft or ready status
- included scope and intentionally excluded work
- commit(s) created
- checks run, their outcomes, and CI state
- review recommendation and residual risks

Do not merge, delete branches, or clean unrelated working-tree changes unless separately authorized.
