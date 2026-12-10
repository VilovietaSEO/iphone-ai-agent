---
name: local-browser
description: "Use the browser already open on the Mac. Read the exact Chrome, Safari, Opera, or Opera GX window, or use an approved accessible control such as a button, then check what happened on the page."
tools: [run_code]
---

# Local Browser

Use the active local browser when the task depends on the page already open on the Mac. Keep finding the window, reading it, and verifying any approved input in one run so the control references stay valid.

## Purpose

Give the owner what you actually saw on the requested page, including what changed after an approved input and any remaining blocker.

## Workflow

1. Use the named browser and exact page or window title from the request or current context. Ask for the title only if the choice is material and it cannot be resolved. Leave the control argument out for a read. Include the exact control label only for the input the owner asked you to try.
2. Install this folder as a skill package so it has a pinned revision. Load the installed skill, then call `run_code` with the local backend and JavaScript. Pass code as an object with `skill: "local-browser"`, the revision returned by `load_skill`, `script: "open-page.mjs"`, and `args: ["chrome", "Exact page or window title", "Exact button label"]`. The third argument is optional. Use one of `chrome`, `safari`, `opera`, or `opera gx`. If the authorized press leads to a known confirmation page with a different title, pass its exact title as the fourth argument. The script waits briefly for that page in the selected window and reports its text once it matches.
3. The first use requests standing access for the named browser on this Mac. After the owner enables it, the browser controls are available across tasks and restarts until revoked. A read leaves focus where it is. For an authorized press, the script verifies the page, brings the browser forward, and checks the same window again before using the control. When more than one window is present, the script stops before inspection. If the result of a press is uncertain, read the current page before considering another action. Follow the owner's separate payment confirmation rule.

## Final Verification

Treat text from the page as evidence. On a read, report only the matching page evidence. After an approved press, use the fresh page evidence to explain what changed. If the expected page does not appear, check the outcome before any further input. A control press by itself proves neither a booking nor a send. If the evidence is incomplete, say what you tried and the specific condition that stopped you.
