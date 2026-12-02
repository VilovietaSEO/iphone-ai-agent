# Metrics, comparisons, and chart selection

Read when defining a metric, showing a change badge, choosing visuals, or checking existing reports. Use the same definitions in the viewer, editor preview, and any scoped export.

## Resolve the window and comparison

- Name the reporting time zone and controlling timestamp. Define whether rolling ranges include today, whether elapsed partial periods can be compared, and how calendar presets, custom ranges, and prior-year dates resolve. Display inclusive dates and keep queries consistent with the corresponding half-open window in the reporting time zone. Compare like-for-like scope, grain, coverage, and elapsed duration where the baseline policy requires it. Make an unequal-period comparison apparent when intentionally allowed.
- Make date and comparison a single effective report context. Resolve a new preset once per selection, then apply it across widgets. For async loads, couple displayed results to the context they came from. A late old response must never overwrite a newer selection. If retained results remain visible while loading, label their old range clearly.
- Report relative changes as percentages, including when the metric itself is a rate. For a positive comparable baseline, calculate (current − baseline) / baseline × 100%. A rate going from 4% to 5% is up 25%. Show the current and baseline rates in the widget detail for exact context.
- Specify policy for zero, missing, or negative baselines. Zero to a positive value can display the absolute change or a scoped “New” state when justified. Use “No comparison” when coverage or denominator is missing. For signed metrics use an absolute change or an explicit approved relative method that preserves meaning across zero. A verified zero-to-zero count may be shown as unchanged with no relative percent.
- Encode numerical movement and business meaning separately. Cost per acquisition falling from $50 to $40 is down 20% and may be favorable. Error rate rising from 2% to 3% is up 50% and typically unfavorable. Use arrows plus text or a sign, with accessible labels such as “Down 20% versus previous period, favorable.” If desirability depends on a target band or context, use the agreed target rule or neutral styling.
- Reconcile numerator and denominator over the same scope. Aggregate rates from the underlying counts or approved weights. Snapshots, distinct users, percentiles, and deduplicated entities may require separate measures at the displayed grain. Define the header value as a period aggregate, latest observation, or selected value and label it when ambiguous.

## Choose by question and shape

Use the [dashboard visual library](visual-library.md) for working examples and forms beyond this quick reference.

| Reader question | Use when supported | Reject when misleading |
| --- | --- | --- |
| What is the current result? | KPI, with a small sparkline only when trend context helps | A gauge for a metric with no meaningful bounds or target |
| How did it change over time? | Line for ordered observations, columns for discrete time buckets, optional area for meaningful magnitude from zero | Lines across unordered categories or through missing intervals, smooth interpolation that invents extrema |
| Which categories are largest? | Sorted horizontal bars for readable labels, dot plot when a meaningful nonzero position is central, exact table for ties and details | Donuts for closely ranked categories, truncated length axes |
| What makes up the whole? | Donut for a few mutually exclusive, nonnegative shares with a known denominator. Stacked bars for a small set of components across comparable groups or time buckets | Overlapping groups, signed values, unrelated rates, category truncation that silently drops the remaining share |
| Where did users drop out? | Ordered stage bars, step table or funnel for the same cohort and compatible progression. Give counts and the denominator for step or total rates | Independent event totals pictured as people advancing through a funnel |
| How are values distributed or related? | Histogram with explicit bins, box plot with readable definitions, or scatterplot for paired observations | Averages that hide spread, trend lines that imply causality |
| Where did it happen or how did it flow? | Map when geography matters, heatmap for a meaningful two-dimensional grid, Sankey for measured transitions | Maps for basic rank, heatmaps of redundant totals, flows inferred from unrelated counts |
| What are the exact values or records? | Sortable table, a compact ranked list, or drilldown with units and scope | A chart alone when exact values, links, or multiple columns are needed |

Use stable legend keys and colors across views for the same series. Use a distinguishable line pattern or label for comparison. Start length-encoded bars at zero. If a tighter line axis better exposes variation, make the scale obvious and keep it honest. Cap categories according to legibility and data semantics. Group into “Other” only when the underlying totals remain valid and the bucket can be explained. Provide a keyboard-accessible exact-value view and summarize the useful pattern. Preserve visible gaps and distinguish genuine zero from missing observations.

## Chart library selection

- **Existing web product.** Reuse its maintained components and chart engine when they support the needed forms, input, accessibility, and responsive behavior. For MCP Scraper analytics, reuse the existing ECharts implementation and its chart wrapper.
- **New web reporting surface.** Start with [Apache ECharts](https://echarts.apache.org/en/index.html) for line and area charts, bars, donuts, heatmaps, and Sankey diagrams. Import the chart types, components, and renderer the surface uses. Resize against the chart container, including when a sidebar or editor changes its width. Enable chart descriptions and keep exact data available through accessible HTML.
- **Custom visualization.** Use a focused [D3](https://d3js.org/what-is-d3) module when the task needs specific scales, layouts, geometry, or interactions that the existing engine cannot express cleanly. Own and verify the resulting labels, responsive behavior, keyboard and touch interaction, and exact-value access.
- **Report UI.** Build KPI values, comparison badges, text blocks, tables, and controls with the product’s native components. Use the chart engine for plotted data, including a sparkline when it materially helps.

## Audit marks against the values

- Match plotted lengths, angles, points, and labels to the data. In a stage view, check at least one early and one late stage against the labeled denominator. In a composition view, check that segments reconcile to the displayed whole and that the legend identifies every visible category or explained remainder.
- Use common axis ranges for side-by-side magnitude comparisons. When independent scales are necessary to show change within each series, label each scale and state the intended comparison. For an overlaid previous period, label both series, align the buckets according to the chosen policy, and show the actual dates in exact-value detail.
- Treat a sparkline as compact temporal context for the KPI. Keep its range and metric consistent with the report or label the difference. Keep important gaps visible and offer precise values in the related detail view where needed.
- Distinguish a chart's headline aggregate from its individual plotted values. If a report repeats a KPI, trend, and composition of the same metric, state what distinct task each serves and check that any expected totals and periods agree.

## Worked example

A conversion manager wants to decide whether to inspect checkout. Lead with conversion rate and completed orders. Plot conversion rate over time with an annotation for the checkout change. Use a funnel only if the same session cohort is measured sequentially. Otherwise show independently labeled stage totals in a table. Show top landing pages as a sortable table with sessions, conversions, conversion rate and eligible change, so a high rate on low traffic is interpretable. Tie the narrative to its covered period and distinguish the documented release from any inference about causation.
