# Hosts this skill deploys to

Read at Steps 2 and 12, together with [provider-access-contract.md](provider-access-contract.md). A provider is ready only when the run has separately proven account identity,
authentication, credential availability, a project or bucket, public/static-site configuration,
deployment, and a live URL. `scripts/provider_preflight.sh` is a local inventory helper; it is not
proof of any provider state. Every deployment script is idempotent for the local upload, avoids
printing secrets, prints one final `url=<public url> status=<http code>` line, and exits non-zero
unless its intended URL returns 200.

| Host | Script | Public URL shape | Account and credential | Notes |
|---|---|---|---|---|
| GitHub Pages | `deploy_github_pages.sh <site-dir> <repo>` | `https://<owner>.github.io/<repo>/` | `gh auth status` must show a login; the repo is created public under that user | Clean URLs work (`/repo/` serves `index.html`). First build takes 30–90 s; the script polls up to 4 min. Soft limits 1 GB per site, 100 GB per month. |
| Cloudflare Pages | `deploy_cloudflare_pages.sh <site-dir> <project>` | `https://<project>[-xxx].pages.dev/` | Keychain service `cloudflare-api-token` (a user API token with Cloudflare Pages: Edit and Account Settings: Read). The token must see exactly one account, or set `CLOUDFLARE_ACCOUNT_ID` yourself | Cloudflare appends a random suffix when the bare name is taken globally; the script reads the real subdomain from the API. 20,000 files, 25 MiB per file, unlimited bandwidth. Uses `npx wrangler@latest`. |
| Tigris (Fly.io object storage) | `deploy_tigris.sh <site-dir> <slug> [bucket] [keychain-service]` | `https://<bucket>.fly.storage.tigris.dev/<slug>/index.html` | Keychain service `tigris-<bucket>`, account = access key id, password = secret. Bucket must exist and be public: `flyctl storage create -n <bucket> -o <org> -p -y` (capture the printed secret the first time; it is not shown again) | No directory index: links must name `index.html`. Path-style URLs (`fly.storage.tigris.dev/<bucket>/...`) return 403 for anonymous reads; only the virtual-host form is public. 5 GB free, zero egress. Content-Type is set per file by `s3-put-dir.sh`. |
| Vercel | `deploy_vercel.sh <site-dir> <project>` | `https://<project>.vercel.app/` | `vercel whoami` must show a login; the project is created in the CLI's default scope | Free subdomain only. This skill never adds a custom domain. A missing `vercel.json` gets `{"cleanUrls":true}`. Do not run from a directory that already has a `.vercel` link you want to keep; the script copies the site first. |

