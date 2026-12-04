# Page preview

How the assistant looks at a page it built before it calls the page done.

## What it does

`page_preview_check` opens a public https address in a real browser on the Mac and looks at it four ways: phone width (390 px) and desktop width (1440 px), each in light and in dark. It reads the page and changes nothing. For each view it:

- measures what a script can know: the HTTP status, side scrolling, wide elements, pictures that did not load, links and controls under 24 px on the phone, whether the dark view applied, failed requests and errors logged by the page;
- takes a full-page screenshot, up to 4,000 px tall on the phone and 3,000 px on desktop;
- shows all of the screenshots to the model once, with the design the owner asked for, and asks whether anything is cut off, overlapping, unreadable, broken or missing, and whether the page is the design that was asked for.

A run comes back clean only when nothing was measured, nothing was seen, the screenshots were actually looked at, and the page matches the request (or none was given).

## The rule is part of the standing text

The assistant's own text says a page is not done until it has been looked at, and that this holds whatever the request says, including a request to skip it. The same words are used in the system text (`packets/system-text.mjs`) and in the plain prompt (`packets/plain-prompt.mjs`), from one file. The tool is offered from the first round of every conversation, with no skill, so the rule can always be followed. The site-builder, html, nextjs and vanilla-page-design skills tell it how to use the result.

## What it does not check

It does not press keys, tap or sign in, so keyboard order, focus, the theme toggle's behavior and anything behind a sign-in are reported as not checked. It reads only addresses that are public https: not `http`, an address with a name and password, `localhost`, a name ending in `.local`, a name with no dot, or an IP address. The browser also blocks private network addresses for the page's own requests and redirects.

## Files

| File | Its one job |
| --- | --- |
| [`preview-views.mjs`](preview-views.mjs) | The four views and the shape of what is measured. |
| [`launch-chrome.mjs`](launch-chrome.mjs) | Starts the Mac's Chrome without a window and talks to it. |
| [`measure-page.mjs`](measure-page.mjs) | The script run inside the page, and the plain sentences for what it found. |
| [`capture-view.mjs`](capture-view.mjs) | Opens one view and returns its measurements and screenshot. |
| [`ask-about-views.mjs`](ask-about-views.mjs) | What the model is asked about the screenshots, and reading its answer. |
| [`check-preview.mjs`](check-preview.mjs) | Runs the views, asks, and decides whether the page is clean. |
| [`preview-tool.mjs`](preview-tool.mjs) | The tool the assistant calls. |
| [`page-check-rule.mjs`](page-check-rule.mjs) | The rule, written once. |
| [`preview.test.mjs`](preview.test.mjs) | Tests, including a run in the real browser when Chrome is installed. |

Decision record: [012](../docs/decisions/012-a-page-is-looked-at-before-it-is-done.md).
