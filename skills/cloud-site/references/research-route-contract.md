# Public research route contract

Read at Steps 3–6. Public research uses this ordered route:

1. **MCP Scraper first.** Inspect the live schema immediately before each material MCP operation
   and select the current equivalent of `maps_search`, `maps_place_intel`, `extract_url`,
   `search_serp` and `harvest_paa`. Freeze the business identity, URL set or query set before
   fan-out. Save the full artifact or response, request/job identity, source IDs, access depth and
   capture time. A summary or snippet is not a source read.
2. **Codex native browser second.** If MCP Scraper is unavailable, incomplete or cannot expose a
   needed public page, use the Codex native browser against the same business, URL or query. Read the
   visible source content needed for the claim, record `codex-native-browser` as the route and save
   the URL, access depth, capture time and local evidence artifact. Do not broaden the query merely
   because the browser route is slower.
3. **Native web search third.** If MCP Scraper and the Codex native browser cannot make discovery
   usable, use the host's native web-search tool; in Codex the current equivalent is `web__run` with
   `search_query`. Use it only to discover equivalent authoritative URLs or provisional demand
   language. Record `native-web-search`, the exact query, result URLs, timestamp and failure or
   partial state. Search snippets never support a load-bearing claim. Open and read the selected
   source through MCP Scraper or the Codex native browser when possible; otherwise mark its access
   depth and narrow or remove the claim.

## Receipt and recovery rules

For every research operation write a receipt with `route`, the inspected tool/capability, frozen
query or URL identity, expected output, artifact path, access depth, timestamp, cost boundary and
result. Preserve one receipt per success or failure; do not overwrite a failed primary attempt with a
fallback. The operator owns one informed retry for a transient MCP failure using the same request or
idempotency identity when the live schema permits it. Diagnose authorization, availability,
rate-limit, anti-bot, malformed-output, wrong-scope and source-absence failures before changing
routes. A partial result is usable only for the claims it supports, with the uncovered scope listed;
it never silently becomes complete research.

For concurrent read-only source acquisition, freeze the input IDs first, cap concurrency at the
inspected tool's supported limit (never more than three unless the tool contract says otherwise),
aggregate in frozen input order and retain per-item results. If the minimum evidence for the page's
decision is not met after the bounded fallback, stop or narrow the page rather than inventing demand
or business facts.
