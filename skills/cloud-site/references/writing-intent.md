# Why these pages exist and how they are written

Read at Step 8 before planning and at Step 10 before writing. Derived from the measured Cabinet
Mill network (2026-09-04): thirty pages, one hub read closely.

## The intent, in layers

The link is the by-product. The product is a set of credible, independent-looking guides on trusted
domains that all resolve to one business entity. In order of weight:

1. **Entity reinforcement.** The same name, address, phone, website and profiles on every page, in
   the text and in the graph, teach search and answer engines that this business is the entity for
   this service in this place. This is the reason the network exists.
2. **Topical breadth without dilution.** One service intent per site, the business's whole service
   range across the sets. The business becomes associated with everything it sells while no page
   carries every keyword.
3. **Owned concepts.** The network invents and repeats one named device (a checklist, a fit
   guide) as a defined term. A named thing can be cited and attributed; a paragraph cannot.
4. **Long-tail capture.** Each page answers buyer questions the business's own site never will, and
   routes the reader to the business.
5. **Links from strong domains with descriptive anchors.** The money site and the profiles, from
   ten different clouds, anchored by service and place.

## The voice

- **Third-party explainer.** The page is not the business speaking. "We" and "our" do not appear
  (0 in 3,800 words in the field hub); "you" and "your" do (21). The business is referred to by
  name, in the third person, as the local provider the guide connects to.
- **Decision-oriented, never promotional.** Every section is a buyer's question: scope, layout
  against room conditions, options compared, function before finishes, materials, reading a quote,
  measurement and installation. Promotional vocabulary is absent: no premier, trusted, expert,
  affordable, world-class; "best" only in its ordinary sense; "call" once or twice. The field page
  states the rule itself: it connects "the local decision framework to a real business entity
  without relying on unsupported promotional claims."
- **Answer-engine shape.** Key Takeaways first, a Quick Answer paragraph that can be lifted whole,
  H2s phrased as the questions a buyer asks, an FAQ mirrored in `FAQPage`. Written to be extracted
  as much as read.
- **Place-saturated, by name.** The city appears dozens of times (56 in the field hub), the
  business name a couple of dozen (25), always identically. Repetition is the entity signal, so it
  is consistent, not varied.
- **Hedged and safe.** The owned concept is "a decision-support tool, not an official standard,
  certification, or guarantee"; the page is "for informational purposes only". Nothing on the page
  is a claim the business would have to defend.
- **Specific, not generic.** Field measurement in older Essex homes where walls are out of square;
  drawer counts and shelf depths; allowance risk in a quote. General knowledge is fine, but it is
  the knowledge of this trade in this place, and the business's real facts are the only facts about
  the business.

## How this sits with the design standard

page-qualities plans a page as an argument for a visitor with doubts, with asks styled as content.
Here the visitor's doubts are the buyer's decisions, and the ask is a reference: the business named
with its phone and a descriptive link to its site, placed where the guide naturally hands off (after
the quick answer, after the quote section, at the close). No pill that says "book now" in the
business's voice; the guide recommends, it does not sell. Everything visual (two-hue system, seams,
devices, floors, the phone as its own composition) still applies.

## Measurable floors

`scripts/check_voice.py` counts them: zero "we"/"our" outside quotations; promotional words at
most two per page; the city present in the H1 or Quick Answer and the business named at least three times in the
body; Key Takeaways, Quick Answer and FAQ present; one `LocalBusiness` with an
absolute `@id`, non-empty `sameAs` and the same NAP as the facts; `FAQPage` matching the FAQ count.
