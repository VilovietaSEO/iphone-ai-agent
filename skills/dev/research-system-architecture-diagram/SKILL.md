---
name: research-system-architecture-diagram
description: "Research and fact-check a software system architecture, then create an evidence-labeled diagram and deliver it as a page the owner can open. Use for system design visuals, architecture reviews, and translating an existing or proposed implementation into a defensible diagram: 'diagram how this system works', 'draw the architecture', 'show me the data flow', 'map what talks to what', 'is this design sound, show me'. The diagram comes as an artifact page, or as Mermaid text in a file when the owner asks for that."
tools: [site_project_list, site_file_read, site_file_list, site_file_write, site_file_edit, site_file_copy, site_file_fetch, site_command, site_permission, site_connect_status, site_program_list, view_image, extract_url, extract_url_status]
---

# Research System Architecture Diagram

In this assistant the diagram is delivered as an artifact page built with the site tools, or as Mermaid text in a file when the owner wants that. The page lives in an artifact project; when none exists for it yet, load `site-builder` as well and create one with it. You can read a system's source only when its repository is one of your projects, and you cannot observe a running system yourself: an observation of installed or running state comes from the owner, or from a command run through `site_command` where that program is switched on.

## Purpose

Turn a described system into a diagram that helps someone reason about ownership, data flow, trust, failure, and migration. Research and fact-check the architecture before drawing it. Produce a diagram that can be edited and a short evidence record that explains what the diagram claims. Put the finished diagram on its page and inspect the rendered page.

## Instruction

- Begin with the user's exact system and the decision the diagram must help them make. A polished diagram cannot repair an incorrect architecture.
- For an existing product, inspect source, configuration, tests, installed/running state, and prior decisions as distinct evidence. Requirements describe intent; code and live behavior establish different parts of reality. Label current and target states visibly. Whatever you could not inspect stays labeled as not inspected.
- Verify platform rules, protocol contracts, and version-sensitive recommendations against primary documentation. Use measurements or a reproducible probe for implementation claims. Treat tutorials, social videos, image-search results, and benchmark anecdotes as leads, not authority.
- Research component imagery after the architecture is clear. Prefer simple shapes and text when they communicate ownership more accurately than icons. If an asset helps, use an official or clearly licensed source, record its URL and license, and do not imply that an illustrative icon proves an implementation.
- Draw the fewest views needed to explain the system. Show process and trust boundaries, authority gates, persistent stores, caller paths, and significant failure or fallback paths. A diagram must distinguish a proposed component from a live one.
- Preserve the user's medium and authority: writing a diagram does not authorize changing product code, registering services, publishing a site, or modifying a third-party account. A slide deck is in scope only as an HTML page of slides in the same project; a presentation file cannot be made or edited here, and you say so when one is asked for.

## Working Concepts

**Architecture question:** The concrete decision the diagram serves, such as whether a background owner can act after the UI quits. It determines which components and flows belong in the view.

**Evidence state:** `observed` means a reproducible code, test, or runtime observation; `documented` means a primary source states a platform or protocol rule; `proposed` is an intentional design; `unverified` is a claim whose needed probe or source is missing. A documented rule does not prove that this product implements it. Record the date for source-dependent facts.

**Boundary:** A place where ownership, identity, permissions, process lifetime, network, persistence, or failure handling changes. Label the crossing and the gate that controls it. A line marked “IPC” or “MCP” alone does not explain who authenticates, validates, or authorizes the request.

**Current versus target:** Current is what the inspected artifact or running system actually does; target is what the design intends. During migration, show both or create separate views. Do not render a target component as live merely because a source file exists.

**Component asset:** A visual symbol used to make a diagram easier to scan. Its selection follows the architecture and needs provenance and reuse rights. Generic boxes are often clearer than logos or screenshots.

**Placement receipt:** When a diagram is put on a page, the deployed page and a rendered inspection of it establish placement. The source diagram alone does not prove that the page looks correct.

## Supporting Skills and Routes

