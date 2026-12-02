# Hand-drawn sketch

## Style block

```
Hand-drawn ink line icon. Loose, single-weight sketchy linework like a quick confident pen drawing, deliberately imperfect and organic strokes, slightly wobbly hand-drawn quality. NOT vector-perfect, NOT filled, NOT 3D, NOT clipart, NOT gradient, NOT photographic, no shading, no cross-hatching.

LINE: consistent single stroke weight throughout, color muted sage-teal hex #8BA9A2.

BACKGROUND: solid flat pure white #FFFFFF, no shadow, no texture, no vignette, nothing else anywhere in frame.

COMPOSITION: icon centered with generous even padding on all sides (icon fills about 55% of frame width), small-scale minimalist mark suitable for a tiny UI icon inside a rounded app chip, not a poster illustration.

Square format, crisp clean scanned-flat look, high resolution, sharp line edges.
```

## Reuse rule

Only the `SUBJECT:` line changes between images. Everything above is copied verbatim,
every time, in every image in a set.

## Fits

Brands that want to feel personal, non-corporate, handmade — a warmer counterpoint to
clinical stock icon sets. Validated on a client's marketing site.

## Known failure modes

- **Contrast is genuinely low as written.** Measured WCAG contrast of the `#8BA9A2` line
  against a pale-blue UI chip: 2.2–2.8:1, below the 3:1 minimum for a graphical object to
  read as distinct. This is a real property of a thin single-weight line at this color, not
  a subjective impression — confirmed by direct comparison against a filled duotone style
  at 7.4–9.4:1 on the same background. If contrast matters for the placement, either darken
  the line color or move to a filled+outline treatment (see "candidate evolution" below)
  before shipping a set.
- **Two hands reaching toward each other fails.** Tried twice with increasingly explicit
  instructions ("two separate hand silhouettes," "palms open, fingertips almost touching")
  and both times the model merged them into one ambiguous zigzag shape — that run did not resolve that geometry. Fixed by changing the subject to two overlapping hearts in that historical task. Diagnose a new task and preserve its accepted scene rather than treating this anecdote as universal model impossibility.

## Candidate evolution (not yet adopted)

A fill+outline variant was prototyped — same wobbly hand-drawn outline, but with a flat
fill (`#8BA9A2`) behind a darker outline stroke (`#3E5B54`) rather than an empty line —
specifically to fix the contrast problem above while keeping the hand-drawn character. It
measured 6.0:1 outline-to-background contrast in the prototype (one icon only) and read as
clearly still "hand-drawn," distinct from the duotone style, not a duplicate of it. It was
**not** adopted into the actual icon set as of this writing — a full regeneration was
started and explicitly rolled back mid-conversation because the user hadn't actually
greenlit it yet, only asked a question. If picking this up again: the reverted style block
is saved nowhere else but this note and the conversation it came from, so it would need to
be re-composed from the description above, then re-validated with a fresh test render
before trusting it.

## Source

A set of 15
generated icons, `index.json` catalog, `scripts/generate.py` + `scripts/prep.py` for
reproducing or extending the set. None of these is in this project (the set, its catalog and the two scripts are not here); to make another icon, use `image_generate` with the style block above. That library's own README documents its centering and
recoloring properties in `CENTERING-AND-RECOLOR.md`.
