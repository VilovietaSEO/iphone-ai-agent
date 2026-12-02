# Vertical Bar Chart

- **Function:** Comparison / Trend over Time
- **Reader's question:** Which categories or periods have higher values, and by how much?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/bar-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Up to about twelve categories or periods with short labels, compared on one measure from a zero baseline.
- Discrete periods (days of the week, quarters, years) where each bar is its own bucket.

## Pick something else when

- Long category names: use the Horizontal Bar Chart.
- A continuous trend with many points: use the Line Chart.
- Two measures per category: use the Grouped Bar Chart.

## The data it takes

```js
const DATA = {
    measure: 'Call-outs',
    highlight: 'Mon',
    bars: [['Mon', 212], ['Tue', 187], ['Wed', 174], ['Thu', 169], ['Fri', 151], ['Sat', 96], ['Sun', 88]],
  };
```

- `measure`: What the bar height counts. Shown in the tooltip and table header.
- `highlight`: The label of the one bar the title is about. It is drawn in `--viz-1` with a bold value; every other bar is gray.
- `bars`: `[label, value]` pairs in display order.

The example's title is "Plumbing call-outs are heaviest on Mondays and drop by more than half at the weekend" and its subtitle is "Average call-outs by day of the week, 2025". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Keep time periods in time order. Sort categories only when they have no natural order.
2. Set `highlight` to the bar named in the title. If no single bar is the story, change the fill line to `K.c(1)` for all bars so the chart is not all gray.

## Play jazz

- Highlight a range instead of one bar by making `highlight` an array and testing `D.highlight.includes(label)`.
- Add a reference line (target, average) with one `P('line', …)` at `y(value)` and a small `T` label at its right end. Say what the line is in the subtitle.
- Values print on every cap because there are few bars. Past about ten bars, drop the cap labels and let the axis carry it.

## Watch for

- The axis always starts at zero. Do not truncate it to exaggerate a difference.
- Labels longer than the bar slot collide on phones. Use short forms (Mon, Q1, 2024).
