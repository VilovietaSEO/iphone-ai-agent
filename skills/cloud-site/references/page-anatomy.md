# Page anatomy of a field-proven cloud site

Read at Step 10 before building. Measured 2026-09-03 on The Cabinet Mill network (MercySEO,
August 2026, ten sites on ten hosts): the DigitalOcean hub, its two cluster pages, and the Backblaze
hub. This is what the sites that already work look like; the design bar (Fernhollow, page-qualities)
sits on top of it, it does not replace it.

## The set

- A deployment set is five sites on five distinct hosts. A full deployment was two sets, ten sites,
  plus one supporting map asset (a BatchGeo service-area map) and a client report.
- Each site is one folder on one host: `index.html` (the hub) plus `cluster-1.html` and
  `cluster-2.html`. Every URL keeps `index.html` and `.html` because object stores have no
  directory index.
- Sibling links stay inside the set: every page of a Set A site links the other four Set A hubs,
  never Set B. Every page links `index.html`, `cluster-1.html` and `cluster-2.html` of its own site.
- Each site owns one service intent in the same market (home office cabinetry, custom bookcases,
  bathroom vanities, cabinet refacing, and so on); the set covers the business's service breadth
  without loading one page with every keyword.

## The page

Hub: about 2,000 to 3,800 words, no images. Cluster: about 2,500 words, no images. Order observed:

1. Business header: name, city and region, phone as `tel:`.
2. `<h1>` naming the service and the place; a short "Key Takeaways" list.
3. "Quick Answer" H2: the direct answer in a paragraph.
4. Five to seven H2 sections that read as a buyer's planning guide: scope, layouts and room
   conditions, options compared, function before finishes, materials and construction, reading a
   quote, measurement and installation. Each is explanation, not a claim about the business.
5. "Frequently Asked Questions" H2 with H3 questions, four to seven, the last one naming the
   network's shared defined term (a checklist the whole network refers to).
6. "Local Map & Service Area" H2 (Set B) with the areas served and the map asset.
7. "Official Profiles & References" H2: the business website with a descriptive anchor, then its
   real profiles (Facebook, Houzz, Yelp, Medium in this case), then the sibling sites in the set.

## The schema graph

One `application/ld+json` `@graph` per page: `LocalBusiness` (name, telephone, `PostalAddress`,
url, areaServed), `Service` (provider is the business, serviceType, areaServed), `DefinedTermSet`
plus `DefinedTerm` (one named checklist or guide shared across the network, its `@id` on the cluster
page that defines it), `CreativeWork` and `WebPage` for the page itself, and `FAQPage` with
`Question` and `Answer` mirroring the FAQ block. The canonical is the page's own URL on its host.

## What this skill adds on top

The field pages are text-only and templated. This skill keeps the anatomy (the link blocks, the
schema graph, the set discipline, the depth) and raises the page to the page-qualities standard:
the brand's own two-hue system, a real doubt sequence, seams and devices, real imagery when the
business owns any, floors measured at 1440 and 390. Where the field norm and the standard conflict,
the anatomy above wins on links and schema, and page-qualities wins on everything visual.

## What the field network measured as, and what to do differently

Measured 2026-09-04 across all thirty pages (`check_overlap.py` and a sentence census):

- No page duplicates another: titles and H1s unique on 30 of 30, 77 of 2,076 sentences appear on
  more than one page, and almost all of those are one declared block (the checklist definition,
  its FAQ answer, the "how to use" paragraph, the disclaimer, the profiles block).
- Set A pages carry about 2,000 body words with 12 % verbatim overlap and a median cross-site
  similarity of 0.085; Set B pages carry about 1,000 words with 24 % overlap and 0.212. Inside a
  Set B site the two clusters resemble each other at about 0.30. Set B is the pattern to avoid:
  shorter, and the clusters rewrite the hub's outline instead of answering their own decision.
- Every page has one valid JSON-LD graph of seven nodes and the same business identity (name,
  phone, street, website, area) on all thirty, so the network is tied to one brand in the text.
  In the graph it is not: `LocalBusiness` `@id` is the relative `index.html#business`, so each
  site declares a different entity; `sameAs` is empty on all thirty although the profiles are
  linked in the HTML; the shared `DefinedTerm` `@id` is relative to each site's `cluster-2.html`,
  so one checklist becomes ten terms.

This skill therefore: gathers different material for every page (each cluster gets its own query
and PAA harvest, not a slice of the hub's), makes every page answer a decision no other page of
the business answers, keeps one short declared shared block and nothing else verbatim, gives the
business one absolute `@id` (the website URL plus `#business`) and `sameAs` to every real profile
on every page, and gives the network's defined term one absolute `@id` recorded in `network.json`.
The overlap floor is measured before deploy with `scripts/check_overlap.py`: no pair of the
business's pages above 0.20 and no undeclared verbatim block.
