# Explanatory images as deliberate compositions

Read this before planning or submitting FAL work for a final client-facing image, including article covers, inline explanations and infographics. Also read it when an upstream owner has already chosen the concept: preserve that concept while applying these production rules. A request for a raw component uses the relevant component rules and must remain labeled an uncomposed intermediate.

## Purpose and user principles

Create an image that makes a source-supported distinction, structure, comparison or action understandable. Visual effort is expressed through useful original explanation and careful composition, not the number of images, money spent or an invented search-engine score.

The user's requirements, preserved verbatim:

1. We want the logo in the image somewhere always.
2. We want to edit and apply text, but we don't want to use AI to create text.
3. If multiple things are required, they should be generated separately and put into a composition.
4. A good image is visually communicating something and isn't just there to take up space.

For this workflow, the second rule means **do not ask a generative image model to render the final words**. Prepare and review exact copy against the source, then typeset it outside the image model: in this assistant, as real text in the HTML and CSS of the artifact or site page that shows the image. This does not prohibit using an assistant to draft copy for review. Prompting a model to spell correctly, accepting legible generated labels, or adding only a logo to an AI-generated infographic does not satisfy the rule.

These rules take precedence over older optional typography or whole-composition prompting advice in the prompt references. They do not remove the tools' image-edit or fusion capabilities. No logo, label or factual geometry becomes trustworthy merely because a provider returned it.

## What the image must communicate

Write one sentence: **“After viewing this, the reader can understand ___ because the image shows ___.”** Bind it to the actual passage, reader question and evidence. Name the contrast, part, sequence, connection or recognition task, rather than just a topic noun or mood.

A car-accident photo identifies the topic of a car-accident attorney page. It does not explain what the reader should preserve, how a documented process works, or how two relevant situations differ. A source-supported evidence-location diagram or annotated sequence could answer such a question; a crash photo with a headline pasted on top still may not. Do not invent legal procedures, jurisdictional rules or causal claims to make a graphic interesting.

An image can communicate by recognition or localization without arrows or a large title. The roof-material sheet helps a reader distinguish visible materials; the anatomy highlight points to a specific region. Choose the form from the communication job, not a universal infographic template. Do not turn every paragraph into a diagram or repeat the featured image's job.

## Determine the layers before generating

A layer here has a separately understandable job and a preserved source. It is not a claim that a flattened model output contains recoverable editable layers.

| Layer/job | Owner and evidence |
| --- | --- |
| Meaning and intended comparison | Actual source passage, approved upstream brief and reader question. When shorthand hides the real distinction, unpack it in plain words before styling, without inventing facts. |
| Factual structure | Source-authentic diagrams/screens or deterministic geometry: chart values, proportions, arrows, wiring, sequence, labels' attachment points, anatomy/locations. The `data-viz` skill owns source-backed numerical/relationship encoding and choice of a truthful form. Generative resemblance cannot certify these. |
| Visual subjects/components | FAL produces the selected assets, each with its own prompt, source/reference roles, version and pixel review. Separate examples, objects or alternatives needed in the layout get separate outputs, not one overloaded finished-infographic request. |
| Exact text and annotations | Reviewed copy, typeset as real text in the page; callouts, arrows and highlights placed against the verified structure. Keep text out of image-generation prompts and final raster artwork until this stage. |
| Logo and brand | Verified current publisher/client asset, placed as its own protected layer. Never ask FAL to draw, spell, trace or approximate a logo. |
| Composition and delivery | This assistant has no layered image editor. The artifact or site page assembles these layers: the generated assets as image files in the project, and the text, annotations and logo as separate elements over or beside them. The page source is the editable master. A single flat image file that carries text or a logo cannot be made here; when one is required, deliver the unbranded, text-free assets and name the composition unfinished. |

For a multi-item recognition sheet, generate or acquire each material/object separately, normalize viewpoint/scale deliberately, and compose the set with page text. For a chart or wiring diagram, draw the load-bearing geometry from evidence; decorative generated parts may be unnecessary. For a physically coupled subject that must exist as one coherent asset, document that boundary before generation; do not use it as an excuse to bake separate comparison examples, labels or logos into one model image. Ordinary contextual details inside one object are not separate editorial components.

Which images a page needs and where they sit is decided before this skill starts; this guide does not override page-owned text or logo. FAL remains the provider execution owner.

## Branding and exact text

Every final client-facing image produced through this skill includes the real logo somewhere visible, unless the user explicitly overrides that requirement. **Intermediate generated assets remain unbranded and text-free** so the logo is applied once to the finished composition. A raw component must not be mislabeled a finished image to evade branding.

