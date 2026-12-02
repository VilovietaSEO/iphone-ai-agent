# Editing, delivery, and review

Read for edit or schedule design, and use the verification section when delivering any report. Match functionality to the authorized scope.

## Choose the editing scope

Select the smallest editing scope that serves the user’s brief. These are four supported starting points. Combine specific permissions when the brief calls for a different mix. For example, allow appearance changes and reordering while the metric set and widget count stay fixed. In an existing product, account for the actual role and supported capabilities. Maintain a distinction between view actions, report configuration, and actions on the source.

| Scope | Controls to expose | State that stays fixed |
| --- | --- | --- |
| **Fixed report** | The report view. Include shared dates, comparison, and widget detail if useful to the reader. | Widget list, order, content, appearance, metric definitions, and sources. The view has no edit action. |
| **Appearance only** | Approved color pickers, subtle grain intensity, font family and size, and semantic heading selection for title or text blocks. Expose only the appearance settings needed by the brief. | Metric selection and definitions, source and query scope, chart types, and widget membership and order. |
| **Layout only** | Reorder existing blocks by drag and drop, with keyboard move controls. Allow removal from the report and a clear way to recover from an accidental removal. | The retained widgets’ appearance, content, chart types, metrics, and sources. The editor has no add picker. |
| **Full builder** | Add, move, remove, resize, and configure supported charts and content blocks. Edit text and titles, choose compatible chart types, and change metric, dimensions, or source bindings where authorized. Expose display settings and annotations as supported. | Source observations and protected metric definitions retain their owners. Changing a binding or removing a widget changes the report configuration only. |

When grain is adjustable, keep the shared light-gray canvas and bound the slider to a subtle range with a clear reset to the standard. Apply the grain once to the canvas. Keep color roles and contrast intact. Pick font choices from supported families, constrain sizing to the layout, and keep heading level independent from visual size so the document outline remains meaningful. Use the same rules in preview and the saved view.

In fixed and restricted reports, omit controls outside the chosen scope. Restrict saved changes at the state boundary as well as in the UI. For example, a layout-only save updates membership and order while retaining metric bindings and presentation for every remaining widget. Keep view filters and detail access independent of edit capabilities.

## View and edit state

Define which state is temporary and which gets saved. A date change while reading affects the active view. The dashboard's saved definition holds its layout, widget configuration, rich text, and any explicitly saved defaults. An edit starts from a specific saved definition. Preview reads the draft, and Cancel returns to the saved view. Keep unsaved changes recoverable on a failed save. If multiple editors can update the same dashboard, define how an older draft behaves when the saved version changes.

When adding metrics is permitted, give the picker source and metric search, human labels, units, and short definitions. Read chart eligibility from known data shape and available dimensions. Explain incompatible choices and preserve the existing widget if an edit cannot be applied. Make the selected widget and insertion position visible. Provide named buttons or actions for reordering and resizing where supported, visible focus, and a predictable focus return.

Renders of rich-text blocks use the product's supported content model and renderer. Preview and saved output should produce the same headings, links, and styling. Keep author-entered commentary distinct from values the report recomputes. If the editor uses sample data, carry the sample label into preview.

## Scheduled delivery

Define the schedule's time zone, cadence, runtime date-window rule, comparison, and authorized audience. When a delivery is rendered, it should carry the resolved period, comparison, relevant scope, and data freshness. Decide whether it uses the current saved definition or a selected version. Changing the date while viewing a dashboard should not change the schedule. Route execution, retries, permissions, and actual delivery proof to Systems Design when these are in scope.

## Editor composition and feedback

Use a report canvas plus a picker or inspector at wide sizes. Keep the selected widget, readable name, and insertion point visible. Keep the title as a separate item in the saved layout and expose its permitted settings in the inspector. Open widget editing from widget detail when permitted. At compact widths a labeled sheet or separate editor step can preserve canvas space and return to the same widget on close. Explain the current editor mode, preview period, and save status. Group local undo and redo if supported. Keep primary preview and save actions reachable during long configuration tasks. Group text tools by purpose and keep the toolbar from covering the active line or clipping beyond the usable viewport. Preview the artifact independently of the editor chrome.

