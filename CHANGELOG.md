# Changelog

## [Unreleased]

### Fixed

- Recognize a standalone provider key even when part of it looks like a card number. Real card details still go to the Link setup notice.

- Daytime check-ins lead with a recommendation, carry verified findings into the next wake, and send at most two texts a day. The second waits for your reply. The morning rundown, requested results, and blockers have separate delivery rules.
- A meeting time already reported in the rundown, a watch, or a wake stays quiet until the meeting moves again.

### Removed

- Remove the built-in Thorbit integration. Connect your own MCP servers and skills through local configuration.

## [0.40.18] - 2026-12-16

### Added

- Choose an HTTP, MCP, or CLI calendar adapter for Messages, reminders, and connected calendar tools. Ask for the saved calendar snapshot when live access is unavailable.

### Fixed

- Keep saved calendar events and reminder history through restarts without MCP Scraper. Hold reminders from a previous calendar source until the selected reader refreshes.

## [0.40.17] - 2026-12-16

### Fixed

- Load a newly added plugin’s skills in the same conversation turn as the installation.

## [0.40.16] - 2026-12-16

### Fixed

- Accept a direct request to add the named local plugin folder over iMessage. Ask before supplying saved credentials to its servers.

## [0.40.15] - 2026-12-16

### Added

- Add a local portable or Codex-compatible plugin to discover its bundled skills and MCP tools without MCP Scraper.
- Find and use an installed command-line program from a regular conversation, including when site building is disabled.

### Fixed

- Search newly available tools from an added MCP server during the current conversation, and refresh a connected server's tool catalog when it changes.

## [0.40.14] - 2026-12-16

### Fixed

- Open existing state that includes newer scheduler checks, calendar identities and move receipts, and saved review details. Keep those records when saving after an upgrade.
- Keep calendar snapshots and reminder history for sources the current refresh did not check.

## [0.40.13] - 2026-12-16

### Fixed

- Find a named inbox by its current connected account and verify access with a live read.
- Search every ready Gmail mailbox when asked to check all inboxes. Discover inbox reads and received-mail operations for other connected providers, then report which inboxes were reached.

## [0.40.12] - 2026-12-11

### Fixed

- Ask to save a credential in ordinary language or say “Store it” after sharing one in a direct iMessage. The agent stores it privately, replies with a masked receipt, and can find it for authorized work.

## [0.40.11] - 2026-12-10

### Added

- Get a short hotel-search update when a verified finding is ready and the search is still underway.
- Ask for a hotel in Messages without giving a link. The Mac searches through Familiar Chrome, carries short findings between sources, and replies in the original chat.

- Include the Familiar Chrome extension source and its build instructions. The signed Mac companion is installed separately.

### Changed

- Document Familiar Chrome setup, the first browser check, and model choices for Venice and xField.

## [0.40.10] - 2026-12-10

### Added

- Use the paired Familiar Chrome profile from Messages. Turn on Chrome control once for browsing and choose separately whether form entry and submission should ask. A compatible signed Familiar companion is required.

### Fixed

- Route verified owner texts to Familiar Chrome when Messages also checks for attachments.

## [0.40.9] - 2026-12-10

### Fixed

- Start another background goal while existing goals wait for input or a timer. Ready goals advance through the existing background scheduler.
- Store each goal separately in local SQLite. Existing goals keep their progress and wake times when the agent saves its state after updating.

## [0.40.8] - 2026-12-10

### Fixed

- Local Browser verifies a named form result against the browser window's title. Page headings and embedded frames cannot pass the result check.

## [0.40.7] - 2026-12-10

### Fixed

- The Local Browser skill can verify a known confirmation page when an approved button press changes the page title. Reinstall the updated skill package if you already use a pinned copy.

## [0.40.6] - 2026-12-10

### Fixed

- Daytime reviews verify work before recording that it was already handled. Review status can name the completed goal that supported the decision.

## [0.40.5] - 2026-12-10

### Fixed

- Project setup and Next.js preview recovery install locked development and optional dependencies so local build and test tools are available even when npm defaults to a production-only install.

## [0.40.4] - 2026-12-10

### Fixed

- Local Next.js previews restore missing Next.js packages from the project’s npm lockfile under the existing project build permission.

## [0.40.3] - 2026-12-10

### Fixed

- Mac setup and startup now select the working Homebrew GitHub CLI if a broken copy earlier in the shell's search path blocks skill imports.

## [0.40.2] - 2026-12-10

### Fixed

- Read the text of an exact public source in one assistant tool call. The page read handles extraction progress and report retrieval internally and returns the source link with a short text result.

## [0.40.1] - 2026-12-10

### Fixed

- Check the venue’s own reservation page for a verified direct contact or booking link when automated booking is unavailable. Keep the requested time and party size with the handoff and report a reservation as confirmed only after the provider confirms it.

## [0.40.0] - 2026-12-10

### Added

- Compare hotels in a private Messages attachment that sorts sourced options by fit, comparable full-stay total or travel time, and distinguishes current rates from recorded totals. A connected Brek server supplies live room rates and matching cancellation terms.

