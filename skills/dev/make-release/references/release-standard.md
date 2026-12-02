# Release standard

Use this reference to resolve version, changelog, publication, and verification decisions after repository-native policy has been inspected.

## Precedence

1. Explicit user target/version/channel.
2. Repository instructions and protected-branch policy.
3. Native release automation and manifest configuration.
4. Established tags, releases, changelog, and merged-PR convention.
5. This fallback standard.

Never mix two release systems. If Changesets, Release Please, semantic-release, GoReleaser, Cargo release tooling, or a provider workflow owns a stage, let it remain the owner.

## Version decision

Use the public contract, not diff size:

| Change | Default SemVer impact |
| --- | --- |
| Required consumer migration, removed API, incompatible schema/protocol | Major |
| Backward-compatible product feature or public API addition | Minor |
| Backward-compatible bug/security fix | Patch |
| Refactor, tests, docs, build-only change | Patch when a release is required |
| Preview candidate | Existing project prerelease convention |

For a mixed PR, choose the highest impact. Treat `0.x` breaking behavior according to the repository’s history; many projects increment minor rather than major. For independent monorepo packages, release only affected publishable packages and update dependents as required by their range policy.

## Changelog standard

Follow the existing heading and link style. When no changelog exists and repository policy permits creating one, use Keep a Changelog structure:

```markdown
## [1.2.3] - YYYY-MM-DD

### Added
- User-visible capability.

### Fixed
- User-visible failure and outcome.

### Changed
- Material behavior or operational change.

### Migration
- Required operator or consumer action.
```

Include only headings with content. Put breaking changes and migrations first. Describe outcomes rather than file names. Reference the PR and issues when the project does so. Never add AI attribution.

## Release gate

Block release for:

- Required check failure, merge conflict, blocking review, or stale verified SHA.
- Unexplained version disagreement among canonical manifests.
- Existing remote tag or registry version pointing to different content.
- Missing migration/rollback instructions for a breaking data change.
- Missing credentials, wrong provider/project mapping, or unverifiable production target.
- A dirty tree that would contaminate release artifacts.
- Evidence of leaked credentials or sensitive data.

Warnings may be carried only when repository policy allows them, user impact is understood, and the release notes state the residual risk.

## Merge and tag integrity

- Capture PR head and base SHA before merge.
- Verify required checks apply to the final PR head.
- Fetch after merge; do not tag a stale local branch.
- Resolve the tag locally and remotely and compare it to the verified release commit.
- Verify annotated tagger and release-commit attribution are the owner's own Git name unless repository automation necessarily owns the commit/tag. Report automation ownership explicitly.
- Treat an annotated tag as attributed, not cryptographically signed. Verify cryptographic signatures separately with `git tag -v` or the repository’s signing mechanism.

## Publication evidence

Prefer immutable evidence:

- GitHub Release URL and tag SHA.
- Registry package version plus integrity hash/provenance.
- Container digest rather than a mutable image tag.
- Deployment ID plus commit SHA and environment.
- Migration ledger/version plus target database branch/environment.

Do not use a command exit code as the only proof. Query the destination after publication.

## Deployment evidence

Verify provider mapping before deployment. Then prove build success, intended commit/artifact, environment, and one critical live behavior. Expand verification for high-risk boundaries:

- Auth: authenticated and unauthorized paths.
- Billing: non-destructive test-mode transaction or metering evidence.
- Database: schema/version and a real read/write path on the intended environment.
- Queues: delivery and persisted downstream effect.
- UI: deployed route and relevant viewport/interaction.
- Package: install/import or executable smoke test from the registry artifact.

If production verification could mutate customer data or incur material cost, use a safe test account/path or stop and request the missing authority.
