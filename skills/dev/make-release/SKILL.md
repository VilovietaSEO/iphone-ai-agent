---
name: make-release
description: Take a pull request or merged change through a complete, verified software release. Use when you are asked to release, ship, cut a version, merge and publish a PR, finalize a changelog, create or push a release tag, publish packages or a GitHub release, or verify the resulting deployment. Handles both open and already-merged PRs, follows repository-native release automation, and resumes partial releases safely.
tools: [site_project_list, site_file_read, site_file_list, site_file_write, site_file_edit, site_file_copy, site_command, site_permission, site_connect_status, site_program_list, site_folder_add, site_folder_remove]
---

# Make Release

In this assistant the repository is one of your artifact or site projects, or a folder on this Mac the owner named for you; when they point you at a repository you do not have yet, add it with `site_folder_add`. Run `git` and `gh` through `site_command` inside that project, and read and change files with the site file tools. The helper script in this skill's scripts folder needs `python3` switched on for the site tools; when it is not, gather the same facts with `git` and `gh` commands.

Turn an approved change into a traceable release. Scout the repository and live hosting state, use its native conventions, and verify every irreversible transition instead of treating a successful command as proof.

## Operating contract

- Treat an explicit request to **make, cut, publish, ship, or release** as authorization for the normal merge, tag, package/release publication, and deployment actions required by the discovered release path.
- Treat requests to inspect, plan, or assess readiness as read-only. Do not infer release authorization from them.
- Before the first irreversible action, report the PR, proposed version, merge method, publish targets, deployment target, and unresolved risks in commentary. Proceed without a redundant confirmation when the release request is explicit and the target is unambiguous.
- Stop for direction when multiple PRs or products are plausible, a breaking-version decision is materially ambiguous, required credentials or approvals are unavailable, or repository policy conflicts with the requested action.
- Never bypass branch protection, required checks, unresolved blocking reviews, registry safeguards, or deployment gates.
- Never merge unrelated local work, force-push protected branches, reuse an existing release tag for different content, overwrite an immutable package version, or conceal failed verification.
- Keep all AI/vendor attribution out of commits, tags, changelogs, release notes, PR messages, and package metadata. Do not add Codex, Claude, generated-by, or AI co-author footers.

## Identity

Attribute release commits and annotated tags to the owner, under the Git name and email set for the repository; do not rewrite global Git configuration. Verify author and committer/tagger metadata after creation.

Do not claim cryptographic signing unless a configured GPG/SSH signing key was actually used and verified. Follow a repository signing requirement when present; otherwise use an annotated tag when the repository has no stronger convention.

## Workflow

### 1. Build the release map

Copy `scripts/collect_release_context.py` from this skill into the project with `site_file_copy`, run `python3 collect_release_context.py --pretty` there through `site_command`, and keep that copy out of every commit. Then scout beyond the script:

- Read repository instructions and release documentation.
- Inspect the target PR, full base-to-head diff, commits, checks, reviews, unresolved threads, mergeability, and preview deployment.
- Inspect version sources, changelog format, prior tags/releases, package registry settings, release workflows, deployment provider linkage, and rollback guidance.
- Determine whether versioning happens on the PR branch, after merge, through Changesets/Release Please, or entirely in CI.
- Identify every publishable unit in a monorepo; do not assume the root package is the release unit.
- Check the worktree for concurrent or unrelated changes. Prefer a clean temporary worktree when the current worktree is dirty.

Read [references/release-standard.md](references/release-standard.md) before choosing a version or performing any mutation.

### 2. Establish resumable state

Classify the release as one of:

1. PR open; release metadata unfinished.
2. PR open; release metadata ready.
3. PR merged; tag absent.
4. Tag present; release/package publication incomplete.
5. Published; deployment pending or unverified.
6. Fully released and verified.

Record the base SHA, PR head SHA, intended merge SHA when known, current version, proposed version, tag, and publish/deploy targets. Re-check live state before each transition. If an expected artifact already exists, verify it and resume; do not recreate it blindly.

