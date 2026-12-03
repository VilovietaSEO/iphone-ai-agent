---
name: html
description: "Repair or extend an existing HTML/CSS/JavaScript page in its current source and prove the behaviour on a deployed preview. Use when the owner asks to fix, change or add to a page that already exists in one of your projects: 'fix the menu on the page', 'the layout breaks on my phone', 'add a section to that page', 'the button does nothing', 'change the form'. New pages and new sites belong to site-builder; a Next.js app belongs to nextjs."
tools: [site_project_list, site_file_read, site_file_list, site_file_write, site_file_edit, site_file_copy, site_file_fetch, site_command, site_permission, site_connect_status, site_program_list, view_image, extract_url, extract_url_status, site_folder_add, site_folder_remove, page_preview_check]
---

# Html

In this assistant the page is one of your artifact or site projects. Find it with `site_project_list`, read and change its files with the site file tools, and run `git` and `gh` through `site_command` inside that project. There is no shell, no local server and no browser you drive. Proof of behaviour is a deployed preview, checked with `page_preview_check` at a phone width and a desktop width in light and dark, and read with `extract_url`.

For a plain HTML page with a light and dark theme, accordions or expandable cards, load `vanilla-page-design` for the design and interaction patterns.

## Purpose
Implement a semantic responsive HTML/CSS/JS page outcome on an existing page, verified on the real rendered page.

Use this engineering owner to repair or extend an existing HTML page, or for an explicitly assigned implementation within its incumbent design system. New HTML websites and new pages use `site-builder`. Select that route before starting; do not run both implementation workflows for the same page.

## Design ownership
When the owner or a designer supplies an accepted composition, one named page editor owns its files. Execute that design and stack behavior; return structural changes to its owner instead of composing a competing page. An engineering skill invocation does not require a second editor, report or research acquisition. Reuse the evidence the work already has.

## Workflow
1. Resolve exactly one project with `site_project_list` when this is project work. Read the current exact page, its plan and the known gaps from the project and the conversation before acquiring more evidence.
2. Read the accepted page plan/content/design and real source/assets conventions; preserve existing work.
3. Build semantic HTML and a coherent responsive composition with the required interaction/accessibility states and truthful content.
4. Use existing project checks where a program for them is switched on; optimize selected website images and metadata without inventing a framework dependency.
5. Deploy a preview and inspect the actual desktop/mobile page, repair connected issues and retain source/revision/render proof. Keyboard and pointer paths you cannot exercise from here are read from the source and reported as not exercised.
6. Report the outcome in the shape under Output Contract.

Read [the execution contract](references/execution.md) before deploying.

## Tooling
Use the project's existing tools. Every program runs through `site_command` as a program and a list of arguments, and only when it is switched on for the site tools. The page is inspected on its deployed preview, since nothing can be served or opened on this Mac.

The first push or deploy with a service in a project gives you a permission request. Pass the question to the owner and record the answer with `site_permission`.

## Auth
Use the account the owner has signed in for the host; check it with `site_connect_status` before you plan around it. Do not copy or print provider credentials, and never ask the owner to send a password or a token.

## Output Contract
Real source/artifacts, a functioning preview URL, relevant responsive/interaction/accessibility checks and strongest proved delivery state. Return the preview address, what you looked at and at which widths, what you could not check, and the next useful action.

## Operating Rules
- Help the current page/project outcome; apply only relevant procedures. Reuse the owner's choices and actual authorization, and do not add artificial work quotas or mandatory unrelated audits.
- Preserve others' work and separate recommendations, changed files, a deployed preview and live verification. A changed file and a page you looked at are distinct evidence states.
- A preview comes first. Production is a separate step that waits for the owner's word.
- You do this work yourself. When the change needs more steps than one reply, carry on with `goal_start` and keep where you are in the work notes.
