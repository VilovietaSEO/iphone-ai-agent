# Nextjs execution

1. Read the accepted page plan/spec, actual package.json/lockfile/router/layout/component/assets conventions and dirty state.

2. Choose the existing design/content/CMS route appropriate to the task; reuse components/chrome and authentic claims.

3. Implement the smallest coherent page outcome including responsive behavior, semantic accessibility, metadata/schema/media where selected. Use the installed framework version and current official docs when its behavior is uncertain.

4. Run relevant repo checks when `npm` or `node` is switched on for the site tools, and deploy a preview; inspect changed URLs/states at desktop/mobile, repair actual failures and preserve implementation revision/proof.

## Proof
Actual changed files/revision, meaningful repo checks and requested rendered behavior; deployment only within the authority the owner actually gave.

The rendered behavior is proved on the deployed preview: run `page_preview_check` on each changed URL with the design that was asked for. It opens the page in a real browser at a phone width and a desktop width, in light and dark, measures it and looks at it. Read the page text with `extract_url` as well, because a screenshot does not show a missing title, description or heading order. A state you could not reach this way, such as one behind a sign-in or a click, is reported as not checked.

## Tool route
Use the repo's declared scripts and installed package manager/runtime; do not invent universal Next.js commands or versions.

Every program runs through `site_command` as a program and a list of arguments. There is no shell, so no pipes and no redirects. `git` and `gh` are on from the start. `npm` and `node` run only when the owner has switched them on; without them there is no local build and no dev server, and the host builds the app when the preview is deployed. Read the host's build result before you open the preview, and treat a failed build as a failure to repair, not as a page to inspect.

Host identities and capabilities are checked at action time with `site_connect_status`. Unknown fields or omitted measurements remain explicit; do not invent commands or flags for a host program.
