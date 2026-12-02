# Security-preserving system optimization

Read when a hot path involves credentials, signing, identity, permissions, protected files, delegation or tool execution. Performance is a reason to trace checks, not permission to weaken them.

## Identify what each check protects

For each expensive check name the subject, authenticated principal, protected operation, object identity, validity lifetime, failure behavior and verifier. Distinguish package integrity, live process identity, channel/peer authentication, user grant, tenant/subject scope, cancellation, filesystem custody and data integrity. Similar code may enforce different guarantees.

For example, locating a client executable, validating a signed package immediately before spawn, authenticating the current child, and independently authenticating the parent are different operations. An unused duplicate scan in a locating function may be removable when the real operation still performs its required checks. Parent and child checks are not interchangeable simply because both mention signing.

Do not accept a cached status, public manifest hash, path string, PID, tool listing or configuration flag as authority. Bind checks to the actual use and identity required by the existing model. Preserve fail-closed behavior for denied or ambiguous evidence.

## Status and credential use are different contracts

A status display can report unavailable without producing a secret or a grant. It cannot establish credential usability merely from a file's existence, an unlocked keychain, a saved label or a previous success. Metadata can still be sensitive; authenticate its caller through the existing owner before inspecting it.

A negative-only optimization is appropriate only if the owner can prove the same absence/unavailable result without entering the privileged expensive path. Conditions depend on the real store and contract: exact selected root, private controlled parent/directory, no alias, definite absence of all initialization/publication markers, and errors falling through to existing checks. Partial initialization, corrupt/present files, denied access and uncertain roots are not absence. A race can change availability on the next call; it must not grant access or authorize initialization/migration.

This is a candidate pattern, not a universal shortcut. Inspect all callers of the negative result. Initialization, migration, key mutation, revision proof and actual use must preserve their own independent checks. Do not add a negative cache unless its invalidation/freshness is separately justified. Test uncertain and partial states as well as empty ones.

## Filesystem identity and lifecycle

Canonicalization, permissions and owner metadata establish limited facts at an instant. A check followed by opening a replaceable path can race. For a custody boundary, use the platform's existing descriptor/handle-anchored operations and required no-follow/ownership/type rules, then validate the object actually used. Parent components, symlink/reparse behavior and sandbox semantics differ by OS; verify the selected API. Do not claim `O_NOFOLLOW` on the final component authenticates every parent component.

Enumeration can be a cost to remove when the contract asks only whether a directory has a qualifying entry. Preserve filtering, denied/unavailable behavior and selected-root conflict handling. Do not change a contract that requires validating every entry into a first-entry existence test. A filesystem optimization must preserve which fact it proves.

## Secrets and observability

Do not retain decrypted keys to avoid legitimate checks, include values in traces, dump process memory, pass secrets through command arguments or place them in examples. Use the existing credential owner and secure-custody route. Stable nonsecret operation/category IDs and durations usually suffice. Hashing a low-entropy sensitive identifier does not automatically anonymize it.

A memory/packet/heap trace can reveal user content even if source code is public. Start with summary counters and allocation sizes; use stronger capture only within explicit scope and protected retention. Exclude generated secret-bearing artifacts from skill packages and public reports.

## Qualification and scope

Relevant tests can include current versus changed/replaced identity, stale revision, current revocation, wrong actor/root/permissions, symlinks, partial initialization, malformed/oversized frames and cancellation between admission and effect. Use the real public owner with disposable fixtures. Positive and negative results should match the prior contract where behavior change is not authorized.

Do not add another authorization layer, new grant encoding or extra approval-per-edit scheme to a performance repair. Conversely, keep a real pre-existing security failure visible if a baseline comparison reproduces it. It is neither caused nor fixed by an unrelated optimization and cannot be called harmless merely because it is old.
