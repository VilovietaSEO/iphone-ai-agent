---
name: vanilla-page-design
description: "Present a finished guide or article as a polished, responsive HTML/CSS/vanilla JavaScript reading experience. Use for editorial layouts, light and dark mode, tables of contents, local keyword search with jump links, expandable sections, and carousels with shareable images."
---

# Vanilla Page Design

Make both color schemes feel designed. Give readers a clear place to start, a useful answer at a glance and the option to open more detail.

## Purpose

This guide turns supplied, finished writing and images into a page that makes the material easier to learn. Preserve approved wording, order, quotations, links and qualifications. Presentation includes type, spacing, navigation labels, existing-text previews and search aliases. Send any proposed rewrite to the content owner. When the written guide is incomplete, present the finished portion and flag the gap.

The output is semantic HTML, a shared theme and component stylesheet, and small JavaScript enhancements. Run it alongside the project's existing delivery workflow.

## Skill map

- Load `site-builder` for a new page or artifact, or `html` for a change to a page that already exists. Keep the current project's source, tools and authorization. In iPhoneAgent, load files within this guide using `load_skill` with the listed relative resource. Read the full resource if it has additional pages.
- Read [Theme system](references/theme-system.md) for palette roles, first paint, persistence and native controls.
- Read [Interaction patterns](references/interaction-patterns.md) to choose and implement disclosures, cards, tabs, fragment navigation or sheets.
- Read [Composition](references/composition.md) when laying out a new page or changing its information hierarchy.
- Read [Contents and keyword search](references/guide-navigation.md) for the desktop rail, mobile dock and local jump-link finder.
- Read [Images and sharing](references/guide-images.md) for responsive images, carousels and permanent slide links.
- Read [Reference lineage](references/reference-lineage.md) for the five source workflows and public standards. The guide carries their applicable lessons within the repository.
- Open the [working example](examples/field-guide/index.html) as a complete local page, with its [stylesheet](examples/field-guide/page.css), [theme bootstrap](examples/field-guide/theme-init.js), [interaction script](examples/field-guide/page.js) and [reading tools](examples/field-guide/reader.js) alongside it. Copy the example files, including [light-palette.png](examples/field-guide/light-palette.png) and [dark-palette.png](examples/field-guide/dark-palette.png), with `site_file_copy` when working in a registered iPhoneAgent site project. Serve the directory over HTTP for repeatable tests. Its sample palette is a starting point for unbranded work.

## Format for output

Return the page or its checked preview, the page's primary reader task, and the operating states you exercised. Include phone and desktop evidence for both schemes. Name any behavior that needs a device or browser you could not access. Follow the owning workflow for preview hosting and live delivery.

## Workflow

1. **Find the source and the reader's job.** Read the current page and approved copy, brand tokens, shared shell and existing behavior. Decide what the visitor needs to see immediately and what they might open later. Preserve useful anchors and accepted content. Map the existing outline to a reading layout and keep the guide readable from top to bottom.
2. **Plan the open and closed views.** Choose an article, task page, or question-led card layout. Sketch the first phone screen with real text and one clear action. For every expandable piece, write its visible label, what the closed state already tells the reader, and the content the expansion adds.
3. **Set the palette and typography.** Map the current brand into semantic tokens. Choose a page ground, a surface hierarchy, an accent and its readable foreground, and states in each scheme. Use type scale, line length and spacing to lead the eye. Check contrast where the colors actually meet.
4. **Build the page in HTML first.** Keep essential content and links visible or reachable through native elements. Reuse existing project components that meet the interaction. Keep theme and behavior logic independent so a failed enhancement leaves useful content. When strict CSP applies, use the project's permitted early-script mechanism.
5. **Connect navigation and images.** Derive the top-right contents rail, the Contents control beside mobile search, and the search links from one heading inventory. Borrow the search dock interaction from Site Ask and the weighted keyword match from LLMS and Robots. Run matching entirely in the browser with zero model calls, embeddings or search backend. Use authored excerpts and safe fragment links. Place figures where the source discusses them and give each carousel image a permanent link.
6. **Operate the rendered page.** Use the matrix below. In iPhoneAgent run `page_preview_check` on the preview with the design that was asked for: it renders phone and desktop in both schemes, measures side scroll, broken pictures and small targets, and says what it sees. Fix each failure it reports, deploy and run it again. It does not press keys or tap, so report keyboard, tab and theme-toggle behavior as unexercised unless a permitted browser or device actually exercised it.

## Final verification

| Check | Evidence |
|---|---|
| Composition | 360 and 390 CSS px in WebKit where available, plus a wide desktop view. Check both themes, open panels, long labels, images and visible focus. At 320 CSS px or equivalent zoom, confirm no page-level horizontal scrolling and that sticky chrome leaves targets visible. |
| Theme | Fresh visits under both system schemes, explicit choices, refresh, another page on the same origin when applicable, and return to System. Confirm a system change updates the System choice and preserves an explicit choice. Check scripts off and storage unavailable. |
| Interactions | Touch or pointer, Tab, Enter and Space. For tabs, exercise the arrow-key behavior. For dialogs, exercise Escape and focus return. Verify direct fragment loads and back/forward if the page links into closed content. |
| Navigation | Follow every TOC and search jump. Try an exact heading, a natural question, an approved alias, near misses and no matches. Empty and unmatched queries offer real outline links. Confirm direct loads, keyboard focus and back/forward. |
| Viewport | Check 320, 360 and 390 CSS px, portrait and landscape where applicable, plus tablet and desktop around the rail breakpoint. Open the mobile keyboard, rotate and expand results. Check safe-area insets, browser toolbar changes, zoom, scroll room below fixed controls and the last result. |
| Images | Open the original asset and a shared slide URL in a fresh tab. Exercise swipe or scroll, Previous/Next, keys and scripts-off access. Check native share or its fallback on a compatible browser, image text alternatives and layout in both themes. |
| Readability | Measure text and control contrast in both schemes. Check distinct links, focus and selected state, a readable article measure, recognizable imagery and a clear primary action. Check reduced motion when the page animates. |
| Evidence | Name the rendered page, browser and viewport. Record the observed states, fixes and any remaining verification gaps. |

## Wrap-up

Lead with what the visitor can see and do. Say whether the page was verified locally, on a preview, or at its live address.
