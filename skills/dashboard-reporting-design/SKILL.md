---
name: dashboard-reporting-design
description: Design, review, or build data dashboards, fixed reports, and configurable report editors. Use for KPI cards, chart and table selection, shared date and comparison controls, report layout, metric pickers, and editable narrative. Owns the reporting experience and its data requirements alongside Database Design and Systems Design.
tools: [site_project_create, site_project_list, site_file_write, site_file_edit, site_file_read, site_file_list, site_file_delete, site_file_fetch, site_file_copy, site_command, site_permission, site_connect_status, site_program_list, view_image, extract_url, extract_url_status]
---

# Dashboard Reporting Design

## Purpose

Build a report that lets its reader see what changed, investigate what accounts for the change, and decide what to do. Make it easy for authorized editors to improve the report while readers keep a stable view.

## Instruction

Start with the reader's decision and the actual data. Use the product's existing design system and inspect its report routes, metric definitions, UI components, and data contracts where available. Use representative fixtures for new concepts and label them as sample data. Preserve the requested scope in design, review, and build work. A request for a report layout alone calls for the view and its design contract.

### Report view

Read [Compose and critique a dashboard](references/visual-composition.md) for layout or interaction design. Map the visible context from workspace or client to report and source. Group controls by their scope. Use a readable grid shaped by the decision, actual canvas width, and card content. Treat selection, keyboard focus, and hover as separate states.

