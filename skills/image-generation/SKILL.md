---
name: image-generation
description: "Compose and execute FAL image generation, controlled editing, reference-conditioned scenes, source fusion and background removal from an established creative brief. Use when Alex asks to make, generate, edit or cut out an image, a cover, an icon or a set in one style. Use the full prompt/style method, explicit input roles and portrait guidance. Explanatory text/logos are composed exactly from reviewed layers. It executes image production; article meaning, page-image selection, motion and publication keep their own owners."
tools: [image_generate, image_edit, image_remove_background, view_image, site_project_list, site_file_list, site_file_fetch]
---

# FAL image prompting

Use this as the single FAL production method in this assistant. The package includes the full native prompt mechanics, vocabulary, style recipes, explanatory composition and portrait references. Images are made with three tools, `image_generate`, `image_edit` and `image_remove_background`, on Alex's own `FAL_KEY` from his settings file. Each result is saved into the artifact or site project it is for, or returned as a link. Vector (SVG) output is not available in this assistant yet: say so plainly when it is asked for, and offer a PNG instead.

Select the actual operation and input roles before rendering. Read `references/people-and-portrait-mode.md` when a recognizable person is primary. Use `references/explanatory-image-composition.md` for final explanatory images: exact words, annotations, factual structure and real logos are reviewed deterministic layers; a generated asset alone is not the finished infographic. Input delivery never proves source fidelity.

Read the selected tool's description and check the request against it before spending: the model, its aspect ratios, its resolution and seed rules, and the input roles. There is no dry run. A tool refuses a request its model cannot take before anything is sent, and a refusal costs nothing. The tools are a supported subset of FAL's models, not universal routing. Prices are FAL's and change; say you do not know the current price unless you have just read it. Each call sends one request and never retries. When a tool says FAL did not answer, or answered without an image, the request may still have been charged: tell Alex what happened and try again only when he says to. Keep every result link and saved file, including rejected ones; no failure is assumed free without evidence.

Recipes are contextual guidance. Use a recipe verbatim only for the matching accepted image family; distinct treatment exploration can use different style blocks. This built-in library is not changed from a conversation: send Alex a proposed recipe or improvement as text, with the exact style block, even after a successful image set.


Never generate, composite or deliver a visible image caption. Keep image descriptions, credits and AI-generation labels out of the pixels, including strips, overlays and callouts used as captions. Keep verified descriptive metadata and provenance in the page's alt text and in what you report to Alex. Verify the actual pixels before accepting the asset. Use approved artwork titles, logos and functional diagram labels only in their own roles.

## Purpose

Produce a well-composed AI image-generation prompt, render it through FAL, and land on a
style worth reusing. This is easy to get subtly wrong: writing a negative clause a model
reads as a request instead of a prohibition, describing a background that becomes an
unwanted 3D room, letting the fill/line color drift between images in the same set, or
re-wording a failed subject three times instead of changing its metaphor. A successful run
leaves an actual FAL-rendered image (or set) saved in its project or returned as links, generated from a prompt that was
looked at before spending, and — if the style is worth reusing — the exact recipe sent to Alex in the format
`references/styles/README.md` describes instead of only implicit conversation context, so the next project
reads a recipe instead of relitigating one.

## Operating boundaries

**May:** compose image-generation and image-editing prompts, call the three image tools
(`image_generate`, `image_edit`, `image_remove_background`), look at results with `view_image`, read `references/styles/` and keep recipe drafts in your reply to Alex, and iterate a
style by generating one test image before batching a set.

**May not:** decide whether an image belongs on a page or what an article needs — that is
decided by Alex or by the skill that plans the page (`site-builder` for a page built here); start here once an image is wanted.
Does not do video or motion prompting. Does not call OpenAI, Replicate, or any non-FAL
image provider. Does not make vector (SVG) output, which is not available in this assistant yet.

