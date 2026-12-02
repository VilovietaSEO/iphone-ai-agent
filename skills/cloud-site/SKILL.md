---
name: cloud-site
description: Build and operate unique, source-linked sites for a real local business across free or explicitly approved cloud hosts, including GitHub Pages, Cloudflare Pages, Tigris, Vercel, Neon Object Storage, Amazon S3, Azure Blob, Google Cloud Storage, Backblaze B2, and other object-storage hosts. Each property gets its own decision-led content, source-property link, design plan, page-qualities audit, live verification, and database record. Use for "make a cloud site", "cloud stack", "set up cloud hosting", "deploy to S3 / Azure Blob / Google Cloud / Backblaze", "backlink site on github pages / cloudflare pages / vercel", or "which cloud providers are ready". Not for fictional brands, Next.js routes, custom domains, unapproved paid resources, or mirroring one page to several hosts.
---

# Cloud Site

## Purpose

Build a network for a real business out of small cloud properties: each property is one folder on
one host about one service or decision in one city, with unique, fact-based content, a visible link to
the verified source property, an index page and decision-specific cluster pages at the standard of
the Fernhollow proof, and sibling links inside its deployment set. Facts come through MCP Scraper
with a provenance row each, the page is planned and audited with page-qualities, the existing
Fernhollow design example is used as a mechanism reference rather than a template, and every site
and page is recorded in the project database so a later run can add a distinct decision or start the
next property on the next host.

## Instruction

- Every fact on the page is real and traced. `facts.json` follows `templates/facts.json`: a value
  without a provenance row (tool or URL, capture date, artifact path) is not a fact and is removed or
  listed as pending. Nothing is invented for a real business: no reviews, numbers, credentials, marks,
  hours, prices, photographs or platform presence that the evidence did not show. When a niche
  convention (a review strip, a badge bar) has no client proof, the page refuses it with a reason
  instead of faking it. `fictional` is `false` for a real business and the page never carries a
  fictional disclaimer that would undercut a real one.
- The design authority is `page-qualities` (`${CODEX_HOME:-$HOME/.codex}/skills/page-qualities/`). This skill does not
  restate its frame, qualities, ledgers or measurements; it invokes them in `PLAN` mode before the
  build and `AUDIT` mode after, and treats the Fernhollow worked example and source in that package as
  the bar for craft: a two-hue system with the brand's own accent, seams mediated by scarce rhyming
  devices, bands as one doubt with a payoff, the phone as its own composition, floors measured. The
  content shape follows the DigitalOcean example this skill imitates: a long, specific answer to the
  visitor's questions about the service in that place, in the business's own facts, with the
  business's real contact, hours, social profiles and site linked, plus sibling pages on other hosts.
- This is link building, and the link is the by-product. The product is a credible, independent
  buyer's guide on a trusted domain that resolves to one business entity: third-party voice, no
  "we", no promotion, decision-shaped sections, answer-engine openings, one owned concept, the same
  entity facts everywhere (`references/writing-intent.md`). Each site lives on exactly one host, so the
  business's sites spread across distinct domains; a page is never mirrored to a second host, because
  a copy with a cross-domain canonical carries no link and a copy without one is duplicate content.
  Every page's canonical is its own URL. Every page links the business website with a descriptive
  anchor that names the service and place, links the business's real profiles from the facts, links
  its own index and cluster pages, and links the business's sites on the other hosts, which link back.
  Sites are built in deployment sets of five, one host each, and sibling links stay inside the set.
  The Cabinet Mill network (ten sites, two sets, a map asset, a client report) is the measured
  example, described in `references/page-anatomy.md`: a hub, two cluster pages, the money site, the
  profiles, and the four sibling hubs of the same set. Read
  [references/content-property-contract.md](references/content-property-contract.md) before assignment
  and again at the content/build gates. A property has a stable `property_id`; every page has its own
  `content_id` and `decision_id`; every page has a visible, descriptive, absolute link to the verified
  source property's exact URL. `check_source_property.py` is a hard gate. Unique content is earned by
  page-specific questions, research, outline, title, H1, Quick Answer and FAQ, then proved with
  `check_overlap.py` against the source-property topic page and every available sibling page. Only the
  declared shared block may repeat. A source-property link never authorizes copying its copy, layout,
  images or claims.
- A finished Cloud Site is intended to be eligible for search discovery. Set
  `site-record.json.search_visibility` to `index_follow` and put exactly one
  `<meta name="robots" content="index, follow">` in each HTML page. This is an explicit
  publishing setting: the build check rejects `noindex`, `nofollow`, and `none`, and live verification
  checks the HTML, `X-Robots-Tag`, and self-canonical URL. A duplicate proof or preview may use
  `noindex, nofollow`, but it is not a completed Cloud Site and must not be recorded as verified.
  Positive directives make a page eligible; they do not prove that a crawler discovered or indexed it.
  `robots.txt` applies at the host root. A file placed inside a Neon bucket/site prefix cannot set
  origin-wide crawl rules; inspect the live host-root response instead of claiming control over it.
