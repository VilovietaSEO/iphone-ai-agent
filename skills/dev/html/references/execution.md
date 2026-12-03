# Html execution

1. Read the accepted page plan/content/design and real source/assets conventions; preserve existing work.

2. Build semantic HTML and a coherent responsive composition with the required interaction/accessibility states and truthful content.

3. Use existing project checks where a program for them is switched on; optimize selected website images and metadata without inventing a framework dependency.

4. Deploy a preview and inspect the actual desktop/mobile page, repair connected issues and retain source/revision/render proof.

## Proof
Real source/artifacts, a functioning preview URL, relevant responsive/interaction/accessibility checks and strongest proved delivery state.

The rendered page is proved on the deployed preview: run `page_preview_check` on the changed URL with the design that was asked for. It opens the page in a real browser at a phone width and a desktop width, in light and dark, measures it and looks at it. Read the page text and markup with `extract_url` as well, because a screenshot does not show heading order, labels, alt text or a missing title. A state that needs a click, a key press or a sign-in cannot be reached this way: check it in the source and report it as not exercised.

## Tool route
Existing project tools through `site_command`, given as a program and a list of arguments. There is no shell, so no pipes and no redirects, and no local server. `git` and `gh` are on from the start, and the host program the project already deploys with gives the preview.

Host identities and capabilities are checked at action time with `site_connect_status`. Unknown fields or omitted measurements remain explicit; do not invent commands or flags for a host program.