### 3. Choose the version

Honor an explicit version first, then repository automation/configuration, then the project’s established versioning convention. For SemVer repositories:

- Breaking public behavior or required migration: major.
- Backward-compatible user-facing capability: minor.
- Backward-compatible fix, security patch, documentation, or internal maintenance: patch.

For `0.x`, CalVer, multi-package, prerelease, or channel-based repositories, follow observed project convention rather than imposing generic SemVer. Compare the proposed version with registry and Git tags so it is strictly new. Explain the choice briefly.

### 4. Finalize release material

If the repository expects release material in the PR, update only the target branch:

- Bump every canonical version source and generated lockfile that project tooling owns.
- Finalize the changelog in the existing format with user impact, fixes, breaking changes/migrations, and issue or PR references.
- Generate concise release notes from the actual diff and merged scope, not commit subjects alone.
- Run repository-native version/changelog commands where available.
- Commit intentionally under the owner's own Git name, verify metadata, and push without AI attribution.

Do not manually edit version or changelog files when Release Please, Changesets, semantic-release, or another configured system owns them. Drive and verify that native path instead.

### 5. Pass the release gate

Require:

- Target PR is not draft unless the release workflow itself changes that state.
- Required CI checks pass on the final release head.
- No merge conflict or unresolved blocking review remains.
- Required tests, build, lint/type checks, migrations, security checks, and package dry-runs pass according to repository policy.
- Preview or staging verification passes when available, especially for UI, auth, billing, schema, queue, privacy, or deployment changes.
- Release notes disclose known residual risk rather than converting it into a pass.

Use specialized CI or review-feedback skills when installed. Push fixes to the PR branch, wait for the new checks, and repeat the gate. Do not merge a stale SHA that predates the verified checks.

### 6. Merge or confirm merge

If open, use the repository’s required merge method. Otherwise prefer the method established by recent merged PRs; use squash only when no convention exists and the PR is a focused change. Preserve the intended title and release traceability.

If already merged, confirm the PR number, base branch, merge timestamp, merge commit SHA, and that the merged tree contains the intended PR head. After any merge, fetch the base branch and verify the remote merge SHA before tagging. Verify the resulting commit attribution and report any identity mismatch immediately.

### 7. Tag and publish

Follow the repository-native order because some workflows trigger on merge, tag, or GitHub Release publication.

- Create a tag only on the verified release commit.
- Match the repository’s tag prefix and monorepo naming convention.
- Prefer an annotated tag unless the repository uses signed or CI-generated tags.
- Push the tag once and verify the remote tag resolves to the intended commit.
- Publish only configured artifacts: GitHub Release, npm/PyPI/crate/container packages, binaries, or other discovered targets.
- Use registry dry-runs/package inspection where supported and verify the published version, digest, provenance, and public metadata afterward.
- Never print tokens or secrets, disable provenance/security controls, use force flags to replace a release, or silently publish from an unclean tree.

If CI owns publishing, trigger or observe the native workflow and verify its outputs. Do not duplicate the CI publication manually.

### 8. Verify deployment

Use the installed deployment-verification skill when available. Prove all of the following:

- The expected provider/project/environment received the release.
- The deployment completed successfully and serves the released commit or immutable artifact.
- Build and runtime logs contain no release-blocking failure.
- The public URL and critical health/user flow work.
- Database migrations, queue consumers, scheduled jobs, or package availability are verified when in scope.

For GitHub-triggered hosting, correlate PR merge SHA, tag/release SHA, provider deployment metadata, and live response. A green GitHub check alone is not deployment proof.

### 9. Close out

Return:

- PR and merge SHA.
- Released version and tag.
- Changelog/release URL.
- Published artifacts and immutable identifiers.
- Deployment URL, environment, and commit/digest evidence.
- Verification commands/checks and results.
- Any rollback point or residual risk.

Only say the release is complete when merge, version, changelog, tag, publication, and required deployment verification are all complete. If stopped, name the exact completed stage and the safest next action so `$make-release` can resume idempotently.
