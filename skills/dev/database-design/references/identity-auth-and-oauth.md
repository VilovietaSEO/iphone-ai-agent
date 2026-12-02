# Identity, authentication, authorization, and OAuth data design

Read this reference when a system contains users, service principals, organizations, invitations, credentials, sessions, API keys, OAuth 2.0, OpenID Connect, password recovery, MFA, or support impersonation. Use it to design durable state and invariants; use current protocol and security documentation for exact endpoint and cryptographic requirements.

## Separate the security domains

- **Identity** names a person, service, device, or workload.
- **Authentication** proves control of a credential associated with that identity.
- **Session management** carries authenticated state between requests and ends it predictably.
- **Authorization** determines which actions the principal may perform.
- **Tenant isolation** prevents a permitted principal from crossing organization or account boundaries.
- **OAuth** delegates bounded authority to a client; it is not a generic login-table pattern.
- **OpenID Connect** supplies an identity layer on top of OAuth and has separate issuer/subject/session semantics.

Do not let one `users` table or bearer-token table stand in for all of these concerns. Produce an identity and access model naming each object, authority, lifecycle, secret-handling rule, and concurrency invariant.

When an application makes formal identity-assurance, authenticator-assurance, or federation-assurance claims, map them to the current applicable standard and verified implementation controls rather than inventing a level from available columns. NIST's current [Digital Identity Guidelines](https://pages.nist.gov/800-63-4/sp800-63.html) and [Federation and Assertions guidance](https://pages.nist.gov/800-63-4/sp800-63c.html) are primary United States federal references; other jurisdictions and sectors may impose different requirements.

## Model principals independently from login identities

A principal is the stable internal actor. A login identity is one way to authenticate or refer to that principal. This separation allows a person to add or remove providers, change email, adopt a passkey, merge duplicate accounts, or recover access without changing every owned row.

Common relational objects include:

| Object | Purpose | Important invariants |
|---|---|---|
| `principals` or `users` | Stable internal actor | Opaque stable ID; explicit active/suspended/deleted lifecycle |
| `external_identities` | Issuer/provider subject binding | Unique by issuer/provider plus subject; provider account scope when needed |
| `contact_points` | Email/phone and verification state | Canonical form, display form, verified time, ownership/reassignment policy |
| `password_credentials` | Password verifier and upgrade metadata | One active policy-defined credential; never store plaintext or reversible password |
| `webauthn_credentials` | Passkey/public-key credential | Unique credential ID; opaque non-PII user handle; sign counter policy |
| `mfa_factors` | TOTP or other second factors | Encrypted seed only when server use requires recovery; lifecycle and last-use evidence |
| `recovery_codes` | One-time recovery material | Store verification digest, consume atomically, replace as a set |
| `sessions` | Server-side authenticated session state | Digest identifier; idle/absolute expiry; rotation and revocation |
| `organizations` | Tenant or collaborative authority | Stable ID and explicit lifecycle |
| `memberships` | Principal-to-organization relationship | Tenant-scoped uniqueness; role/state; invitation and removal provenance |
| `invitations` | Time-bounded membership offer | Digest token; target/scope; one-time atomic acceptance |
| `security_events` | Minimal durable security audit | Append-only, redacted, actor/subject/action/outcome/time |

Do not use a mutable email address as the primary key of a person. Decide whether a verified contact can move between principals, whether aliases compare case-insensitively, and how normalization changes are migrated. A unique normalized email is an account policy, not a universal identity truth.

## Account lifecycle and merge behavior

Define allowed states and transitions for registration, verification, active use, suspension, recovery, merge, closure, soft deletion, hard erasure, and retained audit obligations. State what happens to sessions, credentials, OAuth grants, memberships, content ownership, billing records, and external identities during each transition.

Account merge is a data migration, not a foreign-key update. Before merging:

1. prove control of both identities under an approved policy;
2. choose the surviving principal;
3. find uniqueness conflicts, tenant-role conflicts, credentials, grants, and immutable ledgers;
4. migrate or reconcile owned data transactionally where possible;
5. preserve an idempotent merge receipt and redirect/tombstone that prevents resurrection;
6. revoke or rebind sessions and credentials according to risk;
7. verify no orphan or cross-tenant references remain.

Never silently link an external identity merely because an unverified email string matches.

## Passwords, passkeys, MFA, and recovery

Store password verifiers using a current slow password-hashing function and library-managed salts. Retain algorithm and parameter/version metadata so a successful login can upgrade an older verifier. A pepper, when used, belongs in a separately controlled secret system; losing it has a different recovery consequence from losing the database.