- Give the dashboard a shared, plainly labeled date dropdown in its header or report toolbar. Show the preset and comparison state in the closed control. Put resolved dates, comparison dates, and freshness inside the control or relevant detail. All applicable widgets inherit the same selection. Handle non-date-aware metrics with a clear label and make separately scoped reports explicit at the toolbar. Keep date and comparison controls out of individual widgets.
- Before styling, find the actual logo in the approved Brand Identity output or on the brand’s official website. Verify the variant on its intended surface and retain its source. If no approved or first-party asset is available, use the brand name as text.
- Treat the report title as its own saved widget. Expose title editing only when the selected editing scope permits it. Keep the overview to the title, filters, primary actions, and the data itself. Open values, provenance, explanations, and permitted editing from the widget area. Use a native keyboard-operable trigger with the widget title as its name. URL rows are hyperlinks to their actual destinations and retain their own click behavior.
- Design mobile and intermediate widths before implementation. Specify grid transitions, card header space, chart labels, filter placement, table projection, and inspector behavior. Inspect the rendered report and editor at narrow, intermediate, and desktop viewport sizes. Check title and badge collision at each layout transition. Use at most four entries in persistent mobile navigation. When more destinations exist, use one entry to open a sidebar or drawer. Default trend lines and primary buttons to blue. Use a lighter dashed blue for the previous period. Keep meaningful categorical colors and status colors distinct. Align the date and primary action controls on the same row with equal heights where they fit.
- Use the same light-gray canvas with subtle monochrome grain in every dashboard, editor, and preview. Use the shared surface and texture described in the [visual composition guide](references/visual-composition.md#dashboard-background-and-icons). Keep cards and plots white.
- Use Phosphor Icons for all interface iconography. Tint neutral widget and control icons blue, and use status colors for status icons. Put a recognizable Phosphor icon at the upper left next to the widget title. When showing a brand or integration logo, use its verified asset. Keep the visible title or accessible label as the identity.
- Put the current total and period-change badge at the upper right of a chart or table header where they summarize that widget. On a KPI tile the main value can stay large in the body, with the delta in the header. If the header wraps at compact widths, keep the badge right-aligned on a second header row so the metric name stays readable. Show percentage changes as relative % with directional arrows. A move from 4% to 5% is up 25%. Green and red describe favorable and unfavorable movement according to the metric definition. Use neutral treatment for ambiguous or unchanged results. Keep a missing baseline distinct from flat performance. Use the [metric rules](references/metrics-and-charts.md).
- Give the main decision priority in the layout. A common sequence is KPI summary, one prominent trend or comparison, then drivers and exact detail. Group related measures under descriptive report or source headings. Use consistent card headers, spacing, aligned values, quiet gridlines, and chart sizes chosen for legibility. Collapse into a deliberate reading order on small screens and preserve decision-critical fields in tables.
- Add narrative where it helps the reader understand an event, interpretation, next action, or limitation. Place a note near the evidence it explains. Use a chart annotation for a dated event. Label manual period-specific commentary so changing the range cannot make an old observation appear current.

### Editing and delivery

Choose the editing scope before designing the UI. Use [Editing options and behavior](references/editor-and-review.md#choose-the-editing-scope) to choose a fixed report, an appearance editor with locked metrics, a layout editor for reordering and removing existing widgets, or a full builder. Honor explicit combinations. Match the controls to the brief and omit editing entirely when the report is fixed. Filtering and opening widget detail are reader actions and can be available independently.

- When editing is in scope, open a dedicated workspace from the report toolbar. For a full builder, give the editor a canvas, a separate add picker, and a focused inspector for the selected widget. Offer compatible chart types and data choices only for widgets and sources the editor can configure.
- Where content editing is allowed, make title, text, and supported content blocks first-class widgets. Use the product’s approved rich-text renderer. For layout changes, use visible drop targets and provide keyboard-operable move and remove actions. Expose preview and persistence behavior appropriate to the selected scope.
- Keep the date and comparison control in the report toolbar. Where scheduled delivery is requested, put timing, time zone, recipients, and delivery date rules in schedule settings. Keep the viewer selection, saved report, and schedule independent unless an explicit action copies a selection.

### Chart and data decisions

Choose a visual by the question, required precision, and data shape. State the choice for each widget, including why any tempting but misleading option was rejected. Start with a KPI for one result, a line for time, a bar for category comparison, and a table for exact values. Add other forms when justified by the [metric and chart reference](references/metrics-and-charts.md). A report can repeat a visual when the question repeats.

Use the [dashboard visual library](references/visual-library.md) to choose and inspect a working visual. It contains 35 copied Data Viz forms, runnable ECharts dashboard patterns, and a pinned set of official ECharts examples. Start from the reader question and [infer eligible visuals from the actual dataset](references/visual-library.md#infer-eligible-visuals-from-a-dataset). Use the catalog to list available visual types on request. Read the chosen example’s guide and retain its selection rationale in the widget matrix.

For web implementations, reuse the product’s maintained chart stack when it meets the report’s needs. Default to Apache ECharts when there is no established stack. Use focused D3 modules for a specific custom visualization requirement. See [chart library selection](references/metrics-and-charts.md#chart-library-selection).

A metric contract defines what the reader is looking at. Capture the source, scope, grain, unit, aggregation, timestamp, filters, denominator where applicable, freshness, and baseline policy. Make the same metric agree across the KPI, chart, table, and any export with the same scope. Loading, empty, true zero, stale, partial, unavailable, and unauthorized results need truthful presentation. Keep the period shown with displayed data consistent during refresh and when widgets fail independently.

### Companion skills

- Read **Database Design** (`database-design`) and its applicable references when the work investigates or changes the data layer, including SQL, fact grain, joins, deduplication, aggregation, query shapes, or stored reporting data. Ask it for a verified dataset or a specific gap using the metric contract and required dimensions. It owns changes in the relational layer.
- Read **Systems Design** (`systems-design`) when the work investigates or designs execution across components, including request ownership, stale responses, freshness, caching, permissions, scheduling, or delivery reliability. Give it the view and edit journeys, state transitions, expected workload, and response/freshness needs. It owns system architecture and runtime policy.
- Read **Site Builder** (`site-builder`) when the dashboard or report has to be built and put online from this assistant. It owns the project folder, the files, the preview and production deploys, and the screenshot review of the live page. Build the dashboard as an artifact project unless the owner wants a public site, copy the chart library and the closest example from this skill's examples folder into it with `site_file_copy`, deploy a preview, and review it at phone and desktop widths before you report an address.
- For a view-only or design-only brief, record unresolved data and execution needs in the design for the appropriate owner.
- Use the product's implementation and browser-review workflows when building. Work through the normal reader and editor entry points. Reuse product tokens, accessible primitives, and the installed chart stack where they support the data contract.

## Format for Skill Output

A design leaves a reviewable dashboard map and widget matrix. Include the reader's role, decision, primary flow, navigation levels, shared controls, section order, card hierarchy, and the treatment at compact widths. For an interaction or visual deliverable, show a populated composition with its key open, selected, and exceptional states. Each matrix row gives the user question, metric contract or source link, chart or table choice, scope, and important exceptional states. State the chosen editing scope and what changes persist. For editable dashboards include the edit-to-save journey. For a review, include observed failures and concrete revisions. For a build, include the changed surface and rendered, operated evidence. Use the existing spec, review, or implementation record.

Record each applicable workflow step with its evidence, output, verdict and next step. Continue once the relevant evidence supports the next decision. Mark gaps where they affect the result and revisit downstream choices when their inputs change.

## Workflow

### Step 1. Define the reader's decision

Identify who reads the report, what they need to decide, what they already know, and what they should be able to find immediately. Inspect the incoming report or representative examples and stay within the requested view, edit, or delivery scope. The output is a decision brief tied to the request and product. Proceed when each requested section has a reason to exist.

### Step 2. Verify reporting inputs

Trace representative metrics to source definitions, existing results, or labeled fixtures. Resolve or call out gaps in scope, period rules and measure semantics. The output is the metric contract and a sample reconciliation. Proceed with verified definitions or explicit assumptions appropriate to the delivery state.

### Step 3. Compose the report

Produce the widget matrix, dashboard hierarchy and shared control behavior. Choose chart forms from the data and inspect the closest eligible example in the visual library. Show which element gets priority, how headers fit realistic content, how the controls and navigation reflow, and how desktop and compact views answer the same question. The output is an annotated layout or updated design with chart rationale and the relevant navigation, control, and card states. Proceed when title, source, period, value and interpretation are clear at the intended sizes.

### Step 4. Select and verify the editing scope

Record the allowed operations and their persistence. For a fixed report, verify the reader journey and omit the editor. For an editable report, walk through entry, one representative permitted change, and preview and save or cancel as supported. The output is the chosen editing scope and a flow grounded in actual capabilities. Proceed when the reader path and any editor path are clear and the restrictions are explicit.

### Step 5. Apply the approved scope

For build work, implement through the existing product entry points with representative data, preserving the agreed metric and scope rules. For design or review, deliver the design or findings artifact. The output is the requested artifact or working surface. Advance when it can be reviewed end to end.

### Step 6. Review the outcome

Use [Editing, delivery, and review](references/editor-and-review.md#verify-at-the-delivery-level) to review the artifact at the level requested. For a design-only artifact, walk through the proposed states using representative values. If the scope includes a visual composition, inspect it at desktop and compact widths. For an implemented view, inspect the rendered states and operate the date selection and any edit flow in the running application. Repair observed issues and repeat affected checks. The output is concrete evidence tied to the completed state.

## Final Verification

Confirm that the report makes the period and baseline obvious, the widget identity readable, and the direction and meaning of comparison clear. Reconcile representative results against source or fixtures. Check that each visual fits the data and answers its question, and that a reader can retrieve exact values where precision matters. Check that the visible controls and saved changes match the chosen editing scope. For an editor design, walk through the supported transitions with representative state. For an implemented editor, operate those transitions and read back the saved definition.

## Report Format or Wrap-Up

Lead with the reader's decision, the delivered surface and what was verified. Include the most significant design choices or review findings, links to the artifact and evidence, and any data or behavior still unverified. Distinguish design review, fixture-backed behavior and live verification.