Resolve the actual destination's current approved logo and inspect its pixels. A verified logo already present in the project is reusable; rediscovery is not compulsory. Choose an unobstructed corner by default with clear space, adequate contrast and readable identity at actual phone size. Preserve aspect ratio, geometry and color; don't crop or cover it, bury it in tiny print, tile it as a watermark, or let it dominate the explanation. The logo establishes publisher attribution, not expertise, authenticity of a depicted event or proof of results.

If the logo is missing, prepare an unbranded draft and name final branding unfinished; never invent it or call that draft final. The user may supply an explicit exception. Do not introduce a routine approval checkpoint for an already known logo or settled brand choice.

Create a copy list before composition: title if useful, functional labels, legend and values or units. Keep image captions in metadata and put necessary source, method and caveat text in the surrounding editorial copy. Each factual word/value needs a source or a clearly identified illustrative role. Keep headings subordinate to the visual task; giant text alone is not an explanation. Typeset final text and annotations in the page, as real text and drawn shapes. Inspect spelling, symbols, units, line wrapping, target attachment and legibility in the rendered page. Generated incidental lettering must be removed/replaced, not silently accepted. Authentic text already present in a verified screenshot, document or source photograph may remain as protected source pixels; preserve its identity rather than redrawing it merely to claim editable type. New explanatory copy, annotations and the publisher logo remain separate page elements. This exception never permits AI-rendered labels.

## Choose a construction that serves the explanation

Use consistent framing for visual comparisons. Anchor each anatomical or technical label to the exact part it describes. Build charts from verified values and put any necessary units, dates, and sources in the composition. Use a schematic when it explains a connection more clearly than a photograph. Check each diagram against the relevant primary source before reuse.

## Composition route in this assistant

There is no layered image editor here. The composition is the artifact or site page: accepted assets saved as image files in the project, exact text and annotation geometry written as page elements, and the real logo placed as its own element. Building or changing that page is the `site-builder` skill's work.

If no page is in scope, or the job needs a single flat image that carries text or a logo, retain useful assets/copy/layout and report composition unfinished. Do not silently return to AI-rendered text or fabricated branding. Keep the prompts, the result links and the real source files with the composition.

## Format for Skill Output
Return the source-bound explanatory brief and layer register; separately generated or source-authentic component assets; approved exact text and factual geometry; actual brand asset; the page that composes them, or a plain statement that composition is unfinished; alt text; what was requested from FAL and any uncertain charge; and the actual delivered/integrated/live status. Record rejected work and unresolved gates. A planned layer is not an editable layer, and appending a logo does not fix AI-generated type or an uninformative illustration.

## Workflow

Use this as the detailed final-image composition lane. The short workflow in `SKILL.md` still settles the project and where results are saved; the image tools provide the mechanics for a component operation, not a second independent approval of the whole image.

The active operator owns each unit. Before dependent work, record its objective, action/output, source/artifact version, evidence, PASS/FAIL/BLOCKED and next unit in your working notes, which are the goal's notes when this runs as a goal. Separate review units can be honest self-review; call a review independent only when another actor performed it. Changed claims invalidate plans and their dependents; changed pixels invalidate composition/export reviews. No retrospective checklist replaces these reports. Reuse an existing approved asset only after inspecting and binding its exact current version to its job. When every required element is source-authentic or deterministic geometry, record Steps 5–7 as not applicable with that evidence and proceed to composition; do not generate decorative assets to make the workflow look complete. A not-applicable report is not a claim that a paid request ran.

### Step 1. State what viewing must teach
Bind the exact passage, reader question and supported claim. Choose a visual task: comparison, anatomy/localization, annotated example, sequence, connection, evidence lookup or another concrete explanatory relationship. Output: communication brief with sources, factual limits and display context. Evidence: actual passage/data and reader task. Exit: a viewer can name a useful conclusion beyond the image's subject.

### Step 2. Review the explanatory gain
Read the brief without its proposed style. Ask what a generic topic photograph would leave unexplained and what the planned visual adds. Reject filler, unsupported arrows and text cards that only repeat the paragraph. Output: accepted/revised/no-image decision with reason. Evidence: source and brief. Exit: the visual earns its place; otherwise stop or repair Step 1 without paid calls.

### Step 3. Determine layers and separate component jobs
Freeze the factual structures, separately needed objects/examples, source/reference roles, exact labels and protected logo before generation. Map each semantic asset to an independent output/request, plus composition position, scale and protected properties. Specify data/diagram primitives that must be drawn deterministically. Output: component/layer register and draft spatial plan. Evidence: approved brief, brand source and verified relationships. Exit: no unspecified final-text/logo/geometry job is assigned to FAL and multi-item comparisons have separate inputs.