### Fixed

- Local setup recognizes the locked packages npm places alongside the installed app and repairs missing or mismatched versions before startup.

## [0.39.14] - 2026-12-10

### Fixed

- Start Mac setup from a released download before installing Git or Node. Project fixes record missing dependencies in versioned setup so a clean install can reproduce them.

## [0.39.13] - 2026-12-10

### Fixed

- Check the relevant live record when a requested answer depends on a current fact, even when the owner leaves the source implicit. Requests with sufficient context can proceed directly.

## [0.39.12] - 2026-12-10

### Fixed

- npm installations carry the same dependency lockfile as source installs. Setup can reinstall missing or broken packages at the locked versions and verify them before starting.

## [0.39.11] - 2026-12-10

### Fixed

- Mac setup replaces a broken Playwright Chromium download and verifies that the replacement launches. Startup also checks that the Apple Git required by local skills can run.

## [0.39.10] - 2026-12-10

### Changed

- Daytime review status explains when recent conversation, delivery hours, message spacing, a meeting, or the daily text budget is holding a queued follow-up.

## [0.39.9] - 2026-12-10

### Fixed

- Mac setup checks that Chrome can run and that every declared Node package loads. It repairs missing or broken dependencies in checkout installs and can reinstall a broken Homebrew copy of Chrome.

## [0.39.8] - 2026-12-10

### Fixed

- Daytime reviews withdraw a linked follow-up when its saved interest is no longer active, even if it has no goal.

## [0.39.7] - 2026-12-10

### Fixed

- Mac setup repairs a broken Node or npm installation and can reinstall the Messages tool when an upgrade leaves it unusable.

## [0.39.6] - 2026-12-10

### Fixed

- Daytime reviews can finish quietly when a verified alternate source resolves an earlier failed check. Unresolved checks still show as incomplete.

## [0.39.5] - 2026-12-10

### Fixed

- Daytime reviews keep failed or partial source reads out of follow-up texts and report incomplete checks accurately.
- When a daytime finding is linked to an open goal, delivery checks the goal again and drops the text if the goal has closed.

## [0.39.4] - 2026-12-10

### Fixed

- Mac startup checks whether GitHub CLI actually runs and repairs missing or broken Homebrew installs before starting. Setup and startup check the same Apple Python interpreter.
- Setup can find the Messages tool when the checkout is reached through a symbolic link.

## [0.39.3] - 2026-12-10

### Fixed

- Setup picks the same Messages tool as the worker on Apple silicon and Intel. Repairing another dependency reuses npm packages that already match the checkout's lockfile.

## [0.39.2] - 2026-12-10

### Fixed

- Daytime reviews retry a failed start within the same slot and keep the most recently dropped interests in view.

## [0.39.1] - 2026-12-09

### Fixed

- Starting the assistant with npm runs the same dependency repair as the Mac launcher. Startup also checks that the enabled local Node and Python sandboxes and desktop helper can run.

## [0.39.0] - 2026-12-09

### Added

- Ask for a group expense splitter in Messages. Open the attachment to edit costs, choose who shares each expense, and see how to settle up. The attachment opens offline.
- Create an expiring guest link to a sent expense file. With a private Files HTTPS gateway configured, approve the exact file and expiration in Messages, then share the returned link. Revoke the link from the same chat while keeping the original file.
- Forget can remove matching saved shares and disable their links after you approve the cleanup. Copies recipients already saved stay with them.

## [0.38.2] - 2026-12-09

### Fixed

- Startup repairs missing local runtimes and browser dependencies and restores packages when the checkout lockfile changes.

## [0.38.1] - 2026-12-09

### Added

- Set up the Claude chat bridge on a connected Mac or Linux computer with one command that installs and verifies its pinned dependencies.

## [0.38.0] - 2026-12-09

### Added

- Ask the assistant to forget saved information in Messages. It previews the scope, checks your confirmation in the same chat, and verifies the cleanup before reporting success.

## [0.37.5] - 2026-12-09

### Fixed

- A proactive text canceled before it sends gives back its place in the daily budget. A later review can bring up the same finding after verifying it again.

## [0.37.4] - 2026-12-09

### Fixed

- Daytime review findings that hit the daily text limit or a full queue stay in the review receipt and cannot resurface as old text in the next rundown.

## [0.37.3] - 2026-12-09

### Fixed

- Mac setup checks that the Messages command can send over iMessage only and repairs an outdated Homebrew install before starting the assistant.
- When the agent fixes a missing development dependency, it records the requirement in the project setup so it can be installed again on another machine.

## [0.37.2] - 2026-12-09

### Fixed

- Daytime reviews can use page text saved by the web connector. The review cites the read that opened the page content.

## [0.37.1] - 2026-12-09

### Fixed

- Daytime reviews try another relevant source when a read fails or comes back empty. An empty web extraction cannot by itself trigger a text.

## [0.37.0] - 2026-12-09

### Changed