- Provider readiness is a state machine, not a login flag. Read [references/provider-access-contract.md](references/provider-access-contract.md): record account identity, authenticated
  session, credential presence, project/bucket, public/static-site configuration, deployment receipt,
  and live URL verification separately. Run `scripts/provider_preflight.sh` and then the provider's
  authoritative CLI, API, or browser readback; never infer a bucket, billing state, or public endpoint
  from a successful login. Use the user's requested email only at runtime and never bake personal
  addresses, payment data, OAuth URLs, tokens, or keys into this package. Deploy only to free
  subdomains or explicitly approved free-tier endpoints in `references/hosts.md`,
  with the scripts in `scripts/`. Never add a custom domain, upgrade a plan, create a paid resource,
  or accept a charge. A card may be entered only when the user has separately approved that exact
  no-charge signup and the provider presents a free-tier path; stop before any paid confirmation,
  trial conversion, or usage-based resource creation. Never print a secret: credentials come from
  Keychain by service name and CLI logins. A deployment publishes a real business's information
  publicly; the invocation that asked for the page to be deployed is the authorization, and a run
  asked only to build stops before Step 12.
- Run from any folder. The working folder is `./cloud-sites/<slug>/` under the current directory with
  `research/`, `facts.json`, `plan/`, `site/`, `captures/` and `site-record.json`; `./cloud-sites/
  network.json` holds every page deployed from that folder. Scripts that need Playwright resolve it
  from `CLOUD_SITE_PLAYWRIGHT_PROJECT`, else the current directory if it has `node_modules/
  playwright`, else `~/Desktop/bn-designer`; record which one was used. MCP Scraper calls cost credits
  and browser runs take minutes; batch what can be batched and never repeat a paid call whose artifact
  is already on disk. Scripts move bytes and count; the operator decides. Which questions the page answers, which proof
  is strong enough, what the brand's accent is when the site's CSS is ambiguous, whether a page passes
  the audit, and which host is canonical are judgements written into the ledgers with their evidence,
  never delegated to a script. Public research follows [references/research-route-contract.md](references/research-route-contract.md): MCP Scraper first, Codex native browser second, and native web search third for discovery only. Record the route, frozen query or URL, access depth, artifact and failure state; snippets never become evidence.
- The database is the record of what exists. One project per business in the `database` skill's lab
  (`prj_<business>`, canonical domain the business website); one `cloud-site` output per site, read
  through `search_project_data` and written through that skill's ingestion contract with the
  registered `cloud-site` adapter. `./cloud-sites/network.json` is only a local cache of the same
  rows. Co-invoking this skill with `database` authorizes ingesting this run's own package; creating
  the business's project needs the literal `create project` intent in the request, and when it is
  absent the run stops at Step 2 and asks for it rather than inventing a project.

## Prerequisite Context

Before research or any external mutation, assemble the current context in
`research/context-manifest.json` from [templates/context-manifest.json](templates/context-manifest.json).
The manifest binds the assignment, authority, Database project and siblings, source-property URL,
research receipts, provider states, design evidence and completion state. It is a run receipt, not a
replacement for the authoritative artifacts it names.

- **Assignment:** business identity, exact source-property URL, topic/service, city and region, page
  type, ultimate action, `NEW_SITE` or `ADD_PAGE`, deployment set, requested host and requested actions.
- **Existing network:** Database project resolution, current cloud-site rows, sibling sites, prior page
  questions/decisions, shared blocks and content IDs. `network.json` is only a cache after Database
  readback; it is not enough to establish current state.
- **Evidence:** full Maps/profile response, full source-site/topic extraction, brand tokens, profiles,
  owned media and rights, facts with provenance, and explicit pending or contradictory claims.
- **Demand and design:** frozen queries and question IDs, page-specific decision, niche record, Page
  Qualities PLAN inputs, brand dark/accent/type, asset jobs, mobile/desktop plan and Fernhollow difference
  ledger.
- **Provider and completion:** preflight signal, selected host, account/session/credential/resource/
  public configuration receipts, billing boundary, and the current state of each artifact.

Context is acquired through the ordered routes in [references/research-route-contract.md](references/research-route-contract.md):
MCP Scraper first, Codex native browser second, and native web search third for discovery only. Use
provider-native readbacks for access, Page Qualities for design judgment, and Database readback for
project/persistence claims. Missing context narrows or blocks the affected lane; it is never filled by
snippets, guessed identity, stale cache, or a successful login alone.

## Authority and Capability Ownership

Record the run lane in the context manifest:

- `BUILD_ONLY` permits read-only research, local files, content/design work and local audits; it stops
  before Step 12.
- `DEPLOY` permits the selected provider upload and URL-binding work only after all provider and page
  gates pass. It does not authorize account creation, plan changes, payment, or credential recovery.
