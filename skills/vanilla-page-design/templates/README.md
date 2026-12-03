# Reusable editorial templates

Use one packet to render a Reading Room, Blog Article or Chapter Portal. The output is static HTML, CSS and vanilla JavaScript with a shared theme, search dock, contents, and native disclosures.

## Build

Copy this folder into the selected workspace, then run Node from that workspace.

```sh
node templates/render.mjs templates/example-manuscript.json preview
```

The command writes each layout to its own directory with shared assets alongside them. Serve the output directory over HTTP. Edit the manuscript packet for a real guide and run the same command. In iPhoneAgent, use `site_file_copy` to carry the folder's files into the active project. The CLI needs Node and no package installation. The exported `render(packet, layout)` function returns the HTML for one selected layout for projects with their own build step.

## Manuscript packet

- Required fields are `name`, `title`, `deck` and an ordered `chapters` array. Each chapter needs a unique fragment-safe `id` and a `title`. Add a `summary`, `keyNote`, `qualification`, search `keywords`, and the chapter’s `bodyHtml`.
- Add `takeawaysHtml` for the visible summary and `sourcesHtml` for the source trail. Supply a genuine `byline` and optional `cover` with `src`, `alt`, `width`, and `height` for the Blog Article. Set `edition` for real edition metadata.
- Use optional `index` records with `id`, `title`, `excerpt`, `keywords` and `body` to add searchable subsections. Include subsection fragment links in optional ordered `contents` records when they belong in the visible TOC. Otherwise the chapter array drives both. Keep IDs unique in the completed HTML and test every jump.
- Use `paletteHref` for shared color overrides and `themeKey` for a site-specific appearance preference. Give preview pages `noindex: true` when appropriate. The renderer inserts only trusted, prepared HTML from the approved manuscript and escapes the plain-text inputs. Keep image and style assets at the paths used in the output. Use root-relative paths for assets shared by all three layouts on the same host.

## Template files

| Layout | Page markup | Layout styles | What readers get |
|---|---|---|---|
| Editorial Reading Room | [reading-room.html](reading-room.html) | [reading-room.css](reading-room.css) | Serif opening, ruled contents rail and visible chapter notes in an ordered research guide. |
| Blog Page Article | [blog-article.html](blog-article.html) | [blog-article.css](blog-article.css) | Full-width title or supplied cover band, immediate takeaways, narrower continuous reading column and sources. |
| Page Portal Chapter Edition | [chapter-portal.html](chapter-portal.html) | [chapter-portal.css](chapter-portal.css) | Chapter summaries before the tap, expandable full chapters, and a Read all chapters control. |

All three use the [shared shell](shell.html), [base stylesheet](guide.css), [theme control](theme.js), [reading controls](reader.js), and [renderer](render.mjs). The [sample packet](example-manuscript.json) runs as written.


## Editorial card grid

When a chapter contains several comparable ideas, use a meaningful group with one heading per item. Inside the group use `class="editorial-card-grid"` and a child `section.editorial-card` per item. Use a white surface by default, `data-surface="cool"` or `data-surface="mint"` for supporting cards, and `data-surface="sky"` for the one item that earns more emphasis. The shared stylesheet supplies depth and responsive stacking. For detail that would make a card much taller than its neighbors, keep a real preview paragraph visible and use `details.editorial-card-details` for the supporting text. Verify contrast and the open state in both schemes.
