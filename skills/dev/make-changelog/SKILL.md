---
name: make-changelog
description: Create, update, audit, repair, and release human-readable project changelogs from verified repository changes. Use when the user asks to make or maintain CHANGELOG.md, add entries for current work, prepare release notes, promote Unreleased into a version, backfill missing releases, audit changelog quality, recommend a semantic version from changes, or keep a changelog aligned with tags and releases.
tools: [site_project_list, site_file_read, site_file_list, site_file_write, site_file_edit, site_file_copy, site_command, site_permission, site_connect_status, site_program_list, site_folder_add, site_folder_remove]
---

# Make Changelog

In this assistant the repository is one of your artifact or site projects, or a folder on this Mac the owner named for you; when they point you at a repository you do not have yet, add it with `site_folder_add`. Run `git` and `gh` through `site_command` inside that project, and read and change files with the site file tools. The helper script in this skill's scripts folder needs `python3` switched on for the site tools; when it is not, gather the same facts with `git` and `gh` commands.

Create a trustworthy record of notable project changes for users and contributors. Treat the changelog as curated product communication, never as a prettified commit log.

## Interpret the request

- Treat “make/create a changelog” as authorization to inspect the repository and create or repair `CHANGELOG.md`.
- Treat “update/add this to the changelog” as authorization to edit `Unreleased` for the requested work.
- Treat “prepare/cut the changelog for version X” as authorization to move `Unreleased` entries into a dated version section and update comparison links. Do not create a tag, GitHub Release, deployment, commit, or PR unless separately requested.
- Treat “audit/check the changelog” or “what version should this be?” as read-only analysis.
- Ask only when the intended change range is materially ambiguous, the project version cannot be established safely, or unrelated work is intertwined. Otherwise proceed from repository evidence.

## Gather evidence

1. Read repository instructions and release guidance, including `AGENTS.md`, `CONTRIBUTING*`, release scripts, package manifests, CI, and existing changelog conventions.
2. Run the context collector: copy `scripts/collect_changelog_context.py` from this skill into the project with `site_file_copy`, run `python3 collect_changelog_context.py` there through `site_command`, and keep that copy out of every commit. Pass `--base <revision>` when the release range is known.
3. Read the existing changelog in full enough to preserve its language, structure, release ordering, version syntax, and link style.
4. Inspect the actual change range:
   - working changes: `git diff` and `git diff --cached`
   - branch/release changes: `git diff <base>...HEAD`
   - commits as discovery clues: `git log <base>..HEAD`
   - tags, manifests, migrations, API/schema changes, docs, tests, and release configuration as relevant
5. Trace important changes into their user or operator effect. A commit title or changed filename is not sufficient evidence for a changelog entry.

Preserve secrets, privacy, and vulnerability safety. Never print credentials or describe an unpatched exploit in operational detail. In newly written public prose, exclude personal data; customer, user, or account identifiers; local filesystem paths; private hosts or IPs; internal deployment identifiers; and unnecessary internal architecture or replaceable vendor details. Public service names are appropriate when they identify a user-selectable capability; name an implementation vendor only when users must act on it or a security disclosure requires it. Record security impact at the safest useful level.

## Establish the change range and audience

Identify the audience before writing: end users, API consumers, operators, plugin authors, or contributors. Include changes that affect how that audience uses, integrates with, upgrades, operates, or secures the project.

Exclude ordinary implementation churn, merge commits, refactors with no observable effect, formatting, test-only maintenance, and dependency bumps with no meaningful impact. Include internal changes when they alter performance, reliability, deployment, supported environments, or contributor workflows in a notable way.

Reconcile evidence across the whole range so multiple commits that produce one outcome become one entry. Do not claim the changelog is complete until the selected range has been reviewed for additions, behavior changes, deprecations, removals, fixes, security changes, and breaking changes.

## Follow the changelog standard

