---
name: nextjs
description: "Implement a selected page change in a real Next.js repository and prove the requested behaviour on a deployed preview. Use when the owner asks to change, fix, add or extend a page, route, layout or component in a Next.js app or site you hold as a project: 'fix this page in the Next.js app', 'add a route', 'change the layout', 'update this component', 'the Next.js build is failing'. For a brand-new site use site-builder, and for an existing plain HTML page use html."
tools: [site_project_list, site_file_read, site_file_list, site_file_write, site_file_edit, site_file_copy, site_file_fetch, site_command, site_permission, site_connect_status, site_program_list, view_image, extract_url, extract_url_status, site_folder_add, site_folder_remove, page_preview_check]
---

# Nextjs

In this assistant the Next.js repository is one of your artifact or site projects. Find it with `site_project_list`, read and change its files with the site file tools, and run `git` and `gh` through `site_command` inside that project. There is no shell and no browser you drive. A local build, a dev server or a repo script is only possible when the owner has switched on `npm` or `node` for the site tools; otherwise the build runs on the host when you deploy a preview, and the host's build result is your build check. Proof of behaviour is the deployed preview, checked with `page_preview_check` at a phone width and a desktop width in light and dark, and read with `extract_url`.

## Purpose
Implement a selected page change in the real Next.js repository and prove the requested behaviour on a deployed preview.

## Design ownership
When the owner or a designer supplies an accepted composition, one named page editor owns its files. Execute that design and stack behavior; return structural changes to its owner instead of composing a competing page. An engineering skill invocation does not require a second editor, report or research acquisition. Reuse the evidence the work already has.

## Workflow
1. Resolve exactly one project with `site_project_list` when this is project work. Read the current exact page, its plan and the known gaps from the project and the conversation before acquiring more evidence.
2. Read the accepted page plan/spec, actual package.json/lockfile/router/layout/component/assets conventions and dirty state (`git status` through `site_command`).
3. Choose the existing design/content/CMS route appropriate to the task; reuse components/chrome and authentic claims.
4. Implement the smallest coherent page outcome including responsive behavior, semantic accessibility, metadata/schema/media where selected. Use the installed framework version and current official docs when its behavior is uncertain.
5. Run relevant repo checks when `npm` or `node` is switched on, then deploy a preview; inspect changed URLs/states at desktop/mobile on that preview, repair actual failures and preserve implementation revision/proof.
6. Report the outcome in the shape under Output Contract.

Read [the execution contract](references/execution.md) before running a repo script or deploying.

## Tooling
Use the repo's declared scripts and installed package manager/runtime; do not invent universal Next.js commands or versions. Run them with `site_command` as a program and a list of arguments, and only when the owner has switched that program on. When it is not switched on, say that the local check was not run, and let the host build the preview.

The first push or deploy with a service in a project gives you a permission request. Pass the question to the owner and record the answer with `site_permission`.

## Auth
Use the account the owner has signed in for the host; check it with `site_connect_status` before you plan around it. Do not copy or print provider credentials, and never ask the owner to send a password or a token.

## Output Contract
Actual changed files/revision, meaningful repo checks and requested rendered behavior; deployment only within the authority the owner actually gave. Return the preview address, what you looked at and at which widths, what you could not check, and the next useful action.

## Operating Rules
- Help the current page/project outcome; apply only relevant procedures. Reuse the owner's choices and actual authorization, and do not add artificial work quotas or mandatory unrelated audits.
- Preserve others' work and separate recommendations, changed files, a deployed preview and live verification. A host build that passed and a page you looked at are distinct evidence states.
- A preview comes first. Production is a separate step that waits for the owner's word.
- You do this work yourself. When the change needs more steps than one reply, carry on with `goal_start` and keep where you are in the work notes.