- `DATABASE_INGEST` permits this run's validated `cloud-site` package to enter the already-resolved
  project through the `database` adapter and exact readback. It does not authorize unrelated historical
  ingestion or website changes.

The capabilities have separate owners. MCP Scraper acquires public evidence; `database` resolves and
records project-scoped outputs; `page-qualities` owns niche/design PLAN and AUDIT judgment; local files,
Playwright and the Codex browser provide observations and captures; this skill owns cloud-site property
identity, provider-specific wrappers and URL binding. In a larger release workflow, `deploy-verify` may
consume this skill's passed content/provider gates for generic hosted proof, but it must not trigger a
second deployment. `reference-led-web-design` is optional deeper research/design context, and
`create-purposeful-images` is conditional for a non-photographic illustration only. Alex Skill Maker,
`record-decision`, `make-changelog` and `claude-codex-parity` maintain this package; they are not runtime
dependencies for building a site.

## Evidence and State Contract

Every receipt names its route or tool, frozen URL/query or target, artifact path, capture time, access
depth, cost boundary and result. Keep partial and failed receipts. The context manifest may summarize
them, but `facts.json`, source captures, provider receipts, Page Qualities ledgers, deployment receipts,
verify JSON and Database readback remain the evidence owners.

Use these states deliberately: `unresolved`, `partial`, `researched`, `fact-traced`, `planned`, `built`,
`audited`, `staged`, `deployed`, `live-verified` and `database-recorded`. A later state requires the
evidence named in `## Final Verification`; a local artifact, HTTP 200, provider login or Database row
alone does not promote a weaker state.

## Format for Skill Output

Create or update `./cloud-sites/<site-slug>/` with the durable evidence needed to resume the work:

- `research/` route receipts, source captures, query artifacts, and the redacted provider-preflight TSV.
- `research/context-manifest.json` binding the current assignment, authority, project, evidence,
  research, provider, design and completion states.
- `facts.json` with provenance for every accepted fact.
- `plan/ledgers-plan.md` and `plan/ledgers-audit.md` with the unique decision map, Page Qualities evidence,
  measurements, repair history, and Fernhollow difference ledger.
- `site/` with the index, decision-specific pages, and assets; every page carries its property/content/decision
  IDs and the exact visible source-property link.
- `captures/` with source-link, overlap, voice, audit, and live-verification receipts.
- `site-record.json` and the enclosing `network.json` cache with host, access, deployment, research-route,
  content, design, search visibility, and verification states.

The wrap-up must distinguish researched, fact-traced, planned, audited, deployed, live-verified, and database-
recorded states. Report failed or skipped routes and providers instead of silently treating them as complete.

## Workflow

### Step 0. Classify the request and initialize context

0.1 Select a primary lane in the context manifest—`BUILD_ONLY`, `DEPLOY` or `DATABASE_INGEST`—and
list any additional authorized lane in `requested_actions`. Record the requested actions and
`no-charge-only` boundary; no lane authorizes
account creation, payment, credential recovery or unrelated Database work.

0.2 Create the run folder and its `research/` directory if absent, then copy
[templates/context-manifest.json](templates/context-manifest.json) to `research/context-manifest.json`.
Fill the assignment fields from the request, and record the source property, topic, city, mode and
requested host before writing copy.

0.3 Resolve the Database project and current sibling rows read-only when the run will use project
context or ingestion. Record the exact resolution/readback artifacts; do not treat an absent or stale
`network.json` cache as authoritative.

0.4 Run `${CODEX_HOME:-$HOME/.codex}/skills/cloud-site/scripts/provider_preflight.sh` once when deployment is in scope, save its redacted TSV, and
record it as a lead only. Mark every unknown, partial and blocked context field before proceeding.

### Step 1. Fix the assignment and open the working folder

1.1 Read [references/content-property-contract.md](references/content-property-contract.md). Confirm the
source property is the authoritative business-owned website, not a sibling cloud property, and stop if
it cannot be named or verified.

1.2 Assign a stable `property_id` for this host/site and a distinct `content_id` and `decision_id` for
every page. Initialize `site-record.json.research_routes` with the primary and ordered fallbacks, then
append actual route receipts as research runs.

1.3 Record the business (name and location, or website), the service or topic, the city and region, the
page type (`commercial` when the job is a call or a form, `editorial` when it is an answer that
links to the business), and the ultimate action. Record the mode: `NEW_SITE` when this topic gets its
own folder on a host, `ADD_PAGE` when a cluster page joins a site the business already has. Form the
site slug as `<topic>-<city>-<region>` in lower-case hyphens, like
`home-office-cabinetry-essex-ontario`, and in `ADD_PAGE` mode the page slug the same way for the
cluster's own topic. Record the deployment set this site belongs to: the business's open set with
fewer than five sites, else a new set letter. Create `./cloud-sites/<site-slug>/` with `research/`, `plan/`, `site/assets/`
and `captures/`; copy [templates/facts.json](templates/facts.json) to `facts.json` and
[templates/site-record.json](templates/site-record.json) to `site-record.json`; Step 0 already created
the context manifest, which is filled rather than replaced. In `ADD_PAGE` mode the folder and existing
files are read, not replaced. Stop only
when the business cannot be named or the topic and city are missing.
### Step 2. Resolve the business's project, read its sites, and choose the host