- When daytime reviews are on, newly learned interests inform those reviews. One casual mention no longer starts a separate inferred goal alongside them. Existing follow-ups retain their saved work.

## [0.36.2] - 2026-12-09

### Fixed

- Upgrade instructions run the Mac dependency installer so an update can restore missing runtimes, packages and browser binaries before restart.
- Mac setup builds the desktop helper on Apple Command Line Tools installations that contain a known duplicate Swift module declaration.

## [0.36.1] - 2026-12-09

### Added

- Opt in to a local report showing what went into the latest model request. It records sizes and attempts without saving prompt text, tool results or credentials.

## [0.36.0] - 2026-12-09

### Added

- Enable six read-only daytime reviews with `EA_DISCRETIONARY_REVIEWS=1`. The assistant looks for a verified finding that could affect current work or a decision, and stays quiet when it finds none.
- Ask in Messages why a daytime review stayed quiet, what it checked, or when it will run again. The assistant answers from its saved receipts.

## [0.35.2] - 2026-12-09

### Fixed

- Install Homebrew when a required package needs it, and verify the local Node and Python sandboxes and desktop helper during Mac setup.

## [0.35.1] - 2026-12-09

### Fixed

- Pick up a browser request after an opening sentence, so an enabled browser can use its existing permission.

## [0.35.0] - 2026-12-09

### Added

- Enable control of a specific local browser once in Messages. The browser stays enabled across tasks and restarts until you revoke it.
- Ship the Local Browser skill for finding an open page, using an approved control, and checking what changed in the same window.

## [0.34.2] - 2026-12-09

### Fixed

- Install missing Mac dependencies during setup and add a repair command that restores dependencies without touching account settings. Website verification has its own Playwright Chromium installation.

## [0.34.1] - 2026-12-09

### Fixed

- Wide Research verifies the requested facts and includes a source link and exact supporting excerpt for each finding.
- A batch with no verified findings explains what blocked the checks in a text message.
- Finished goal results go out before the next calendar and other background checks.

## [0.34.0] - 2026-12-09

### Added

- Give iPhone Agent its own pilot email address. Read incoming mail from Messages, approve each outgoing email, and look up booking replies by their reference. See the [pilot email setup guide](docs/pilot-mail.md).

## [0.33.1] - 2026-12-09

### Fixed

- Show the exact Familiar controls for a Link checkout, including inspecting the checkout before approval and confirming autofill before you click Pay.

## [0.33.0] - 2026-12-09

### Added