### Step 4. Review the composition plan
Walk the reading order and every connector/label against evidence. Check the logo's visible corner/clear space, planned text size at destination width, crop, common scale for comparisons and why each layer is necessary. Output: plan review with accepted components and excluded alternatives. Evidence: versioned register and layout. Exit: meaning, facts, brand and copy are feasible without relying on a model to invent them. Missing brand blocks final branded delivery, not independent unpaid planning.

### Step 5. Prepare one component request
Read the selected tool's description and settle how many paid requests Alex has agreed to. Prompt FAL for that asset's visual content without final lettering, logos, measurement labels or a completed infographic. Preserve references and roles. Output: exact component prompt, the tool's arguments, where the result is saved and the agreed number of requests. Evidence: source-bound asset job and the tool's stated rules. Exit: one valid bounded request; prepare each other component separately.

### Step 6. Execute one prepared component operation
Submit once through the selected image tool and keep the returned link and saved file. Output: a candidate, or an uncertain or failed attempt reported as such. Evidence: the tool's actual result. Exit: an actual candidate exists before review; report uncertainty to Alex rather than resubmitting. This is not composition or visual approval.

### Step 7. Review that component's pixels
View the actual output with `view_image`, asking about each point by name. Check recognition, correct viewpoint, compatible style/light, mask/cutout edges and role-specific truth. Reject accidental model text/logos; remove them with one bounded `image_edit`, or regenerate, before acceptance. Output: per-component accept/revise/reject with visible reasons and selected version. Evidence: actual pixels. Exit: accepted required assets; another candidate returns to Step 5 within authority. Do not generate the remaining family until a representative asset has passed.

### Step 8. Compose in the page
Place accepted separate assets in the artifact or site page; draw exact factual geometry/connectors; typeset the approved text; place the real logo as its own element in a visible corner. Keep source identities. Output: the working page and its files. Evidence: the page's source and how it renders. Exit: actual required type, brand and visual layers exist (no title or label is required when the approved explanation needs none); a prompt or flattened provider image cannot satisfy this unit. When no page is in scope, stop here and report composition unfinished.

### Step 9. Review the composed explanation
Read the image cold and then compare it to the source. Can the viewer infer the distinction, and do annotations identify the correct part, step or relationship? Check every label/value/connector, logo identity/visibility, anatomy or wiring when applicable, hierarchy and legibility at real desktop/mobile sizes. Output: source-bound composition review and specific repair list or PASS. Evidence: the rendered page, not a claimed image style. Exit: no unresolved load-bearing defect. Repair the owning asset, geometry, copy or layout; rerun affected reviews.

### Step 10. Keep the approved composition
The page source is the editable master, and the generated assets stay as separate files in the project. This assistant cannot export the composed page as one flat image. Output: the page and its asset files, with bytes and alt text. Evidence: actual files. Exit: files exist; a flat provider image is never called an editable master.

### Step 11. Review the actual delivery
Look at the actual result where it will be seen: the previewed or deployed page when there is one, and each asset through `view_image`. Verify text/logo survived, source geometry remains faithful and every important visual fact has an accessible text equivalent. When authorized integration is in scope, inspect the actual page; publishing still needs its own authority. Output: final review and accurate delivered/integrated/live state. Evidence: the actual page and assets where applicable. Exit: every required item passes or is named unfinished; never infer ranking improvement or “effort score” from image count, spend or logo presence.

## Final Verification

- The image answers its named reader question through visible comparison, localization, annotation, sequence, connections or another specific visual relationship; it does more than name the topic.
- Every new explanatory word, logo and factual geometry is source-bound and set outside the image model; verified source-authentic text remains protected as described above. No generative-model typography or approximated logo remains, even when it looks correct.
- Separately required subjects/examples have separate retained inputs and actual composition layers. The master keeps type, logo, annotations and visual components independently changeable where their roles require it.
- All connectors, highlights, categories, anatomy, units, denominators and scale choices match the source. Schematics and unmeasured examples are labeled appropriately; supplied design references do not count as source verification.
- Real publisher logo is visible, undistorted and unobstructed in a corner or another deliberate location. The reader can read meaningful type at the actual phone width; crop/encoding does not remove the explanation or brand.
- The actual result, accessibility equivalent and authorized placement have been inspected. No photo, generated diagram, “effort score,” saved file or valid file proves rank improvement, customer results or deployment.
- Staged review reports bind the current assets/layout/export; no failed or absent unit is retrospectively labeled PASS. Incomplete items and limited authority remain explicit.

## Report Format or Wrap-Up

Send the link to each reviewed image and name what each teaches. Name the separate source assets, the exact copy and logo, and the page that composes them. Report what was actually composed and what was requested from FAL, including uncertain charges, plus generated/reviewed/integrated/live distinctions. Name rejected concepts and unresolved work concisely. Written instructions and offline walkthroughs do not prove a new paid run or real article update.