2.1 Read [references/hosts.md](references/hosts.md) and [references/provider-access-contract.md](references/provider-access-contract.md).

2.2 Read the redacted TSV written in Step 0 at `research/provider-preflight.tsv`; if deployment entered
scope after Step 0, run [scripts/provider_preflight.sh](scripts/provider_preflight.sh) once through
`${CODEX_HOME:-$HOME/.codex}/skills/cloud-site/scripts/provider_preflight.sh` and save its
output there. Use it as an inventory only. Freeze the selected host only
after its account identity, authenticated session, credential, named resource and public/static-site
configuration have authoritative readbacks. Record each receipt in `site-record.json`; a CLI login
or browser recognition alone is not access. If a signup asks for a card, confirm the page is still a
free/no-charge path before continuing; if the provider cannot expose that boundary, stop and report
it. If authentication needs a password, MFA, phone challenge, or recovery action that is not already
available in the authorized browser session, stop at that handoff rather than guessing, resetting or
silently switching accounts.

2.3 Invoke the `database` skill read-only: bind the lab (its `run_neon_cli_request.py --preflight`), then
resolve the business through `build_project_lookup.py --project <website domain or name>`. Exactly
one project means the business has a record: run `build_search_request.py` with
`output_types: ["cloud-site"]`, `sort: newest`, execute `search_project_data(jsonb)`, and read every
row's `summary` (site slug, host, topic, city, index URL, page URLs) into `./cloud-sites/
network.json`; those sites are this site's siblings. A row with this site slug means `ADD_PAGE`
against that site's host and folder, or a rebuild when the page slug also exists; say which. Zero
projects with `create project` intent in the request: build `project-create.v1` through the database
skill's Step 3 with the business name and website as canonical domain, and continue. Zero projects
without that intent: stop, report the proposed project ID, and ask for `/database create project`.
More than one candidate: stop with the candidates. A lab that fails preflight is reported, and the
run continues without a database record only when the user says so; otherwise stop.

2.4 In `NEW_SITE` mode choose one host from the requested host or the unused host order in
`references/hosts.md`; in `ADD_PAGE` mode retain the existing host. Record the selected host, reason,
and access state in the context manifest and `site-record.json` before any deployment-capable action.
### Step 3. Locate the business on Google Maps and take its profile

3.1 Read [references/research-route-contract.md](references/research-route-contract.md) and inspect the
current MCP Scraper schema before the material call. Use MCP Scraper
`maps_place_intel` with `businessName` and `location` split, `includeReviews: true`,
`includeServices: true` and `includeImages: true` with `imageScope: "owner"`; when only a category or
a vague name is known, run `maps_search` first and pick the profile whose name, address and website
agree with the request, recording the choice. Save the response as `research/gbp.json` (and the
owner-photo manifest and ZIP paths beside it). This is the authoritative source for phone, address,
hours, category, rating, review count, review texts, configured services and areas served. If the
tool errors on availability or rate limit, preserve the receipt and retry once when the live schema
permits it. If MCP Scraper is unavailable or incomplete, use the Codex native browser against the
same business/profile; if that cannot establish identity, use native web search only to locate a
candidate and then read it through an available full-source route. Label every fallback and preserve
partial coverage. If the business has no profile, record that and continue with the website only; if
it has neither, stop and report.

3.2 Store the identity decision, full response, route receipt, owner-photo manifest and any partial or
failed coverage in the context manifest and `research/gbp.json`.

### Step 4. Read the business website and take its brand

4.1 Use the inspected MCP Scraper `extract_url` route on the homepage with `delivery: "artifact"`, `extractBranding: true`,
`includeFeaturedImage: true` and `preserveMedia: true`, and again on the page that matches the topic
when one exists. Save the artifacts and the media ZIP references under `research/site/`. From these
take the trading name, the services and their descriptions, process language, credentials and
memberships that the site states, social profile URLs, founding year, photographs the business owns,
and the brand tokens: the logo, the dominant dark, the accent and the display face from the branding
extraction. When branding comes back empty or contradictory, open the site with the Playwright route
and read computed styles of the header, the primary button and the logo; when there is still no
usable accent, choose a two-hue system that flatters the logo and record `brand.derived_from` as
`chosen`. A site that blocks extraction (`bot_check_unresolved`) is read through the Playwright
route once; if that fails too, use the Codex native browser on the same URL, then native web search
only to locate an equivalent authoritative source. Record the fallback and access depth; do not treat
search snippets as source content. If all routes fail, proceed on the profile and record the site as
unread.

4.2 Verify the source-property URL resolves to the intended business property and store its exact URL,
label, capture artifact and verification time in `site-record.json.source_property` and
`facts.json.page.source_property_url`. If the business website and requested source property disagree,
stop and report the identity conflict; do not link a guessed or unrelated property.

4.3 Bind the source-site, branding, media and pending-fact artifacts into the context manifest before
writing `facts.json` or the page plan.

### Step 5. Read the search around the topic in that place

5.1 Give every property and page its own material. Before writing, freeze a content map containing the
property ID, page/content/decision IDs, source-property topic URL, query, question IDs, evidence
artifacts, unique outline and intended handoff.

5.2 Run `search_serp` for `<topic> <city> <region>` with `includeLocalPack: true` and
`includeAiOverview: true`, and `harvest_paa` for `<topic> <city>`
(fall back to `<topic>` alone when the local form returns fewer than ten questions) with
`maxQuestions` between 20 and 40; save them as `research/serp-index.json` and
`research/paa-index.json`.

5.3 For each cluster page the site will carry (two in a new site, one in `ADD_PAGE` mode), choose the
decision it owns (a layout question, a comparison, a cost or quote
question, a material question) from the hub's question groups, run `harvest_paa` on that decision's
own query, and save `research/paa-<page-slug>.json`. A cluster whose harvest returns the hub's
questions again is not a page; pick another decision or drop it. Read every question and the AI Overview text and
write `facts.questions[]`: the visitor's real questions grouped by decision, each with the source
question ids it consolidates and the page (`index` or a page slug) that will answer it, so no two
pages of the business answer the same question; check the business's earlier pages in
`network.json` and give an already-answered decision to a link, not a section. Note which the
business's facts can answer, which need general knowledge stated as such, and which stay unanswered. For a deeper corpus on a competitive topic, the
`reference-led-web-design` Step 6 chain (`serp-kw-extraction` → `keyword-gap-report`) is optional
depth, not a gate here. If MCP Scraper search is unavailable or incomplete, use the Codex native
browser on the same query, then native web search with `search_query` only as a discovery fallback.
Record the exact route and keep questions provisional when they came from snippets or partial pages;
do not claim full PAA coverage from native search.

5.4 Bind the frozen queries, question IDs, decision ownership, artifacts, route receipts and
provisional/complete state into the context manifest before writing page copy.

### Step 6. Learn the niche

6.1 Read [references/research-route-contract.md](references/research-route-contract.md), then invoke
`page-qualities` Step 2 for this business's category: read its `references/
niche-conventions.md`, reuse a dated record when one exists for the niche, otherwise rebuild it from
two `search_serp` queries and `inventory_sites.mjs` on six to eight first-party sites, and save the
result as a dated local niche artifact. Do not modify the global `page-qualities` package unless that
separate mutation is explicitly authorized. Note which conventions this page will honour with the
client's real proof and which it refuses because the proof does not exist.

6.2 Record the niche artifact, Page Qualities inputs and design unknowns in the context manifest.

### Step 7. Write facts.json and prove it

7.1 Fill every block of `facts.json` from `research/`, one provenance row per fact or per block when a
whole block came from one artifact, and list what the page needs but the evidence lacks under
`pending`. Resolve each fact by finding the source or deleting the fact, never by inventing a row. This
file is the only source the page copy may draw on.

7.2 Run the checker through the resolved skill path, not by changing directories: `python3
${CODEX_HOME:-$HOME/.codex}/skills/cloud-site/scripts/check_facts.py facts.json`. Record its output
and pending facts in the context manifest; the checker proves provenance presence, not factual truth or
writing quality.

### Step 8. Plan the page with page-qualities

8.1 Read [references/writing-intent.md](references/writing-intent.md) first: the page is an
independent guide that refers to the business, not the business's own landing page, and its asks
are references, not sales pills. Then invoke `page-qualities` in `PLAN` mode with `facts.json`, the
niche record and the questions as its evidence, and write `plan/ledgers-plan.md` from its template: the doubt sequence for a visitor who
searched this topic in this place, the band map with the doubt, statement, proof kind and ask of each
band, the polarity table, the seam devices and their rhymes, the accent census, the proof ledger,
the floors as token pairs computed from the brand tokens, and the mobile plan. The page has to
answer the questions from Step 5 in the body, name the business's real proof where it exists, hand off to
the business by name with its phone and a descriptive link where the guide naturally turns (after
the quick answer, after the quote or cost section, at the close), and end with the profiles-and-
references block and the sibling sites. Record which questions will be answered in which
band so none is dropped silently.

8.2 The plan must also name the verified source-property URL and descriptive anchor text on every page,
the unique decision/content IDs, the pages or source-property passages deliberately not copied, and
the difference ledger explaining why each band/device belongs to this niche. Read the existing
Fernhollow source and worked example through `page-qualities`; use its mechanisms only when the
difference ledger earns them for this property.

8.3 Record the plan ledger, difference ledger, niche inputs, evidence paths and intended handoff in
the context manifest before building.

### Step 9. Decide the imagery

9.1 List every candidate image with its source and rights: owner photographs from the Maps profile,
media from the business site, the logo. Assign each a job in the plan (hero, proof, place, process) or
leave it out; a real business gets no generated photographs. Where an image job has no real asset,
either drop the job or, for a diagram or non-photographic illustration, generate one through
`create-purposeful-images` and caption it as an illustration.

9.2 Convert selected assets to WebP at their slot sizes with Pillow into `site/assets/` and record each
in `facts.images[]` with provenance and alt text.

### Step 10. Build the page

10.1 Read [references/writing-intent.md](references/writing-intent.md) for the voice and
[references/page-anatomy.md](references/page-anatomy.md) for the measured shape of a working
site: the hub and two clusters, the Key Takeaways and Quick Answer openings, the buyer's-guide H2s,
the FAQ, the profiles-and-references block, and the schema graph with the network's shared defined
10.2 In `NEW_SITE` mode write `site/index.html` as the hub for the topic, plus one `cluster-<n>.html` per
decision cluster from Step 5 that deserves its own page (a checklist, a comparison, a cost guide),
each with its own title, H1 and JSON-LD; in `ADD_PAGE` mode write one new `<page-slug>.html` in the
existing folder and add its link to `index.html` and to the clusters that relate to it. Share
`site/styles.css`, `site/script.js` and `site/assets/` with relative paths only, following the plan
band by band. Copy comes only from `facts.json` and the
grouped questions; general knowledge about the service is written as explanation, not as a claim about
the business. Include a `<title>` and meta description, one H1, and one JSON-LD graph per page with
`LocalBusiness` whose `@id` is the business website plus `#business` on every page of every site,
`sameAs` listing every real profile from the facts, `Service` for this site's topic, `WebPage`,
`FAQPage` mirroring the FAQ block, and the network's `DefinedTermSet` and `DefinedTerm` with the one
absolute `@id` recorded in `network.json` (the first site that defined it; later sites reference,
never redefine), the business's site and social
links, a `tel:` link on every phone number, no emoji, and fonts loaded from Google Fonts. Add `meta`
elements for the stable property ID and distinct page content ID. Put
`<meta name="robots" content="index, follow">` in each page's `<head>`; the record's
`search_visibility` stays `index_follow` for a publishable Cloud Site. Link the exact source property with
a visible, descriptive absolute anchor on every page (early and at the close when the plan requires
both), link every real profile from the facts, and link between the hub and the clusters. Leave
10.3 Keep `<link rel="canonical">` and the sibling-sites block as placeholders that Step 13 fills. Keep the
Fernhollow source in `page-qualities/assets/fernhollow/` open as the existing design reference for
craft, not as a template to fill. A page that copies the source property's copy or a sibling's body is
rejected even when its CSS passes.