- Ask in Messages to turn Tapbacks off or back on. You can check the saved preference through the same settings tool.
- Ask in Messages for Link wallet setup or checkout help. For eligible Stripe checkouts, iPhone Agent guides you to Familiar’s protected autofill. Review and confirm each payment yourself. See [Link checkout](docs/settings.md#link-checkout).

### Security

- Keep detected card numbers and security codes out of the assistant’s credential store, model requests, and working history.

## [0.32.0] - 2026-12-08

### Added

- Browse and read approved existing Codex and Claude Code chats. Send exact approved wording to the original session from Messages while it retains its own tool permissions. Codex requires native queue support, and Claude Code requires its channel enabled for the selected session. See the [coding chat setup guide](docs/coding-chats.md).

### Fixed

- Batch newly loaded skills into one Messages notice. An unchanged skill stays quiet when it loads again in the same worker session.

## [0.31.0] - 2026-12-08

### Added

- Save a credential from a verified direct iMessage before it reaches the model or assistant history. Get a masked receipt after the local save is verified.

## [0.30.0] - 2026-12-08

### Added

- View and change the standing approval limit in Messages. It defaults to ten, and lowering it keeps existing grants active.

### Fixed

- Apply the same checks to new and saved MCP connectors. Skip invalid saved settings on startup while continuing to load valid connectors.

## [0.29.0] - 2026-12-08

### Fixed

- Run installed skill scripts in the local sandbox without an E2B account. The script can import sibling modules and read bundled templates and assets from the approved revision.
- Recognize the active Mac desktop correctly after switching users. Desktop operations still require an unlocked session and the relevant approvals.
- Tell the assistant how to use supporting skill files and verify saved deliverables.

### Added

- Let owners with a configured E2B sandbox choose it as their preferred backend.

## [0.28.0] - 2026-12-08

### Added

- Enable `run_code` to ask from Messages for sandboxed Python, JavaScript, or TypeScript on the Mac. Optional remote execution uses a separately configured sandbox.
- Ask in Messages to inspect or operate a specific Mac app. Desktop consent is tied to the foreground session and approved target. Remote runs have no desktop access.
- Keep notes in a local Life workspace and review proposed task changes in Messages. The assistant confirms a change after the owning task system records it.
- Install complete skill folders from a pinned GitHub commit or a verified ZIP. Approve the exact package revision to run a named script after isolated syntax validation.

## [0.27.0] - 2026-12-07

### Added

- Ask in your own words which standing permissions are active, how long they last, and what can be pre-approved.
- Revoke one standing permission in Messages and keep your other grants. New standing permissions still require your approval.

## [0.26.0] - 2026-12-07

### Added

- Review and approve an exact supported action in your direct iMessage chat. iPhone Agent resumes the approved action and reports the outcome in the same chat.
- With a connected Gmail account that supports filing, approve one filing action or give the same operation limited standing permission on that account. Provider-side Google approval stays with Google.
- Text `Test permissions` to try one-time approval and get a local receipt without contacting a service.

## [0.25.1] - 2026-12-07

### Changed

- New installations save assistant state in SQLite on the Mac, including when MCP Scraper is connected. Existing installations keep their configured storage. Copy and verify existing vault notes before switching to local-only storage.

### Fixed

- Replies can save and send while scheduled CRM updates and other background checks wait on their sources.
- A scheduled run checks that its task is still current before making changes or sending a result.

## [0.25.0] - 2026-12-07

### Changed

- For longer requests, the assistant can acknowledge with a native Tapback when available or a short text. It sees which replies were delivered and when, so a progress text can add a verified milestone without repeating the opener.
- Independent questions can start in their own model session and reply while earlier work is still running. Additions and stop requests still apply to the work they refer to.
- Reports can include a separate Messages text with a recommendation and a decision you can reply to without opening the attachment.

### Fixed

- A model’s empty check-in choice stays quiet instead of appearing as “null”.
- Tapbacks and typing indicators use the current foreground Mac account and screen lock after switching users. Run the agent in the signed-in Messages account’s graphical session for these controls.

## [0.24.0] - 2026-12-07

### Changed

- Replies arrive without an assistant label. For longer work the assistant can write a brief acknowledgment and choose a fitting reaction.
- Ask about the current model or request a switch in ordinary language. Checking for finished coding runs can happen while the assistant answers an incoming text.

## [0.23.1] - 2026-12-07

### Fixed

- The assistant checks current evidence before answering about ongoing work. If the first read is incomplete, it continues or checks another relevant source. If access or a tool blocks the work, it explains the blocker and which checks it tried.
- Scheduled CRM changes require an exact message and matching record evidence. Gmail threads with HTML-only messages use a second, text-mode read of the exact message.

## [0.23.0] - 2026-12-07

### Changed

- Ask where a background goal stands to see recorded progress, what it is waiting for, and whether Messages confirmed delivery of its result.

## [0.22.0] - 2026-12-07

### Added

- When a fresh source makes a draft or checklist useful now, the assistant can offer it in Messages. Start or hide an offer by replying. The assistant rechecks the sources before preparing anything and keeps the result private.

### Fixed

- If preparation of a coding-run completion text is interrupted, the notice stays pending. Run status shows what Messages confirmed once sending starts, and an uncertain send does not repeat after restart.

## [0.21.0] - 2026-12-07

### Added

- Ask for wide public research on several named subjects and the same questions for each. The assistant checks up to three subjects at once, resumes unfinished work after a restart, and sends one report with verified sources and gaps.
- Save an assignment for later and start it when you are ready. Corrections to a running goal take effect before older work or results can be delivered.
- Switch the usual model across configured providers by text after a live tool-call check. You can ask for a specific provider’s model list or restore the startup model.

### Fixed

- Vault sync keeps newer edits when an older push is retried or a restore overlaps a local change.

## [0.20.0] - 2026-12-04

### Added

- Text “Show approval settings” to see your current mode. Text “Approvals: proceed” to reduce repeated approvals for work you asked for, including commissioned background work, and “Approvals: ask” to restore the default. The release does not switch your mode. Destructive site commands still require an instruction for the exact action.
- Give a single linked Vercel project standing permission to publish during requested work. The assistant verifies the project when it saves the grant and checks the target and current grant before publishing. Preview builds and general command permissions are separate.
- Review a private nightly failure report on the Mac. Reports group recorded failures, distinguish observations from likely causes, and suggest checks. The worker keeps 30 days of diagnostics. The journal records timestamps, failure categories, and applicable HTTP status numbers.

### Changed

- Ask for read-only research in everyday language such as “take a closer look and get back to me.” Clear requests can continue in the background, and uncertain intent stays in the conversation.
- The assistant checks saved context when earlier work, people, decisions, preferences, or commitments matter. It rechecks changing facts, carries corrections through affected work, and checks current state before delivering background results.
- Memory guidance explains what is worth keeping, how to attribute it to a source, and how to reconcile corrections without saving competing versions.

### Fixed

- Ready replies can go out while Messages opens or clears the typing indicator. A slow request can get one short update based on progress the assistant actually observed.
- Site project lookup can find an existing managed folder even when its project record is missing. Production errors distinguish a restriction on the current run from a missing instruction.

## [0.19.1] - 2026-12-04

### Changed

- Keep exploratory conversations open while you are still deciding what you want. When you ask for work with a clear finish condition, the assistant checks whether a goal already covers it before starting another.
- When background work picks up saved notes, the assistant rechecks assumptions or blockers that affect the next step. It can change the approach while keeping the outcome and choices you gave it.
- For interests you mention in passing, a short investigation starts with what it could settle for you. The assistant can follow a useful finding into a more specific search, check the tradeoff that matters, and offer a next step it can actually take.
- When a decision is needed, the assistant does the preparation it can within the request, shows what is ready, and asks for the choice that affects what happens next.
- A scheduled watch looks for evidence that work was finished before chasing its deadline. When that is still unclear and matters now, the notice says what was checked and makes it easy to say it is handled.
- Before promising to check back, the assistant looks for a reminder, watch, or running job that can deliver the update. If none is set, it schedules the check when the request covers it or says it is not set.

## [0.19.0] - 2026-12-04

### Added

- Ask for long research in the background. The assistant can save it as a goal before confirming it will continue.
- Find current and retained finished goals by title, topic, or ID. Goal results show execution and delivery separately.
- Search saved facts, chats, and local work with `recall_search`. Name the connected sources to include calendar meetings, CRM contacts or organizations, Gmail, or Slack where search is supported. Each source reports its coverage.

### Changed

- Explicit decisions, corrections, and commitments can become searchable soon after their messages are saved. When background learning is on, the assistant reviews other recent chats after ten idle minutes or five pending exchanges.
- Automatically continued research uses a read-only tool set plus its own work file. Use a separate request for sends, publications, or other changes.
- Back up the assistant data before updating if you may need to roll back. Older builds may reject goals saved with the new continuation fields.

### Fixed

- Hold the background handoff when a newer message is still being interpreted. A failed page extraction cannot count as completed research.
- Preserve long reply and goal content through Markdown attachment delivery when it exceeds the document formatting limit.
- Report an unreadable chat archive as unavailable in recall so it stays distinct from a successful empty search.

## [0.18.0] - 2026-12-04

### Added

- Meeting briefs recall relevant earlier decisions and newer texts, cite the source turns, and check current threads and commitments before suggesting next steps.
- Find GitHub repositories and Vercel projects in background work. Clone or update a site project, search its files by line, and run its npm checks with a project build grant.
- Check static and Next.js pages locally in Chrome at phone and desktop widths, with support for clicks, sample inputs, and keyboard checks.

### Changed

- The bundled assistant and memory skills live under `skills/system/`. Their names still work as before.
- A preview-only hosting grant covers preview deployments. Production publishing requires your instruction in the current conversation.

## [0.17.0] - 2026-12-04

### Added

- A durable memory of facts from old chats, searchable with `memory_recall`.

### Changed

- Read-only search tools run side by side in one step.
- The nightly run keeps lines it removes from MEMORY in durable memory.
- Before updating, stop the assistant and back up its data folder. This release upgrades the local SQLite database to schema 2. Returning to 0.16.0 with local notes requires the pre-upgrade backup. See the [upgrade guide](https://github.com/VilovietaSEO/iphone-ai-agent/blob/v0.17.0/docs/getting-started.md#before-updating-to-0170).

## [0.16.0] - 2026-12-04

### Changed

- The code is organized into domain folders. The root holds the entry point and its end-to-end tests. Scripts that import internal modules directly need their new paths.

## [0.15.0] - 2026-12-04

### Added

- The assistant can use Venice with `EA_PROVIDER=venice`. Model names can include a provider prefix, including for individual skills. The xfield catalog is available, with live completions awaiting verification on a funded account.

### Changed

- The assistant can make its permission judgment through the selected provider. OpenRouter keeps its dedicated decisions endpoint.
- Conversation compaction adjusts to smaller model context windows when the provider reports their size.
- The spending report uses the selected provider's account data where supported and includes the assistant's local usage totals.

## [0.14.1] - 2026-12-04

### Fixed

- A note you edited on this Mac while the vault was unreachable is no longer replaced by the vault's older copy on the next start. The vault's version is kept aside in a conflicts folder.
- On a first start after updating, if your saved notes cannot be restored from the vault, the assistant now stops with a clear message and does not start blank and overwrite them. `EA_MEMORY=local` still starts fresh.
- Notes are pushed to the vault only after the vault has been read, so a start while it is down cannot overwrite it.
- One note the vault refuses no longer blocks the others, and a note that changed in both places is resolved with your local version kept.
- Learning from your conversations is retried after a model failure instead of being skipped.
- A connected program that crashes or times out reconnects on the next call.
- A program's key no longer shows up in its error messages, and the approval text shows each argument of a command as one argument.
- `EA_STDIO_SERVERS=0` now also stops saved command programs from starting.
- Rewriting the current picture needs its skill loaded, learned quotes must be longer, and the documentation describes the quote rule accurately.
- Startup no longer waits for the vault when notes already exist on this Mac.

## [0.14.0] - 2026-12-04

### Added

- A TOOL PREFERENCES note and an update skill for each of the assistant's notes.
- The assistant's notes, state and owner context now live in a fast local database. The MCP Scraper vault is a background backup that restores the local database when it is empty, and the assistant runs with no MCP Scraper at all. A readable Markdown copy of the notes is kept next to the database.
- `mcp_server_add` accepts a command, so MCP servers that run on this Mac can be connected.

### Changed

- The system text never changes. The notes, skills and tool guides arrive in a separate context message, so the start of every request stays the same and is cached.
- MCP Scraper is recommended and no longer required.
- The conversation checkpoint asks for absolute dates, keeps your constraints in your own words, and no longer records which tools are loaded.

## [0.13.0] - 2026-12-03

### Added

- The project adds the `iphone-ai-agent` package and command with `install`, `start` and `version`. The GitHub release contains the source. npm registry publication is pending.

## [0.12.0] - 2026-12-03

### Added

- A social preview card for the repository.
- A contributing guide, a code of conduct, a security policy, issue forms and a pull request template.

### Changed

- The opening line of the README says what the project is in the words people search for: a self-hosted AI agent and personal AI assistant for iPhone that texts over iMessage.

## [0.11.0] - 2026-12-03

### Changed

- Vanilla Page Design teaches editorial reading flow, preview-led accordions, and meaningful links between related sections of a finished guide.
- Vanilla Page Design includes color and elevation styles for comparable editorial cards, with a visible preview and optional detail.
- Vanilla Page Design includes runnable Reading Room, Blog Article, and Chapter Portal templates that share a single manuscript packet.
- Vanilla Page Design now offers three editorial templates with chapter summaries, key notes, semantic emphasis and restrained color roles.
- The floating guide search bar and its results panel are centered across phone, tablet and desktop widths.

## [0.10.0] - 2026-12-03

### Added

- `page_preview_check`. It opens a built page in a real browser on the Mac at phone and desktop widths, in light and dark, measures side scrolling, broken pictures, small tap targets, failed requests and page errors, looks at the screenshots, and compares the page with the design that was asked for. It reads the page and changes nothing, and it is offered from the first round with no skill.

### Changed

- The standing context and the plain prompt now say that a page is not done until it has been looked at: after every deploy the assistant runs the check with the design the owner asked for, fixes what it finds and checks again, even when asked to skip it, and says which views were checked and what could not be.
- The site-builder, html, nextjs and vanilla-page-design skills use `page_preview_check`. They used to say to take a screenshot with `extract_url` and look at it with `view_image`, which gave the assistant no picture it could look at: the screenshot comes back inside the result, not as an address.
- The Vanilla Page Design skill reads a finished guide or article as a responsive reading page: a contents rail, local keyword search with jump links, and carousels with shareable images. It moved to `skills/vanilla-page-design`.

### Changed

- Vanilla Page Design is a standalone skill and now focuses on presenting finished guides, with a documented mobile search dock, desktop contents rail, and shareable image carousels. The example keeps section jump links available on unmatched searches and restores focus from the mobile contents sheet.

## [0.9.0] - 2026-12-03

### Added

- A Vanilla Page Design skill for plain HTML sites and artifacts, with light, dark and system themes, accessible disclosure patterns and a working example.

## [0.8.2] - 2026-12-03

### Fixed

- The connections overview is offered from the first round of every conversation, without a skill. It was only reachable through a skill, so a question such as what the assistant could reach, or a request to install a program, was answered from the older search tools and could include a claim about a program that no tool had checked. The guidance for GitHub and Vercel questions now says to run the overview before saying a service is connected or a program is installed or signed in.
- `github_search` and `vercel_search` say in their descriptions that they read through a saved token and say nothing about the programs on the Mac.
- `github_repos_list` and `github_work_list` read through the saved token when the GitHub program is missing or not signed in, so the owner's repositories can be read whenever either route works.
- When a service is readable through the saved token but its program is not ready, the overview says reading works and the program is needed only to run commands and deploy.

## [0.8.1] - 2026-12-03

### Fixed

- The connections overview shows an account the owner connected as a route of its own. It used to know only the program on the Mac and a saved token, so it could show a service as not connected while the assistant was already reading it through a connected account. A connection now lists its open routes, and for a connected account it shows whether the account is working, whether the assistant may act in it, and what it can read.
- When a program is missing but a connected account works, the next step says that reading works and that the program is needed only to run commands and deploy.
- When the list of connected accounts cannot be read, the overview says so instead of leaving the route out.

## [0.8.0] - 2026-12-03

### Added

- `connections_overview`. It shows what is connected: GitHub, Vercel and Netlify, each with whether its program is installed and signed in, which account, which routes are open (the program on the Mac, a saved token, both or neither), what can be seen through each and the one next step. It also says the accounts are the ones the assistant runs as, so a program installed under the owner's own Mac account is not visible.
- `github_repos_list` for the owner's repositories and organisations, and `github_work_list` for pull requests, issues and Actions runs in a repository, the pull requests the owner opened and the ones waiting for their review.
- `vercel_read` for Vercel's projects, deployments with their status, domains, and one deployment's details or build log, through the Vercel program on the Mac.
- `site_program_discover`, which lists programs already on the Mac for the account the assistant runs as that are not yet switched on, including Homebrew's list.
- A `connections` skill that loads these tools when the owner asks what is connected, what is on their GitHub or Vercel, or whether a program is installed.
- Every list says how many it holds and whether there may be more.

### Changed

- `vercel_search` says how many projects matched and whether there may be more, shows up to 50, and follows Vercel's paging for up to 300 projects. It used to ask for 20 and show 12 without saying so.
- A Vercel draft says which route it will publish by, which plan the team is on, and that publishing needs the free Hobby plan and a personal or non-commercial site.

## [0.7.2] - 2026-12-03

### Fixed

- A global npm install made by the assistant lands where it can be used. It used to go to the shared global folder, which the account the assistant runs as often cannot write to, so the install failed and the assistant asked for it again. Global installs now go to `~/.npm-global`, which is searched.
- The site-builder instructions say that a program installed under the owner's own account is not visible to the assistant, so the assistant installs it itself.

## [0.7.1] - 2026-12-03

### Added

- A `site_program_list` tool. It lists every program the site tools can run, whether each is installed right now and in which folder, and the folders searched. It looks again on every call, and the site-builder instructions tell the assistant to run it after an install and before saying a program is missing.

### Fixed

- A program installed with npm, bun, volta, cargo, pnpm or nvm is found. The site tools used to look only in Homebrew's folder, `/usr/local/bin`, `~/.local/bin` and `/usr/bin`, so a program installed anywhere else read as not installed and the assistant asked for it to be installed again. Those folders are searched too, and again on every call, so an install made after startup is seen at once.
- A "not installed" answer names the folders searched and points to Homebrew, which always lands in a folder that is searched.

## [0.7.0] - 2026-12-03

### Added

- Tracked work outranks the summary of old conversation. The assistant is told that where the summary of older conversation disagrees with the system's own list of ongoing work, the list is right. When a summary is written, the decision model checks it against that list; a summary that disagrees is sent back once with the reason, and a second that disagrees falls back to the reduced-detail summary.

### Changed

- The goals block now gives each goal and loop a status from a fixed list, when it started, the step it is on out of the steps it has, the last failure or when the owner was last told, and when it next runs.
- The summarizer is told not to record the status of work the system tracks: goals and loops, schedules, replies owed, promises and to-dos.

## [0.6.0] - 2026-12-02

### Added

- A compaction note. When older conversation is compacted, the assistant is told when it happened, through which exchange, how many exchanges it covered, that nothing was deleted, how to search and read them with `conversation_search` and `conversation_open`, which compaction it is, and whether it has reduced detail.
- A large read is described before it is loaded. The first time a tool result is over the usual size, the assistant gets its size, its approximate tokens and the first 500 characters, and can narrow the request or repeat the same call to load all of it, up to four times the usual size.

### Changed

- A tool result over the usual size is no longer refused outright. It is refused only above four times that size.

## [0.5.0] - 2026-12-02

### Added

- `conversation_open`. After `conversation_search` finds an exchange, the assistant can read it with the exchanges around it, choosing just that one, three either side or ten either side, and read on earlier or later from the ends. The result is quoted history, held to a character budget.

### Changed

- `conversation_search` now returns each match as an id, a date, a short title from the owner's text and a one-line summary of the reply, with the tools used and, for a word found only deep in a long message, a short passage around it. It matches titles first, then summaries, then the full text, and ignores filler words. Before, it returned a raw excerpt of both sides.

## [0.4.0] - 2026-12-02

### Added

- Goals and loops by plain words. The assistant asks what finished looks like, or for a loop when to stop, only when the owner has not said and it is not plain from the request.
- A goal is sized before it starts, at 24, 48, 64, 88, 112 or 136 steps, by one question to the decision model.
- A step can text the owner something they should know straight away while the work carries on, such as a missing sign-in that blocks publishing. The first step checks that the result can be handed over the way it was asked for.
- A goal can rest until a later time between steps, and a loop waits its interval between passes.
- Waiting on something slow. A goal can start later, and a goal or a step can wait for something by naming a read-only tool to check on a timer. Each result is judged as happened, not yet or failed; a check uses no steps, and the assistant is woken only when the wait is over.
- A decision when work is stuck. After 12 failed steps in a row, or a wait that never ends, the decision model is shown the record of what failed and chooses: wait and try later, take another route, send what exists, ask the owner, or stop. A goal recovers at most three times.
- Two settings the owner changes by text: the steps between updates (24) and the steps of background work a day (144).

### Changed

- Background work no longer stops after 24 steps. Every 24 steps it texts a short update and carries straight on. When its steps are used, the decision model is asked whether what finished looks like has been met: if so the work ends, and if not it is given more steps. Something the assistant looked into without being asked is still limited to four steps.
- Background work can now spend more than before. A goal used to end after 24 steps; it now runs until it is judged done, up to 144 steps a day across all goals, and each step is a working session of up to 60 model calls billed to the owner's key. Text the assistant to lower the daily number, or to stop a goal.
- The code for goals moved into `autonomy/goals`, one job per file. See [the folder's README](autonomy/goals/README.md) and decisions [004](docs/decisions/004-long-work-is-sized-checks-in-and-is-judged-against-done.md) and [005](docs/decisions/005-stuck-work-is-decided-from-a-record-of-what-failed.md).

### Fixed

- The text sent when background work ran out of steps was a fixed sentence followed by the assistant's raw working notes. Every update is now written by the assistant for the owner.
- A failed background step threw away its error and kept only a count. Each failure is now recorded with its reason, the log names it, and the text sent when work stops says how many tries were made, over how long, and what the last failure was.

## [0.3.0] - 2026-12-02

### Added

- Read receipts and typing dots, with System Integrity Protection left on. With `EA_PRESENCE=1` the assistant opens the owner's conversation in Messages when a text arrives, which marks it read, and types a placeholder into the message box to show the dots while it works, clearing it before the reply. `EA_PRESENCE=read` leaves the dots out. The Mac must stay unlocked on the assistant's login with Messages open.
- A guide to adjusting the assistant, [docs/settings.md](docs/settings.md): what to change by text, how to change a setting, and the settings grouped by what you want.

### Fixed

- A tapback could fail because the owner's conversation was not the one showing in Messages. With `EA_PRESENCE` on, the conversation is opened before a tapback is sent.
- When a tapback could not be sent, the log now says why: Automation not allowed, Accessibility not allowed, or the Messages window not responding because the screen is locked or another user is on screen. Before it said only that the tapback did not go through.

## [0.2.0] - 2026-12-02

### Added

- Pictures and videos by text. A text that comes with a picture or a video, or is nothing but one, now reaches the assistant with a note saying what came. `attachment_view` shows it a picture. `video_watch` plays a video: a frame every two seconds taken on the Mac, the sound transcribed, up to 60 frames unless asked for more, and a long video spread out so all of it is covered. The frames go to the model four to a request, up to 50 requests at the same time, each retried twice if it fails, and one last request combines the notes with what was said. A part that never comes back is named in the answer and the rest is still used. Nothing needs installing: frames come from a small helper in `imessage/video-frames`, built from the Swift source beside it. Each look sends the picture or the frames to your model on OpenRouter. `EA_MEDIA=0` turns it off.
- `second_look`. Being held is a first judgment. The assistant can make its case once per held change, and a quote of the owner's words is checked against the saved conversation before it counts. If the second judgment clears it, the change is made without asking him.
- Rules the assistant and the owner can both adjust. The owner's own standing rules live in SOUL under "Go ahead without asking" and "Always ask first", and only his words change them. What the assistant learns he does not mind goes in AGENTS under "Learned go-aheads", which the assistant maintains itself. The judgment reads all three every time.
- Built-in Thorbit connections: an offer server that needs no key and connects at start, and Thorbit data and Thorbit Reviews servers that connect when the owner texts a Thorbit key, through the new `thorbit_connect` and `thorbit_disconnect` tools. A bundled `thorbit` skill tells the assistant how to use them. `EA_THORBIT=0` removes all of it. This brings the bundled skills to 31.

### Changed

- Changes are now judged by whether the owner would want a say first, not by proof that he asked for that exact change. This applies when the assistant is about to change something after reading outside content, when something reaches other people, and in every run nobody is watching. It goes ahead with what he asked for and with ordinary work he would not think twice about, and holds what reaches other people in his name, spends real money he has not agreed to, removes something of his he did not mention, breaks a rule of his, or has no link to anything he said or set up.
- Scheduled tasks and the assistant's own runs can now use tools that change things or cost credits when that judgment finds the run calls for it. Before this they could only read. Sending mail or messages to other people from such a run is still limited to the drafts and replies the run is set up for. If you would rather be asked, tell the assistant so and it keeps that as a standing rule.
- The assistant searches with more thought. Its research guidance now covers reading what a search request is really asking, resolving what "this" or "my truck" points at, choosing between one search and two to four run side by side, writing queries the way people search, reading titles and snippets before opening a page, and searching again with better words when the first results show the real question.

### Removed

- One bundled skill was removed from the catalog.

### Fixed

- A text that began with the word Thorbit, or with `/thbt`, `/tbt` or `/tt`, was silently ignored. Those were left over from a private setup where a second program shared the phone number. Every text from the owner is now answered.
- Permission the owner gave earlier in a conversation was not counted. The judgment now reads the whole conversation in view, treats his earlier texts as his words, and includes a text he sends while the assistant is working.
- Checking on a running site crawl or audit was refused in scheduled runs, and a scheduled task could not start the work it was set up for, because runs were never offered tools that change things.

## [0.1.0] - 2026-12-02

### Added

- First source-available release of iPhone AI Agent for personal and internal business self-hosting.
- Setup guides for an always-on Mac, a dedicated iMessage account, and an optional prepaid phone number.
- iMessage reminders, recurring briefings, connected tools, and optional Codex and Claude Code runs.
