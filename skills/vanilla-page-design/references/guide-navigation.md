# Contents and keyword search

## Derive both from the written guide

Use the actual heading text, unique stable ID, level, short verbatim excerpt and optional aliases for each entry. Render the TOC from the same headings as the matcher. Include H2s and useful H3s in reading order and preserve their hierarchy. Reuse already published fragment IDs. Add a duplicate-safe ID when a heading has none. Prefer the first substantive source paragraph or a supplied summary for an excerpt. Use empty text if there is no suitable excerpt.

For a single static HTML page build the small inventory from marked sections. When the same guide spans several pages, emit a static JSON index from the approved HTML at build time. Store a public route plus an encoded fragment for each section and validate them in the built tree. Rebuild the index when the writing or its headings change. Render ordinary TOC links in the HTML when the build can do so. Keep core guide content readable and linkable during enhancement.

## Use a deterministic finder

Adapt the LLMS and Robots matcher. Normalize case and accents, split words and drop common filler words. Favor distinct whole-word matches so repeated query words and partial matches cannot distort ranking. Keep domain acronyms that carry meaning in the guide, such as AI or UI, with an explicit short-token list if needed. Score a title hit at +3 and a verbatim excerpt hit at +1. Add +1 for each matching editorial alias. Keep ties in reading order and return a short list. Index section body text only when needed and keep its weight low enough for specific headings to win.

Record aliases where the reader's language differs from the heading. Pair each important section with an everyday query, a keyword, and a confusing near miss. Check ranking against the current guide. Results consist of existing heading links and optional verbatim excerpts. Offer TOC jump links for empty and unmatched searches and label them as browsing options. Every submitted state gives the reader somewhere real to jump. Keep matching local and deterministic. This needs no network service, model, embeddings, answer generation or query logging.

## Give the tools a predictable place

On wide screens place a sticky contents rail near the top right of the reading column with enough room for the guide. Center a floating Search this guide dock horizontally near the bottom of the viewport at every width. On phones put the field, submit control, and separate Contents button in the same centered row. Open results directly above the dock in a centered, scrollable panel of the same width. Use equal side gutters sized for the larger horizontal safe-area inset. Use a compact dialog for Contents with an explicit close control, Escape, normal links, and native focus return. Search remains an ordinary form with a labeled field and submit button. Use native fragment navigation and open any containing disclosure before positioning the section.

Set a content-driven rail breakpoint so the reader's column stays usable. Size the dock and results from the available viewport, using dynamic viewport units, safe-area insets and tested visual viewport adjustments if the soft keyboard covers fixed UI. Give the document bottom padding and anchor clearance, cap panel height, make the list scrollable and keep the input at a readable 16 CSS px or equivalent. Test resize and rotation without changing reading position or dropping the search. Keep zoom enabled and ensure the last result and the last line of the guide can both be brought fully into view.