### Step 11. Audit and repair until it passes

11.1 First run [scripts/check_source_property.py](scripts/check_source_property.py) through
`${CODEX_HOME:-$HOME/.codex}/skills/cloud-site/scripts/check_source_property.py` with the site's
`site-record.json`, exact source-property URL and every local page. It must pass before the content
overlap gate.

11.2 Then run [scripts/check_overlap.py](scripts/check_overlap.py) as
`python3 ${CODEX_HOME:-$HOME/.codex}/skills/cloud-site/scripts/check_overlap.py --shared-block <declared block file> --out captures/overlap.json
site/*.html <source-property topic URL> <every live page URL of this business from network.json>`.
The declared block is the
network's one shared text (the defined-term definition and the profiles line), kept in
`./cloud-sites/shared-block.html`. Any pair above 0.20 or sharing an undeclared verbatim block is
repaired by rewriting the newer page around its own decision, never by paraphrasing the older one;
repeat until both scripts exit 0. A duplicate title, H1, content ID, source link, copied block or
overlap above 0.20 blocks deployment.

11.3 Run the voice floors with [scripts/check_voice.py](scripts/check_voice.py) as `python3 ${CODEX_HOME:-$HOME/.codex}/skills/cloud-site/scripts/check_voice.py --business
"<name>" --city "<city>" --website <url> site/*.html`; it counts "we", promotional words, the
city in the H1 or Quick Answer, the business named in the body, the three opening blocks, and the `LocalBusiness`
identity in the graph, and exits 1 on a failed floor.

