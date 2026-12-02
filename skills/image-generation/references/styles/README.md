# Validated style recipes

Each file in this directory is a style that was generated, looked at, and kept — not a
theoretical composition from the vocab bank. That's the bar for landing a file here: it
rendered correctly across a real multi-image set, not just one lucky roll.

## Format

Each style file has:

- **Style block** — the exact, verbatim prompt text. Copy this in as part `[1]` of the
  five-part structure (see `prompt-mechanics.md`); do not paraphrase it, that's what makes
  a set read as one hand.
- **Reuse rule** — what changes per image (almost always: only the subject line) and what
  never changes.
- **Fits** — what kind of brand/project this style reads as, in plain language.
- **Known failure modes** — subjects or requests that didn't survive this style, and what
  fixed them. Read this before spending on a new subject in this style; it can save a
  wasted render.
- **Source** — where the validated set actually lives (the real generated assets, not just
  the recipe), so you can see the evidence and reuse the generation scripts already built
  for it if they exist.

## Adding a new style here

A style earns a file here after it's been used to generate a real set (not a single
image) and the result was kept. Before that point, it's a draft — keep iterating in the
project it's for, and promote the recipe here once it's proven. When you do promote one:

1. Copy the exact style block text — read it from the source file, don't retype from memory.
2. Write the known failure modes honestly, including ones that took more than one attempt
   to fix. A future user re-deriving "why doesn't this subject work" from scratch is the
   failure this section exists to prevent.
3. Link the source so the evidence stays inspectable.

In this assistant the library is built in and is not changed from a conversation. Send Alex a recipe draft in this format with what the inspected set showed; a historical icon recipe does not impose its colors or geometry on another brief.
