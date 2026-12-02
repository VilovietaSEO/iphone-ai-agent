# Human Changelog Standard

Use this standard when a repository has no stronger documented convention. It is derived from the user-supplied Keep a Changelog guidance and example.

## Purpose

A changelog is a curated, chronological list of notable changes for each project version. Its job is to help people understand precisely what changed between releases and what they must do next.

It is not a machine-generated commit transcript. Commits document steps in source evolution; changelog entries document noteworthy differences, often synthesized across several commits.

## Required conventions

| Concern | Standard |
| --- | --- |
| File | `CHANGELOG.md` |
| Order | `Unreleased`, then newest release to oldest |
| Release heading | `## [1.2.3] - 2026-07-16` |
| Date | ISO 8601 calendar date, `YYYY-MM-DD` |
| Versioning | State Semantic Versioning usage when applicable |
| Links | Link `Unreleased` and release headings to comparisons or tags |
| Coverage | Include every released version, including yanked releases |
| Empty sections | Omit empty categories; retain the empty `Unreleased` release bucket |

## Change categories

- `Added` — new capabilities.
- `Changed` — changes to existing functionality or supported behavior.
- `Deprecated` — capabilities scheduled for removal; include the replacement and timing when known.
- `Removed` — capabilities no longer available; include the migration path when known.
- `Fixed` — resolved defects with an observable effect.
- `Security` — vulnerability or hardening changes, described without enabling exploitation.

Use only categories that contain entries. Breaking changes usually belong in `Changed` or `Removed`, but prefix or format the entry prominently and describe affected consumers and migration steps.

## Entry quality test

Keep an entry only when it answers at least one audience-relevant question:

- What can I do now that I could not do before?
- What behaves differently?
- What stopped working incorrectly?
- What must I stop using or migrate away from?
- What is no longer supported?
- What security or operational posture changed?
- What compatibility, deployment, configuration, or upgrade action is required?

Prefer one outcome-oriented bullet over several commit-level bullets. Include technical identifiers only when users need them to act or locate the affected surface.

## Anti-patterns

- **Commit-log diffs:** noisy, implementation-shaped, and often meaningless to users.
- **Missing deprecations or removals:** creates surprise breakage during upgrades.
- **Ambiguous dates:** regional formats can reverse month and day.
- **Inconsistent coverage:** trains readers not to trust the changelog as the release record.
- **Vague entries:** “Improvements,” “bug fixes,” or “updates” without affected behavior.
- **False completeness:** treating a generated list or PR title collection as verified release coverage.
- **Hidden breaking changes:** burying required migrations inside ordinary prose.
- **GitHub-only history:** releases are useful distribution artifacts, but do not replace a portable repository changelog.

## Unreleased workflow

Maintain `Unreleased` continuously. It lets users preview upcoming changes and makes release preparation a curation step instead of historical reconstruction.

At release time, move its curated entries into a dated version, add a new empty `Unreleased` heading, and update comparison links. Do not carry empty category headings into the released section.

## Yanked and corrected releases

Keep withdrawn releases visible:

```markdown
## [0.0.5] - 2014-12-13 [YANKED]
```

Correct published changelog history when material information was missing or wrong, especially a breaking change. Preserve the original release identity and avoid retroactive claims not supported by evidence.

## Comparison links

For GitHub-style tags, use:

```markdown
[unreleased]: https://github.com/OWNER/REPO/compare/v1.2.3...HEAD
[1.2.3]: https://github.com/OWNER/REPO/compare/v1.2.2...v1.2.3
[1.0.0]: https://github.com/OWNER/REPO/releases/tag/v1.0.0
```

Adapt the URL and `v` prefix to the actual host and tag convention. Never manufacture a repository URL or tag.