11.4 Serve `site/` on the first free port in 3000–3100, then invoke `page-qualities` in `AUDIT` mode:
`measure_page.mjs` at 1440 and 390 with the brand dark and accent, full-page screenshots cut into
tiles and every tile read, all seventeen qualities recorded with evidence into `plan/
ledgers-audit.md`, floors measured, the phone judged as its own page. Fix what the audit finds and
repeat; bound the loop at three passes, after which the verdict is `BLOCKED` with the remaining
findings and the run stops before deployment. `PASS`, or `REPAIR` with only recorded cautions, may
proceed.

11.5 Record the source-link, overlap, voice and Page Qualities receipts in the context manifest. Any
repair changes the relevant evidence revision and requires the affected gate to run again.

11.6 Run [scripts/check_search_visibility.py](scripts/check_search_visibility.py) with
`--site-dir site --record site-record.json`. It checks every HTML file against the explicit
`index_follow` setting and exits non-zero on a restrictive or missing directive. Record the result
in the context manifest; a failure blocks Step 12.

### Step 12. Deploy the site to its host

12.1 Read [references/hosts.md](references/hosts.md) and [references/provider-access-contract.md](references/provider-access-contract.md).
Deploy only when `access_receipt` proves `account_identity`, `authenticated_session`, `credential`,
`resource` and `public_configuration`, and Step 11's source-link, overlap, voice, search visibility and Page Qualities
gates have passed. In a parent workflow that explicitly delegates generic hosted proof to
`deploy-verify`, hand off these passed gates and consume its receipt; do not trigger a second upload.

