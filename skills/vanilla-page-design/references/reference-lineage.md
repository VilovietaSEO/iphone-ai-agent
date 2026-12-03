# Reference lineage

The supplied workflows and dock screenshot informed the guide. These notes preserve the relevant teaching in a public checkout.

| Source workflow | Pattern carried into this guide |
|---|---|
| Blog Page | Use a shared shell and design tokens, preserve accepted content and keep the article's heading structure and anchors. Keep interactive content readable with scripts off. |
| News Web Dev | Keep an article layout coherent across widths. Let the TOC stick independently of the lead image. Use exclusive FAQ rows only when the design calls for that behavior. Its Next.js and Tailwind implementation stays with its own templates. |
| News Writer | Build the TOC from the same final semantic heading inventory and inspect the composed page. A visual should answer a reader question, and source-backed wording should survive presentation changes. |
| Page Build | Plan with real content, make phone layout deliberate, keep one primary action visually dominant and test actual open states in WebKit as well as Chromium. Test whether exclusive accordion rows shift the tapped target. |
| MCP Scraper Editorial Reading Room | Use a typographic masthead and title, source-led deck, single dominant reading column, ruled contents, and previous/next reading. |
| Page Portal | Use its compact opening, visible short version, chapter previews, layered depth and full reading path. Preserve the guide’s descriptive headings and reading order. |
| Site Ask | Borrow the bottom mobile search field, submit action and adjacent shortcut from the supplied visual reference. The guide dock opens real section links and the shortcut opens Contents. |
| LLMS and Robots | Adapt lowercased keyword matching and weighted title/summary overlap to guide headings and excerpts. Local editorial aliases cover readers’ terms. |

## Public implementation references

- [HTML Living Standard — interactive elements](https://html.spec.whatwg.org/multipage/interactive-elements.html) for native disclosure groups and dialogs.
- [WAI disclosure pattern](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/) for a custom reveal button.
- [WAI tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) for keyboard and selection semantics.
- [WAI modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) for focus placement, dismissal and focus return.
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/) for contrast, reflow, visible focus and target size.
- [CSS Color Adjustment Level 1](https://www.w3.org/TR/css-color-adjust-1/) for `color-scheme` and browser-controlled surfaces.
- [Media Queries Level 5](https://www.w3.org/TR/mediaqueries-5/) for system color and reduced-motion preferences.
- [CSS Scroll Snap](https://www.w3.org/TR/css-scroll-snap-1/) for native carousel snapping.
- [WAI carousel pattern](https://www.w3.org/WAI/ARIA/apg/patterns/carousel/) for accessible carousel controls.
- [Web Share](https://www.w3.org/TR/web-share/) for offering native sharing when the browser supports it.
