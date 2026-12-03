# Interaction patterns

| Reader need | Starting pattern | What stays visible |
|---|---|---|
| Understand one optional detail | Native details and summary | A descriptive summary near the subject |
| Scan a set of related questions | Ruled accordion | The questions and any essential answer or qualification |
| Choose which answer to explore | In-flow expandable card | A useful answer preview drawn from the detail |
| Compare similar modes or options | Tabs or a side-by-side comparison | Clear options with comparable information |
| Read a substantial separate task | Link to a section or page, or a modal for a bounded task | Context, the action and a clear way back |

## Disclosures and accordions

Start with `<details><summary>What happens when I switch themes?</summary>…</details>`. Put the summary first, keep the complete answer in the HTML and style the whole summary as the target. Use a state cue, such as a chevron that rotates on `[open]`. Keep links and buttons in the panel and outside the summary. Preserve visible keyboard focus and aim for a 44 px touch target. Let labels wrap naturally.

Default to independent items so readers can compare or open long answers without losing their position. Use a unique page-wide `name` across a group of native details only when one open at a time helps, and test the group's behavior on supported browsers. Check what happens when a long open item above the tapped item collapses. For a custom accordion, use real buttons in semantic headings, pair them with unique panels, and synchronize `aria-expanded`, `aria-controls` and panel visibility. Preserve usable content before enhancement.

## Expandable cards and deeper content

Make the closed card useful with a short answer, one verified figure or a legible preview. Style a single summary as a card if the whole card opens inline. Keep separate actions outside the trigger. Prefer one column for long labels and wide visuals, and design around the way an open card affects its neighbors. Reserve drawers and dialogs for bounded tasks that genuinely benefit from interrupting the reading flow.

Use native `<dialog>` with `showModal()` for a modal, a visible close button and a programmatically associated title. Choose initial focus intentionally, support Escape, keep the background inert while open, and return focus to the invoking control on close. Provide a normal link or equivalent in-page content when JavaScript is unavailable. For a long answer, in-flow expansion preserves scroll context and works without an overlay.

## Tabs, links and deep links

Use tabs for a small set of closely comparable views. Keep a visible selected state and a meaningful label on every tab. Begin with visible sections and ordinary links. Once enhancement succeeds, expose the tablist, tab and tabpanel semantics, label each panel with its tab, synchronize `aria-selected` and `hidden`, and implement roving tabindex and arrow navigation. For manual activation, Enter or Space selects the focused tab. Keep the panel content in the original HTML.

Prefer real links for navigation and buttons for actions. For linked content inside a closed panel, open containing disclosures from outside in or activate the containing tab before positioning the target. Use unique stable IDs, support the initial hash and later hash changes, respect sticky-header offset with `scroll-margin`, and check history in the browser. Preserve browser focus behavior on direct loads. If scripts fail, make the destination reachable through the surrounding markup.