12.2 Run the one script for this site's host from `${CODEX_HOME:-$HOME/.codex}/skills/cloud-site/scripts/` using the exact argument contract in
`references/hosts.md`; do not substitute the generic shape `<script> site <slug>`. Run
[scripts/deploy_github_pages.sh](scripts/deploy_github_pages.sh),
run [scripts/deploy_cloudflare_pages.sh](scripts/deploy_cloudflare_pages.sh), run
[scripts/deploy_tigris.sh](scripts/deploy_tigris.sh), or run
[scripts/deploy_vercel.sh](scripts/deploy_vercel.sh). For a configured Amazon S3 bucket use
[scripts/deploy_aws_s3.sh](scripts/deploy_aws_s3.sh); for a configured Azure static website use
[scripts/deploy_azure_blob.sh](scripts/deploy_azure_blob.sh); for a public Backblaze B2 bucket use
[scripts/deploy_backblaze_b2.sh](scripts/deploy_backblaze_b2.sh). For an existing Neon `public_read`
bucket use [scripts/deploy_neon_object_storage.sh](scripts/deploy_neon_object_storage.sh) with the
branch endpoint read by the authenticated Neon CLI (or an explicitly supplied endpoint); public links must name `index.html`.
The Tigris and Backblaze scripts use
[scripts/s3-put-dir.sh](scripts/s3-put-dir.sh), the SigV4 uploader; run that one directly for any
other S3-compatible host that has a bucket and a Keychain key pair. For Google Cloud Storage use
[scripts/deploy_google_cloud_storage.sh](scripts/deploy_google_cloud_storage.sh); it uses the
authenticated `gcloud storage` route and a public object URL. Azure Blob uses `az storage blob
upload-batch` and the `$web` container, not the S3 uploader. Capture the final `url= status=` line
and write the index URL, the page URLs (index URL plus file name; on Tigris every page keeps its
`.html`) and the time into `site-record.json`.

12.3 Diagnose a non-zero script from its
output: a missing CLI login or Keychain entry is reported and the run stops at that host, since the
site has no second host; a name collision is retried once with `-<region>` appended; a provider
error is retried once after a minute. Do not fall back to another host to make progress, because
that changes which domain the business's link comes from; report and let the user choose.
### Step 13. Write the canonicals and the sibling links, then redeploy

13.1 With the real URLs known, set each page's `<link rel="canonical">` and JSON-LD `url` to its own
URL on this host.

13.2 Fill the sibling-sites block on every page from the business's other sites in the same deployment
set in `network.json`, anchored by topic and place. For each sibling site whose `site_dir` from its
Database row still exists on this Mac, add this site to its hub's sibling block, run that site's one
deploy script, and record the redeploy time in its `site-record.json`. A sibling whose folder is gone
is listed in the report as a one-way link to fix by rebuilding it.

13.3 Run this site's deploy script again (it is idempotent) and record the content SHA-256 of
`site/index.html` in `site-record.json`.

13.4 Treat the URL and sibling-link edits as a new evidence revision; Step 14 must rerun every affected
gate before the result can be called verified.
### Step 14. Verify every URL

14.1 After Step 13, rerun the resolved-path `check_source_property.py`, `check_overlap.py`,
`check_voice.py` and the
affected schema/canonical checks against the final local pages and sibling set. Reopen Page Qualities
AUDIT when a changed page region or interaction invalidates its prior evidence; record which checks
were rerun or remain valid by dependency.

14.2 Run [scripts/verify_deploy.mjs](scripts/verify_deploy.mjs) as `node ${CODEX_HOME:-$HOME/.codex}/skills/cloud-site/scripts/verify_deploy.mjs --project <playwright project> --out captures/verify --record site-record.json <url...>` over every deployed URL. It renders each at 1440 and 390, records status, title, failed or
4xx/5xx requests, horizontal overflow, robots meta, `X-Robots-Tag`, self-canonical, and a screenshot.
It writes `captures/verify/verify.json` and exits non-zero when any URL is not clean or its directives
do not permit `index_follow`. Inspect the host-root `/robots.txt` response once per host and record
its status and crawl interpretation in the provider receipt. On Neon, do not upload a
`robots.txt` inside the bucket prefix as though it controlled the origin. Look at the screenshots
for one host at both widths.
14.3 Mark `verified` per deployment in `site-record.json`, append this page's row (`slug`, `business`, `topic`,
`city`, `host`, `urls`, `canonical`) to `./cloud-sites/network.json`, and include every redeployed
sibling's hub URL in the same verify run. Re-run `check_source_property.py` against the built pages
and confirm the deployed HTML preserves the exact source-property link; a live page without that link
is not verified even when it returns HTTP 200. Record the final verification revision in the context
manifest.

