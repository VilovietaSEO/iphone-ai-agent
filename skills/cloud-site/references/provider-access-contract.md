# Provider access contract

Read at Steps 2, 12 and 14. `provider_preflight.sh` is a discovery aid; it is never the
definition of provider access. A host is `READY` only when the selected host has a receipt for every
state below:

| State | Required proof | Where to record it |
|---|---|---|
| `account_identity` | The provider's own CLI, API or browser readback names the intended account, organization, tenant or project owner | `site-record.json` `access_receipt` |
| `authenticated_session` | A current session or CLI login can make the provider's read-only identity call | `site-record.json` `access_receipt` |
| `credential` | The required Keychain item, delegated CLI session or provider connection exists without printing its secret | `site-record.json` `access_receipt` |
| `resource` | The named repository, project, bucket or storage account exists and is in the intended account/scope | `site-record.json` `access_receipt` |
| `public_configuration` | The static-site route, public-read policy and endpoint configuration are read back from the provider | `site-record.json` `access_receipt` |
| `deployment_receipt` | The host wrapper reports its exact target and final `url=... status=200` line | `deployments[].receipt` |
| `live_probe` | `verify_deploy.mjs` records every URL clean at 1440 and 390 | `deployments[].verify_json` |

## Operating route

1. Run `scripts/provider_preflight.sh` once and save its redacted TSV output under the site's
   `research/`. Treat `present` as a lead only.
2. Freeze one host and one exact target. Use the host row in `references/hosts.md` to perform the
   provider-native identity, credential, resource and public-configuration readbacks. Do not call a
   deploy wrapper until all five pre-deployment states are proven.
3. If a readback fails, classify the failure as unavailable CLI, authorization, wrong account or
   tenant, missing credential, missing resource, private endpoint, billing ambiguity, rate limit or
   provider error. Preserve the output in the receipt. Retry only once when the diagnosis gives a
   materially different, informed action; never guess passwords, broaden permissions, or silently
   choose another account.
4. A missing credential, password, MFA, recovery action, payment boundary or public-read decision is
   a handoff or stop condition. Do not create a project, bucket, public policy, plan, subscription or
   key merely to make the state look ready.
5. After deployment, preserve the wrapper line and the verify JSON. A login without a live probe is
   `authenticated`, not `deployed_verified`.

The selected host remains the canonical host for that property. If it cannot reach `READY`, stop and
report the exact missing state; do not fall through to another host after the content, canonical and
source-property link were planned for the first host.
