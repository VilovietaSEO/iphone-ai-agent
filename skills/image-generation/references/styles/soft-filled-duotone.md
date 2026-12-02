# Soft filled duotone

## Style block

```
Modern flat duotone icon illustration. Solid filled flat shapes only, absolutely no outlines, no linework, no strokes — clean rounded geometric forms built entirely from filled color. NOT line art, NOT 3D, NOT gradient, NOT photographic, no shading, no drop shadow, no visible stroke anywhere.

TWO TONES ONLY: a darker solid deep forest-green fill, hex #1F4D3D, for the primary silhouette; a lighter pale sage-tint fill, hex #E4EFE8, for one secondary shape that overlaps, sits behind, or is cut into the primary shape to suggest depth or a second element. No other colors anywhere except pure white background.

BACKGROUND: solid flat pure white #FFFFFF, nothing else in frame.

COMPOSITION: icon centered with generous even padding on all sides (icon fills about 55% of frame width), friendly rounded modern app-icon proportions, small-scale mark suitable for a tiny UI icon tile, not a poster illustration.

Square format, crisp clean flat vector look, high resolution, sharp clean edges.
```

## Reuse rule

Only the `SUBJECT:` line changes between images. The two-tone rule is the hard constraint
to hold onto when writing a new subject line: describe the primary silhouette in terms of
what's solid-filled, and give the secondary tone an explicit job (a backdrop blob, a second
overlapping shape, or a negative-space cutout revealing white) — a subject line that doesn't
assign the second tone a role tends to come back as an accidental third color or a muddy
blend instead of two clean flats.

## Fits

Brands that want to feel established, modern-clinical, or app-like — the polar opposite of
the hand-drawn sketch style. Same client/use case as `hand-drawn-sketch.md`; the two exist
so a build can pick per-client personality without redesigning the icon set from scratch.

## Known failure modes

- **Symmetric shapes read as generic, not directional.** A compass needle subject, even
  with explicit "one long point, one short point, clearly asymmetric" instructions, came
  back as a symmetric diamond twice. Shipped anyway as a legible if generic "diamond in a
  disc" mark, disambiguated by its label in context — this style doesn't reliably render
  asymmetric internal detail on a second try, and a third re-roll wasn't worth it for a
  mark that was still legible.
- **A two-element subject needs the elements explicitly separated.** An early "sunrise over
  a doorway" subject rendered as one fused, unreadable shape. Fixed by explicitly stating
  the two shapes are separate with a visible gap between them, and assigning each its own
  tone (dark for the door, light tint for the sun) rather than letting the model decide how
  they relate.

## Source

A set of 15
generated icons, `index.json` catalog, `scripts/generate.py` + `scripts/prep.py` for
reproducing or extending the set. None of these is in this project (the set, its catalog and the two scripts are not here); to make another icon, use `image_generate` with the style block above.