### Step 15. Record the page in the database

15.1 Invoke the `database` skill's ingestion path for this run's package: `inspect_output.py --project-id
<prj> --output-type cloud-site --source ./cloud-sites/<slug>`, which runs the registered `cloud-site`
adapter (it reads `site-record.json`, `facts.json` and `captures/verify/verify.json`, refuses a
verified deployment without verify rows, and sets the native status to `deployed_verified`,
`deployed`, `built` or `blocked`), then `build_ingestion_request.py` and the runner, then the
readback through `get_skill_output`. In `ADD_PAGE` mode re-ingest every sibling that was redeployed,
since its record and content digest changed. Report the output IDs and statuses; a refused envelope
is a finding to fix in the record, never a reason to write around the adapter. When this site
completes a set of five, or the user asks for the client report, copy
[templates/deployment-report.md](templates/deployment-report.md) to `./cloud-sites/reports/
<business>-<date>.md`, fill it from the database rows (every live URL exactly, by set, plus any map
asset), and name it in the report.

15.2 Record the output IDs, native status, digest/readback result and final completion state in the
context manifest and the wrap-up. A successful local build, deployment or Database row is not promoted
past its own evidence boundary.

## Final Verification

- `facts.json` passes `check_facts.py`, `fictional` is `false`, every question a page answers
  traces to that page's own `research/paa-*.json` or `research/serp-index.json`, and no two pages
  of the business answer the same question.
- `site-record.json` has a stable `property_id`, a verified `source_property` and an access receipt
  for every pre-deployment state; every page record has its own `content_id` and `decision_id`.
- `research/context-manifest.json` records the authority lane, resolved project, source/evidence
  artifacts, route receipts, provider state, design state and final completion state for this run.
- `check_source_property.py` passes for every page: the exact source-property URL is linked visibly,
  the property identity matches, and content IDs, titles and H1s are unique within the property.
- `captures/overlap.json` shows every pair of the business's pages at or under 0.20 with no
  undeclared verbatim block, including comparison with the source-property topic page and all
  available siblings; `check_voice.py` exits 0 on every page, so no "we", no promotion, the
  city named up front and the business in the body, and one absolute `LocalBusiness` `@id` with `sameAs`.
- `plan/ledgers-plan.md` and `plan/ledgers-audit.md` exist, the audit verdict is `PASS` or `REPAIR`
  with cautions only, the measurement JSON paths are cited, all seventeen Page Qualities have a
  state/evidence row, and the difference ledger explains every device or band that resembles the
  Fernhollow example.
- `site-record.json` names one host, one index URL and every page URL, and
  `captures/verify/verify.json` shows every URL `ok` at both widths; `network.json` carries this
  site's row with its host.
- The post-URL source-link, overlap, voice and schema/canonical gates were rerun after Step 13, with
  any invalidated Page Qualities evidence refreshed or explicitly retained by dependency.
- Every page's canonical is its own URL on its host; no page is mirrored to a second host; no custom
  domain was added; every page links the business website with a descriptive anchor. The record says
  `index_follow`, local HTML passed `check_search_visibility.py`, and live verification found no
  restrictive page or response directive. This establishes eligibility, not actual search indexing.
- The database holds one `cloud-site` output for this site under the business's project with the
  same host and URLs as `site-record.json`, and every sibling site links to this site and back.
- The package validates with `python3 ${CODEX_HOME:-$HOME/.codex}/skills/.system/skill-creator/scripts/quick_validate.py <this-skill>` and, when the current Alex Skill Maker package provides it, its additional house validator; `check_facts.py` passes its fixture, and every deploy script has printed `status=200` against a representative site.

## Report Format or Wrap-Up

Lead with the business, the property ID, the source-property URL, the site slug, its host, the mode,
the audit verdict and the live URLs of the hub and each page. Then: the sources used with their artifact
paths and any that failed or were skipped, the unique decision/content map, the source-link and overlap
receipts, the provider access receipt, the
pending facts, the niche conventions honoured and refused, the audit cautions, the hosts skipped and
why, and the verification result per URL. Then the links the site sends (money site anchors, profiles, siblings) and receives (which sibling
hubs now link here), the project ID and the output IDs recorded, and any one-way link. State the strongest proven level: facts traced, planned,
audited, deployed, deployed and verified at both widths, or recorded in the database. Do not report a host as live without its
`status=200` line and its verify row.