| Amazon S3 | `deploy_aws_s3.sh <site-dir> <region> <bucket> <slug> <keychain-service>` | `http://<bucket>.s3-website-<region>.amazonaws.com/<slug>/index.html` (or `AWS_S3_WEBSITE_URL`) | AWS CLI login or Keychain pair; the bucket must already have static website hosting, index/error documents, and an intentionally public read policy | AWS signup requires payment verification and can incur charges outside free allowances; do not create a new account or resource without a visible no-charge boundary. S3 website endpoints are HTTP; prefer Amplify/CloudFront when HTTPS is required. |
| Azure Blob static website | `deploy_azure_blob.sh <site-dir> <storage-account> <resource-group> <slug>` | `https://<storage-account>.<zone>.web.core.windows.net/<slug>/index.html` | `az login` must show the intended subscription; static website hosting must already be enabled and expose the `$web` container and `primaryEndpoints.web` | Azure Blob is not the generic S3 route. The wrapper uploads with `az storage blob upload-batch`; verify the subscription and billing scope before creating storage. |
| Google Cloud Storage | `deploy_google_cloud_storage.sh <site-dir> <bucket> <slug>` | `https://storage.googleapis.com/<bucket>/<slug>/index.html` | `gcloud auth list` must show an active intended identity; the bucket must already exist and the objects must be publicly readable | Uses `gcloud storage`, not the S3 uploader. Verify the project, billing account, bucket IAM, and public-read decision before creating or changing anything; this skill does not assume a free tier. |
| Backblaze B2 | `deploy_backblaze_b2.sh <site-dir> <region> <bucket> <slug> <keychain-service>` | `https://<bucket>.s3.<region>.backblazeb2.com/<slug>/index.html` | Keychain pair for a B2 application key with bucket write access; bucket must exist and allow public reads | Signup page currently states no credit card required. B2 is pay-as-you-go after its free allowance, so keep the bucket small and verify billing/usage before deployment. |
| Neon Object Storage | `deploy_neon_object_storage.sh <site-dir> <project-id> <branch-id> <bucket> <slug> [storage-endpoint]` | `https://<branch-id>.storage.c-<N>.<region>.aws.neon.tech/<bucket>/<slug>/index.html` | Neon CLI session or API-key profile; selected project and branch; existing `public_read` bucket; wrapper reads the HTTPS branch endpoint through `neon api` unless explicitly supplied | Live proof on 2026-09-25: HTML, CSS, JS, SVG, JSON, and Markdown returned 200 with correct content types and rendered in Chrome, including a linked hub page adapted to `hub.html?slug=...`. Folder URL returned 404, so links must name `.html`. Free plan currently includes 5 GB Object Storage per project; check current usage and pricing before production. The branch URL changes with branch identity. The tested origin-root `/robots.txt` returned 403; Google treats 4xx except 429 as no crawl restriction, but other crawlers may differ. Verify page robots meta and response headers; a bucket-prefix robots.txt cannot govern the origin. |

| DigitalOcean Spaces | `s3-put-dir.sh <site-dir> https://<region>.digitaloceanspaces.com <bucket> <slug> s3-digitalocean-<bucket>` | `https://<bucket>.<region>.digitaloceanspaces.com/<slug>/index.html` | The user's Thorbit S3 connection is the bucket `local-business-association` in `sfo3`; its key pair is not on this Mac yet and must be stored in Keychain as `s3-digitalocean-local-business-association` (account = key id) before this row works | Paid on the user's side ($5/month), already running the Cabinet Mill Set A hub. Fifth host of the first set. |

## Hosts seen in the field

The Cabinet Mill network (MercySEO, August 2026) used ten hosts, one per site: DigitalOcean Spaces,
AWS S3, Azure Blob, Google Cloud Storage, Scaleway Object Storage, Exoscale SOS, DreamObjects,
Backblaze B2, Oracle Cloud Object Storage, and Hetzner Object Storage. Preserve these as supported
recording targets, but do not call them deployable until their current API, public endpoint, and
billing boundary are verified. AWS S3, Backblaze B2, DigitalOcean Spaces, and selected compatible
stores can use SigV4; Azure Blob needs its Azure-native route; other providers require a provider
adapter or a current compatibility check. The database adapter accepts the fourteen host IDs listed
in `templates/site-record.json` so external sites can be recorded without pretending they are live.

## Registering more hosts

For a new provider, first inspect its current account, billing, upload, public-read, and static-site
documentation. Add a row here only after the route is known, then add a wrapper that prints the same
`url= status=` line and add the host ID to `templates/site-record.json`. Never describe a provider as
free merely because it advertises a trial: record whether a card is required, whether overage can be
charged, and whether the account can pause rather than bill when a limit is reached.

## One site, one host

A business's sites are spread across hosts so its links come from distinct domains. A site is
never mirrored: pick the host in Step 2, deploy there, and add pages to that same folder later.
Every page's canonical is its own URL on its host. On Tigris and other object stores a page keeps
its `.html` in links; on the platforms clean URLs work but the `.html` form also resolves, so links
between pages use the file name everywhere for one rule.

## Cross-linking

The DigitalOcean example this skill imitates links every page to the business site, to the hub and
cluster pages beside it, and to the business's sibling sites on other hosts. Keep
`./cloud-sites/network.json` as the local cache of the database's rows: one row per site (`slug`,
`business`, `topic`, `city`, `host`, `urls`, `canonical`). A new site reads it to build its
sibling block and, after deploying, the siblings' hubs are updated to link back and redeployed.