Every FAL call here costs real money against Alex's own `FAL_KEY`, at FAL's price, and the tools stop for the day at the limit in `EA_IMAGE_DAILY_LIMIT`. Look at the composed prompt, and
generate one test image, before batching a set of more than two or three.

## Inputs

- **The desired image (or set), and a style if one is known.** If no style is named, check
  `references/styles/` for one that already fits before composing a new one — reusing a
  validated recipe is cheaper and more reliable than composing fresh every time.
- **Alex's own `FAL_KEY` in his settings file.** The tools return a clear error if it's
  unset — pass that on and don't work around it. Alex can also text you the key: save it with `credential_save` as `FAL_KEY` and the tools work at once.
- **For an edit or background-removal call:** the actual source image(s), as https addresses or as
  files already in an artifact or site project. `site_file_fetch` brings a web image into a project and `site_file_list` shows what a project holds.
- **Where the result goes.** The artifact or site project the image is for and a path in it, or no project when a link is enough. Read `site_project_list` for the project's name instead of guessing it. A saved file is at most 5 MB; when a result is larger the tool returns its link with a warning, and a 1K resolution or a JPEG or WebP edit is the way to a smaller file.
- **If a material target style, color or subject choice is genuinely unresolved**, use the existing creative brief and delegated choices first. Ask only when the choice would change the result; this skill does not reopen settled brand decisions.

## Workflow

1. **Check `references/styles/` first.** If an existing recipe fits the brand/use case, use
   its style block verbatim — do not recompose a style that's already validated.
2. **If none fits, compose a new style block.** Read `references/prompt-mechanics.md` for
   the mechanics that make prompts fail in non-obvious ways, then `references/vocab-bank.md`
   to pick terms axis-by-axis.
3. **Generate one test image** with `image_generate` and look at it with `view_image` before writing
   or batching the rest of a set. This is where a mis-worded subject or a wrong assumption
   about padding/composition gets caught cheaply instead of paid for fifteen times over.
4. **If a subject repeatedly fails, diagnose the visible cause before another attempt.** Use the native prompt-mechanics failure guidance, a clearer input guide, isolated asset or bounded edit. A different metaphor can help when the brief permits it; preserve a user-selected scene and do not infer model impossibility from two failures.
5. **Batch the remainder of a set**, reusing the exact same style block on every image —
   only the subject line changes.
6. **For edits or compositing from existing images**, use `image_edit` instead of
   generating from scratch.
7. **For a transparent-background asset** (icons, graphic elements), run
   `image_remove_background` on the generated image.
8. **If the style is worth reusing beyond this task**, send Alex the exact recipe and what the inspected set showed, in the format `references/styles/README.md` describes. The built-in library is not changed from a conversation.

## Decision rules

- A style already in `references/styles/` is used verbatim, never recomposed "close to" the
  original — a near-miss recompose is how a set ends up with two slightly different hands.
- Every image in one set reuses the same style block verbatim; only the subject line
  changes. A style block edited mid-set produces a visibly mixed set.
