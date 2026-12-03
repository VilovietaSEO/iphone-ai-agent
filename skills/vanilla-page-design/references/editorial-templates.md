# Three editorial templates

Select one primary template before choosing components. Compare the reference's opening, a typical middle section and the phone layout. When the owner names a reference, inspect an actual rendered example or the maintained template. Record the chosen example and the slot map in the page's build notes. These templates govern how a finished manuscript is presented. Start from the [reusable kit](../templates/README.md) for a standalone guide.

## MCP Scraper Editorial Reading Room

Use for long research guides, briefings and collections that readers may enter at different chapters. The reference arranges its edition around a compact masthead, large serif title, quieter serif deck and a ruled contents list. Inside a reading, a narrow rail and a single reading column frame the material. Section rules, restrained metadata and previous/next links define the structure. Reach for the source record when a reader needs methodological detail.

**Slot order:** Masthead → edition title and deck → short overall summary → ordered chapter index → chapter title → chapter summary → key notes → reading body and evidence → related and next chapters. Whole manuscripts can use one document with stable chapter anchors. For a real multi-article collection, give each component a route and preserve the same underlying index. Keep one conspicuous way to resume the contents.

[Editorial Reading Room demo](https://mcpscraper.dev/template-demos/editorial-reading-room/index.html). Where available, the maintained source is `src/editorial-reading-room/` in the MCP Scraper repository, registered as `editorial_reading_room_v1`. The demo's paper tone, rules and typography offer direction. Set the destination's own colors and content slots.

## Blog Page article

Use for one finished article with a continuous argument. The maintained `blog-page/templates/article` contract defines a title, deck and genuine byline or checked date, a cover slot where supplied, an early takeaways panel, an uninterrupted body with visuals in their assigned positions, and sources. Its side column carries the article TOC, with a compact mobile equivalent. In the reference, the opening band and reading surface have distinct tone while the cover sits whole. Use a front-of-article takeaways panel or short chapter notes at major turns without interrupting the argument.

**Slot order:** Shared header → article title, deck and byline/cover, when supplied → key takeaways → semantic article sections and assigned visuals → any supplied FAQ → sources → relevant onward reading. Use quiet navigation inside the article and keep the body at a sustained-reading measure.

When the Web Builder workspace is available, inspect the article template README, `templates/_shared/base.css`, and a real rendered article. The bundled bike service example at `demo/blog/how-often-to-service-a-bike/index.html` demonstrates the title band, immediate takeaways and chapter navigation. In that workspace, the native Blog Page workflow owns template execution. An independent static guide applies the layout contract with its own source and tokens.

## Page Portal chapter edition

Use when readers benefit from previewing the structure before deciding how much to read. Borrow the packaging from `page-portal/templates/article/portal.html` and its built examples. The reference establishes a short opening, a visible summary, layered depth, a small reading-navigation surface and a full reading path.

**Slot order:** Masthead → title and deck → compact overall notes → ordered chapter entries with descriptive titles and short summaries → optional evidence disclosures → related and next chapters. Present each entry as a ruled contents row, a chapter opener, or a wider editorial unit when real media needs the space. Keep the canonical chapter titles and the manuscript sequence. Use chapter summaries, key notes and related passages to make the closed state worthwhile. Use question-and-answer cards only on a separately requested Q&A page. Do not import the Portal renderer's Q&A text, ask service or analytics into the editorial edition.

When the workspace is available, inspect the packaged article example in `page-portal/assets/examples/article/article-portal-concept-bike.html` at phone width, then inspect `templates/article/portal.html` for the opening, previews, full reading path, progress and mobile dock.

## Shared delivery checks

For every substantive chapter, put a short source-grounded summary under its title and expose the key notes the reader needs to remember or act on. Keep summaries concise and trace them to the given chapter. Preserve the writer's prose, including qualifiers, citations and quoted words. Use `<strong>` for the actual takeaway, decision or constraint and `<em>` for a named example, a qualification or a deliberate shift of voice. Keep an uninterrupted reading option. Read a full chapter at phone width, including its deepest open passage, and compare with the chosen reference before accepting the layout.