Passkey/WebAuthn credential storage normally needs credential ID, public key, principal binding, relying-party scope, transports or device hints when useful, creation/last-use times, backup eligibility/state if exposed by the implementation, and revoked time/reason. The WebAuthn user handle must be opaque and must not contain personally identifying information.

One-time recovery codes, email verification links, password reset links, and magic links are challenges with the same core requirements:

- high-entropy random secret delivered through an approved channel;
- non-secret lookup identity plus strong digest when plaintext recovery is unnecessary;
- purpose, subject, requested action, issue/expiry time, and attempts;
- one-time atomic consume;
- invalidation or supersession policy;
- rate limiting and enumeration-resistant outward behavior;
- security event without the raw secret.

MFA recovery and factor replacement are high-risk state transitions. Require recent or stepped-up authentication, notify through an independent channel where appropriate, revoke affected sessions, and preserve a redacted event.

Primary guidance: [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html), [Multifactor Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html), and [WebAuthn Level 3](https://www.w3.org/TR/webauthn-3/).

## Session persistence

Store server-side session state when revocation, device management, risk changes, or support investigation must take effect before a self-contained token expires. A session record commonly includes:

- internal session ID and verification digest;
- principal and current tenant context;
- authentication method and assurance level;
- created, last-active, idle-expiry, absolute-expiry, rotated, and revoked times;
- predecessor/successor or family ID when rotating;
- device label and coarse risk metadata only when justified;
- revocation reason and security-event reference.

Rotate the session identifier after login, privilege elevation, recovery, and other fixation-sensitive transitions. Enforce both idle and absolute expiry according to the risk model. Bind or re-evaluate tenant context instead of trusting a client-supplied tenant ID. Do not put bearer credentials in browser local storage when secure cookie-backed session design is available.

Primary guidance: [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

## Authorization and tenant isolation

Model roles and permissions from real actions and resources. Decide whether roles are global, tenant-scoped, resource-scoped, inherited, time-bounded, or policy-derived. Store membership status separately from role where invited, active, suspended, and removed states behave differently.

Trace authorization through:

1. authenticated principal;
2. active session or workload identity;
3. current organization/account membership;
4. permission or policy decision;
5. tenant key in query and mutation;
6. database constraint or RLS defense;
7. cache, job, export, object, and analytics keys;
8. denial and support-access evidence.

Authentication success does not prove tenant isolation. In PostgreSQL, row-level security can provide defense in depth, but table owners, superusers, and roles with `BYPASSRLS` normally bypass policies; test with the exact runtime and migration roles and consider `FORCE ROW LEVEL SECURITY` deliberately.

Primary sources: [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [PostgreSQL privileges](https://www.postgresql.org/docs/current/ddl-priv.html), and [AWS tenant isolation fundamentals](https://docs.aws.amazon.com/whitepapers/latest/saas-architecture-fundamentals/tenant-isolation.html).

## OAuth 2.0 relational objects

Do not start with a `tokens` table. Start with protocol objects and their relationships.

### Clients and redirect URIs

Store client identity, type/authentication method, status, ownership, allowed grant/response types, and other registered metadata. Store redirect URIs as exact registered values in a child relation when there may be several. Do not implement permissive prefix or wildcard matching where exact matching is required.

Client secrets are credentials. Store a verifier/digest when the server only validates them, support key/version rotation, and never log returned plaintext. Public clients do not become confidential because an application bundle contains a secret.

### Grants and consent

A durable authorization grant binds:

- resource owner or subject;
- client;
- authorization server/issuer where multiple exist;
- resource server or audience;
- granted scopes/permissions;
- tenant or organization context where applicable;
- consent/policy basis and version;
- issue, expiry, revocation, and replacement state.

Avoid a single comma-delimited scope string as the only authoritative model when individual scope queries, revocation, or audit matter. A canonical serialized representation may coexist with normalized grant-scope rows.

### Authorization codes

Authorization codes are short-lived, single-use credentials. Bind each code to the grant/subject, client, exact redirect URI, PKCE challenge and method, requested audience/resource, scope, issue/expiry time, and one-time use state. Store only a digest when lookup/verification supports it.

Consume with one atomic conditional operation or a locked transaction that both marks/returns the code and issues the token-family state. Two callers must not redeem the same code. A caller timeout yields an unknown outcome until the code or durable issuance receipt is reconciled.

### Access tokens

Self-contained access tokens may not need a database row for every token, but revocation, session binding, high-risk audiences, proof-of-possession, or audit requirements may justify a token/reference record. Opaque access tokens require lookup state. In either model, bind issuer, subject, client, audience/resource, scope, issue/expiry, grant/session, and revocation semantics.

Store a token digest rather than a raw bearer token when the server only needs equality verification. A short public prefix can support lookup and support workflows without exposing the credential.

### Refresh-token families and rotation

A refresh token is not merely an access token with a longer expiry. Model a family and generations:

- family identity and originating grant/session;
- token generation and predecessor/successor;
- verification digest and non-secret lookup prefix;
- client, subject, audience/resource, and scope binding;
- issued, expires, used, rotated, revoked times;
- reuse/replay detection and family-compromise state;
- rotation idempotency receipt.

Rotate atomically: validate the presented generation, create its successor, mark the predecessor used/rotated, and store the response or issuance receipt in one transaction. Concurrent redemption of the same generation must converge to the defined replay policy. If reuse is detected, revoke or quarantine the family according to the security policy. Do not rely on “insert new then revoke old” or the reverse without a transaction; either ordering can leave two active credentials or none.

### Revocation and introspection

Revocation must have defined propagation and cache semantics. Persist target type, target/family/grant identity, actor/reason, effective time, and event receipt without retaining the raw credential. Introspection answers current token state through a protected route; it should not leak unrelated subject or client data.

Current primary standards: [OAuth 2.0 RFC 6749](https://www.rfc-editor.org/info/rfc6749), [OAuth Security BCP RFC 9700](https://www.rfc-editor.org/info/rfc9700), [PKCE RFC 7636](https://www.rfc-editor.org/info/rfc7636), [Token Revocation RFC 7009](https://www.rfc-editor.org/info/rfc7009), [Token Introspection RFC 7662](https://www.rfc-editor.org/info/rfc7662), and [Authorization Server Metadata RFC 8414](https://www.rfc-editor.org/info/rfc8414).

Use sender-constrained access tokens such as [DPoP RFC 9449](https://www.rfc-editor.org/info/rfc9449) only when the client and resource-server architecture can protect the proof key and validate nonce, method, URI, token binding, replay, and clock behavior. For OpenID Connect logout/session features, model issuer, subject, client, provider session identifiers, and local session linkage according to the selected current OIDC specification; do not equate provider logout with immediate invalidation of every local or downstream session.

## API keys and workload identities

API keys need owner, tenant/project scope, permissions, status, verification digest, display prefix, created/last-used/expiry/revoked times, and rotation lineage. Reveal plaintext once at creation and never store or log it when verification-only use is sufficient. Define whether two keys may overlap during rotation and how a lost creation response is recovered without revealing the same secret again.

Service accounts and workload identities should not masquerade as human users. Give them explicit type, ownership, credential policy, permissions, and audit behavior. Human support actions performed through impersonation or delegated access must retain both the operator and effective subject.

## Required concurrency and abuse tests

Exercise at least the applicable cases:

- simultaneous registration with the same normalized contact;
- provider callback replay and provider identity already linked elsewhere;
- two authorization-code redemptions;
- two refreshes of one token generation;
- timeout after token rotation commit followed by retry;
- recovery challenge replay and superseded challenge use;
- invitation accepted after revocation or tenant removal;
- session use after password reset, factor change, suspension, or account merge;
- cross-tenant membership, object, job, cache, and export access;
- RLS allowed/denied paths using the actual runtime role;
- API-key rotation with a lost client response;
- rate-limit and enumeration-safe behavior without storing raw attempts indefinitely.

Verify one durable effect, defined replay behavior, no raw secret in rows/logs/fixtures, correct family/session revocation, and a redacted security receipt.

## Retention and privacy

Give identity data separate lifecycles: active credentials, expired challenges, revoked tokens, session history, security events, provider payloads, inactive accounts, legal/audit evidence, and deletion tombstones do not need the same retention. Preserve only the minimal non-sensitive receipt required to prevent replay or account resurrection after erasure.

Account deletion must propagate to credentials, sessions, grants, contact points, exports, caches, search, analytics, objects, and backups according to policy. Financial, fraud, or legal records may need anonymization or restricted retention instead of deletion. Treat applicable legal requirements as inputs requiring qualified review, not as claims supplied by a generic schema.

## Identity and access report receipt

For each relevant design, include:

| Object or flow | Authority | Secret/plaintext need | Stable key and uniqueness | Lifecycle | Atomic/race protection | Tenant scope | Retention | Test evidence |
|---|---|---|---|---|---|---|---|---|

Also include a state-transition table for accounts, sessions, challenges, invitations, grants, authorization codes, and refresh-token families. An identity section is incomplete if it names tables but cannot explain compromise, rotation, replay, suspension, merge, recovery, or erasure.