- When a render comes back wrong (framed, boxed, muddy, monochrome, 3D-looking when it
  shouldn't be, text-garbled, or containing unwanted recognizable people), re-read the four
  mechanics in `prompt-mechanics.md` before re-rolling blind — the fix is almost always one
  of those four, not a vaguer "try again."
- A style is only "validated" (fit to promote into `references/styles/`) after a real
  multi-image set confirms it, not a single lucky render.
- A failed, timed-out or interrupted request is reported to Alex as it happened. A missing answer does not prove non-submission or zero charge. Try again only when he says to; no automatic paid retry is allowed.
- Repeated failure triggers diagnosis of geometry, guide, treatment and endpoint fit; change a metaphor only within the accepted creative brief.
- A picture whose subject must stay small and clear of words or a card (a cover behind a
  form) is asked for in a way that keeps size and place: an edit of a picture already made
  for that layout that changes only the action, or a prompt for an object low and a little
  left of centre with no person in it (a vent boot, gloves, a gutter strainer). On the
  roofer's covers, prompts with a person came back with the subject large and 5 to 20
  percent further right than asked, and a second edit asking for a smaller subject barely
  changed it, while the edit and the object prompts each landed first time.

## Resources

- `image_generate` — text-to-image generation. Use for any new image from a prompt.
  Defaults to `fal-ai/nano-banana-pro`, and also takes `fal-ai/nano-banana-2`, `microsoft/mai-image-2.5-pro` and `xai/grok-imagine-image/quality/text-to-image`. Tell Alex the price is FAL's and may have changed
  before a large batch, since FAL's catalog and prices change.
- `image_edit` — image edit or multi-reference composition from one or more
  existing images. Use this instead of `image_generate` when modifying or combining images
  that already exist rather than generating fresh. Give each image a role when the mode needs one.
- `image_remove_background` — background removal via FAL's `bria/background/remove`
  model. Use after generating any icon or graphic element that needs to ship on a
  transparent background.
- `view_image` — look at a result by the https address the image tool returned. It describes the picture in answer to your question; it cannot zoom, crop or measure.
- `site_project_list`, `site_file_list`, `site_file_fetch` — find the project an image is for, see what it holds, and bring a source image from the web into it.
- Vector (SVG) output and the deterministic portrait finishing helper are not available in this assistant yet.
- `references/explanatory-image-composition.md` — for images that explain something: generate the picture parts
  separately and set exact words, labels and real logos outside the image model.
- `references/prompt-mechanics.md` — read before composing any new prompt, and again
  whenever a render comes back wrong. Owns the five-part structure, the four behavioral
  gotchas, and the "subject fails twice → change the metaphor" rule.
- `references/vocab-bank.md` — read when composing a new style from scratch or exploring a
  variation on an existing one. Owns the axis-by-axis term bank and the one-line
  style-block formula.
- `references/styles/` — read before starting any style-based generation task, and check
  `references/styles/README.md` for the format before promoting a new validated style into
  it. Currently holds `hand-drawn-sketch.md` and `soft-filled-duotone.md`.

## Validation

1. View the actual rendered image(s) with `view_image`, by the https address each tool returned, and confirm the subject, style, and color match
   what was asked — a returned link and a saved file is not evidence the image is right.
2. For a multi-image set, spot-check two images against each other (not just each against
   the prompt) to confirm the style block was actually reused verbatim.
3. Before calling a style "validated" and sending it as a recipe for `references/styles/`, confirm it
   was proven across a real multi-image set — not a single render that happened to work.
4. Zoom every generated picture of a vehicle, a device or a product to 300% before accepting
   it, and look for badges, plates, stickers, screen logos and lettering. At full size these
   read as texture; on a page at 1920 a maker's badge on a van or a logo on a laptop lid is a
   brand the business never chose to show, and a legible plate may be someone's real registration. On the
   insurance site every vehicle picture was opened at 300% and nothing legible was accepted;
   where a mark showed, it was softened in a local edit or cropped out of the frame. `view_image` cannot zoom:
   ask it directly whether any badge, plate, sticker, screen logo or lettering can be read, remove what it finds with one bounded `image_edit`, and tell Alex the 300% look is still his to do before the picture goes on a page.

## Completion

Lead with what was produced and where it landed (the project and path, or the link). Name the strongest verification —
that the actual images were viewed and checked, not just that FAL returned success — and
state any remaining limitation plainly: no cost-estimation tool, model IDs and
pricing can drift and weren't re-verified live, `view_image` describes a picture and cannot zoom or measure it, and a "validated" style is only as validated
as the set it was actually tested against.

## Spending and custody

Generation spends Alex's own FAL balance, up to the daily limit. Report uncertain charges as uncertain. The key stays on his Mac, in his settings file or saved as `FAL_KEY`, and never enters prompts, reports or files; the tools never return it. Publishing or deploying a page that uses an image is separate work with its own permission.
