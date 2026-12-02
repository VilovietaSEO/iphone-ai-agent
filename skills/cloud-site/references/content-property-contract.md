# Content and source-property contract

Read at Steps 1, 4, 5, 8, 10 and 11. In this skill, a **property** is one site folder deployed to
one host in one deployment set. A **page** is one URL inside that property. The source property is
the authoritative business-owned website supplied or verified for the run; it is not a sibling cloud
site and it is never replaced by a profile or a search result.

## Identity and source link

- Assign a stable `property_id` to each site, such as `<business-slug>--<set>--<host>--<site-slug>`.
  Assign every page a distinct `content_id` and `decision_id`.
- Verify the source property's canonical URL with the business website readback in Step 4. Record it
  in `site-record.json.source_property.url` and `facts.json.page.source_property_url`, with its
  capture artifact and verification time.
- Every page must contain a visible, descriptive absolute link to that exact source-property URL.
  The anchor names the relevant service and place; it must not be a bare “click here” link. Put the
  handoff where the page's argument turns naturally, including an early and closing reference when
  the plan calls for both. Missing or unverifiable source-property links block build completion and
  deployment.
- The source-property link is the handoff to the real business. It does not authorize copying the
  source property's wording, layout, images, reviews or claims.

## Unique content per property

- Every property owns a distinct service/topic decision and research set. The hub and every cluster
  page receive their own question IDs, query, outline, title, H1, Quick Answer, FAQ set and
  `content_id`; an existing page that owns that decision becomes a link target, not another rewrite.
- Write from the current run's `facts.json` and page-specific research artifacts. Do not copy a
  source-property page or a sibling cloud page and change the city, host, business name or heading.
- Run `check_source_property.py` for source-link, property-id, content-id, title and H1 uniqueness,
  then run `check_overlap.py` over the new pages, the source-property topic page and every available
  sibling page. The only allowed repeated text is listed in the declared shared block. Any other
  overlap above the configured threshold is repaired by changing the decision and evidence, not by
  superficial synonym swaps.
- The shared defined-term explanation and the profiles/reference line may be declared once for the
  network. Business facts may recur as entity proof, but the page's explanation, decision path and
  evidence must remain its own. Save the content disposition and overlap receipt beside the plan.

## Existing design example and Page Qualities

Use the Fernhollow source and worked example in `page-qualities` as the existing design example:
read its mechanism and the `page-qualities` frame, qualities and worked examples in PLAN mode,
then restyle the principles with the business's own brand, niche evidence and device logic. The
Cabinet Mill/DigitalOcean anatomy in `references/page-anatomy.md` supplies proven content depth and
link/schema structure. Neither is a visual or copy template. The plan must include a difference
ledger explaining every inherited-looking band or device, and the AUDIT must record all seventeen
Page Qualities, the floors, seams, polarity, accent, type and phone composition at 1440 and 390.