Use a slim category rail only when the editor has multiple types of content to add. Keep content categories such as metrics, text, images, and embeds separate from the selected widget's settings. Give a selected content block a focused inspector. For example, a text block's Display tab can expose heading style, alignment, text color, and background. Keep the report-level filter and viewing controls outside the edit panel.

## Adding, selecting, and removing in the canvas

The three additional screenshots illustrate separate stages of the editing journey.

- **Browse a category.** The first shows a category rail opening a Content Blocks picker. Separate metrics and sources from content blocks such as title, free text, manual stat, and table of contents. A manual stat has an author-entered value and should be identifiable as such. Offer media, tasks, or embeds when the brief needs and supports them. Give each available item a short, distinct name.
- **Place an item.** The second shows a selected metric from the picker being dragged over a highlighted region of the canvas. Show where the item will land before the user drops it. Provide an Add action with a position choice or a predictable insertion point for keyboard and touch users. After insertion, select the new widget, keep its location visible, and return focus predictably. If source data is unavailable, identify the affected widget or block the invalid addition.
- **Change a selected widget.** The third shows an inspector with General, Data, Display, and Annotations. Use only sections with relevant controls. General covers permitted titles and help text. Data shows bindings and allowed changes. Display handles approved styles and compatible chart choices. Annotations holds supported callouts. Keep the report-level date rule in the toolbar. Put remove on the selected widget or its inspector. In a layout-only editor, offer remove and reorder directly, with no settings inspector unless the brief permits it.

Mark the selected widget separately from hover and keyboard focus. Preserve the draft when dragging is cancelled or saving fails. When moving or removing, show the new order immediately and support Undo or Cancel as appropriate. After removal, select a nearby widget or return focus to the canvas. For these editor actions, remove means taking a widget out of the report. Provider data and reusable metric definitions remain intact.

## Verify at the delivery level

Check the shared light-gray canvas and subtle grain in the viewer, editor, and preview at actual size. Inspect white card and plot interiors. Confirm primary actions and default trend lines are blue, comparison lines are lighter and dashed, and Phosphor icons have their intended blue or status tint. Verify logos render and icon-only controls have names.

- Design or audit. Walk through one realistic scenario with representative values. Check hierarchy, period context, chart choices, state transitions, and compact order. For a visual deliverable, show a realistic populated composition at the intended sizes. Record the evidence and unresolved assumptions.
- Implemented view. Open the actual reader route at narrow phone, intermediate, and wide desktop widths. Check logo legibility, long titles, and badge clearance. Operate widget details and linked breakdown rows. Read the highest-priority result without hovering. Select Last 30 Days and a different range, then change or disable comparison. Confirm the toolbar summary, chart data, badges, table and any authorized export agree. Try a fast range switch, an incomplete series, and a zero or missing baseline. Check the layout with long labels and realistic value lengths.
- Editing scope. For a fixed report, check the reader view and confirm editing actions are absent. For appearance only, apply a permitted style, preview it, save and reload, and compare metric bindings and values. For layout only, reorder and remove a widget, check the keyboard equivalent, and confirm retained widget content and bindings. For a full builder, add a compatible metric and content block, try an incompatible visualization, edit the permitted fields, and verify preview, save and reload. Exercise cancel, undo, or recovery where supported. If a schedule is in scope, check that its changes leave the current reader selection intact.
- Evidence. Capture screenshots of populated view, open filter, and editor as applicable. Record the action, expected result, observed result, test context, and data state. A screenshot proves composition. An operated flow proves behavior in its environment. Live data and scheduled delivery require their own readback.

## Applying reference examples

Use [Compose and critique a dashboard](visual-composition.md) for visual review. The [eight screenshot analyses](screenshot-analysis.md) document the supplied patterns, their limitations, and checks derived from them.