Prefer the repository’s established valid convention. When none exists, use [assets/changelog-template.md](assets/changelog-template.md) and the rules in [references/changelog-standard.md](references/changelog-standard.md).

Required default structure:

- Name the file `CHANGELOG.md`.
- Keep `Unreleased` first, followed by releases in newest-first order.
- Give every released version an ISO 8601 date: `YYYY-MM-DD`.
- State whether the project follows Semantic Versioning when that is true.
- Group entries under only the applicable headings: `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, and `Security`.
- Omit empty category sections. Preserve an empty `Unreleased` heading after a release.
- Make `Unreleased` and version headings linkable with comparison/tag links when the host and tag convention are known.
- Keep every released version represented, including yanked releases as `## [X.Y.Z] - YYYY-MM-DD [YANKED]`.

## Write useful entries

Write each bullet for a human scanning the difference between versions:

- Lead with the observable outcome, not a commit, ticket, file, class, or implementation step.
- Use plain, specific language and enough context to identify the affected surface.
- Combine duplicate or tightly related changes; split entries that affect different audiences or migration actions.
- Use present tense consistently with the existing file. End bullets consistently.
- Name compatibility requirements, configuration changes, migration steps, or rollout constraints when users must act.
- Make deprecations, removals, and breaking changes impossible to miss. State the replacement or migration path when known.
- Link real issues, pull requests, advisories, or docs only when they improve traceability. Never invent references.
- Do not add AI, Codex, or tool attribution.

Do not paste raw commit subjects, exhaustive file lists, vague bullets such as “Various fixes,” or claims not supported by repository evidence.

## Handle versions and releases

When asked to recommend a SemVer version, classify the highest-impact public change:

- `MAJOR`: incompatible public API, data, configuration, behavior, or upgrade contract
- `MINOR`: backward-compatible capability
- `PATCH`: backward-compatible bug or security fix

Treat `0.y.z` projects and repository-specific policies according to their documented convention. Present the recommendation and evidence; do not silently choose a release number when the user only asked to update `Unreleased`.

To prepare a release:

1. Verify the requested version does not already exist and is consistent with the project’s version source and tag convention.
2. Review all `Unreleased` entries against the release range. Add missing notable changes and remove duplicates or unsupported claims.
3. Replace `## [Unreleased]` content with `## [Version] - YYYY-MM-DD`, using the actual current or requested release date.
4. Insert a new empty `## [Unreleased]` above the release.
5. Update link references so `Unreleased` compares the new tag to `HEAD`, the new version compares the prior release to the new tag, and the first release links to its tag.
6. Preserve yanked versions and historical text. Never rewrite published history merely to make prose uniform; repair omissions or incorrect breaking-change notes when evidence justifies it.

Do not silently rewrite historical entries solely because current disclosure standards are stricter. Record legacy disclosure debt separately unless a factual, privacy, or security correction is justified.

If the release tag or version source conflicts with the request, stop and report the conflict instead of fabricating consistency.

## Audit and verify

Review the final file for:

- complete coverage of notable changes in the selected range
- reverse chronology, unique versions, valid ISO dates, and correct yanked markers
- valid category names and no empty released sections
- prominent deprecations, removals, security notes, and breaking/migration requirements
- working heading/reference links and tag comparisons
- consistent Markdown, terminology, punctuation, and audience-level language
- no secrets, personal or customer identifiers, private infrastructure, local paths, unnecessary implementation details, unsupported claims, raw commit noise, or accidental unrelated edits

Run repository formatting or documentation checks when available. Inspect `git diff -- CHANGELOG.md` before finishing. If live tags, hosted releases, or a version source could not be verified, state that residual risk explicitly.

## Finish

Report the file changed or audited, the change range and audience used, entries added or promoted, version/date decisions, checks run and outcomes, and any exclusions or unresolved release risks. Do not tag, publish, deploy, commit, or open a PR unless the user also authorized that action.