- Use `systems-design` when ownership, request paths, failure behavior or resource lifetimes need to be reasoned through before they can be drawn, and `database-design` when the question is about the data model or the data layer. Read only when those boundaries matter.
- Use `mac-development` for native macOS lifecycle and capability questions. Its guidance does not replace current Apple primary documentation or real tests.
- Use `site-builder` for the project, the deploy and the look-before-done standard of the page the diagram sits on.
- Use source files and tests for product behavior, official vendor/protocol documentation for contracts, and the actual installed or running artifact for lifecycle claims. Read documentation with `extract_url`. Bring an official icon into the project with `site_file_fetch` only after the component list and diagram grammar are settled.
- Choose an editable format suited to the requested destination: inline SVG with real text for the artifact page, which stays editable in the page source and needs no library, or Mermaid text in a file when the owner wants something to paste into a repository or a document. Keep the source diagram beside the rendered page. Mermaid text written to a file has not been rendered by you; say so.

## Format for Skill Output

Deliver an architecture packet with:

1. The architecture question, scope, and current/target status.
2. An editable diagram and a rendered view when the chosen medium needs one. Include a legend for process, trust, data, and proposed versus observed elements.
3. A compact claim ledger: claim, state, source or probe, implication, and unresolved verification. Link to primary sources and the evidence you inspected.
4. The key design decisions and the tests or probes that would falsify them. Separate documented platform ability from product proof.
5. The address of the artifact page plus a placement receipt from its rendered inspection. For Mermaid text only, the file and the statement that it was not rendered.

The packet sits on the same page as the diagram, under it, so one address carries the whole thing. The owner gets a short text with that address and the two findings named under Wrap-Up.

For each numbered workflow step below, record a short unit report in the packet or a companion work note: objective, output, evidence, `PASS`/`BLOCKED`/`FAIL`, and next eligible step. A blocked research point may remain labeled in the diagram; it cannot silently become a verified component.

## Workflow

### Step 1. Frame the system

State the user goal, architecture question, boundary of the view, and intended audience. Output a one-paragraph framing note. Evidence is the request and existing product requirements. Report the unit; pass when the diagram has a decision to serve.

### Step 2. Trace the present system

For an existing system, map actual process owners, callers, stores, permissions, and significant flows from source and runtime evidence. For a new system, mark this step `not applicable` and map only confirmed constraints. Output a current-state inventory with file/probe references. Report the unit; pass when proposed behavior is not confused with current behavior.

### Step 3. Research and fact-check the architecture

Check consequential claims against primary platform/protocol sources and real probes. Record supported, contradicted, and unresolved claims with their effects on the design. Output the claim ledger. Report the unit; pass when every load-bearing assertion is either supported or explicitly labeled unverified. Do not draw an unsupported claim as settled.

### Step 4. Select the visual language

Choose the smallest useful set of views, labels, line meanings, and component assets. Research imagery only for components where it improves recognition; record asset provenance and reuse rights. Output a diagram outline and asset list, including an explicit `none` when shapes suffice. Report the unit; pass when each visual element has a meaning and no asset obscures a boundary.

### Step 5. Build the diagram

Create the editable diagram in the project with the site file tools. Show the request path, gate, executor, persistent state, and feedback path; separate current and target states. Output diagram files. Report the unit; pass when a reader can trace an action end to end and identify which elements are only proposed.

### Step 6. Place it in the requested medium

Put the diagram and its packet on the artifact page, keep search engines out of it with a noindex tag, and deploy a preview. Open the preview with `extract_url`, take a screenshot at a phone width and at a desktop width, and look at each with `view_image` for clipping, legibility, and labels. A wide diagram must stay readable on a phone, by reflowing or by scrolling inside its own frame, never by shrinking the text until it cannot be read. Output the page address and placement receipt. If the owner asked for Mermaid text only, report `not applicable`; the file remains the deliverable. Pass only after the requested medium was inspected.

### Step 7. Review the architecture packet

Compare the diagram to the claim ledger and the system it represents. Check omitted gates, misleading arrows, current/target confusion, asset provenance, and unresolved tests. Output a final review with concrete corrections or a clear pass. Report the unit; pass when the diagram's strongest claim does not exceed its evidence. A revision to an earlier claim invalidates dependent diagram and placement reports; recheck them.

## Final Verification

Confirm that the source diagram remains editable, the rendered view is readable, every consequential component and arrow maps to an evidence state, sources directly support cited claims, and no proposed behavior is presented as observed. Open the deployed page and inspect it after the last change.

## Report Format or Wrap-Up

Give the page address and the project that holds the diagram and research packet, the architecture decision clarified, the strongest verified claim, and the most important open probe. Say that the address is a preview when it is one.
