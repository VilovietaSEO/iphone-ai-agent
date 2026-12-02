# Radial Bar Chart

- **Function:** Comparison
- **Reader's question:** Which positions around the circle have the highest and lowest values?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/circular-bar-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Three to six percentages measured against the same maximum, where a compact, eye-catching shape is worth a small loss of precision.
- Completion, capacity, or attainment figures that all top out at 100%.

## Pick something else when

- Precise comparison between close values: bars on a straight baseline (Horizontal Bar Chart) are easier to read.
- Values with no shared maximum.
- More than six rings.

## The data it takes

```js
const DATA = {
    measure: 'Used',
    max: 100,
    bars: [['Dashboard', 91], ['Reports', 78], ['Mobile app', 71], ['Integrations', 64], ['Automations', 52]],
  };
```

- `measure`: What the arc length means. Shown in the tooltip.
- `max`: The value that fills the full three-quarter sweep, usually 100.
- `bars`: `[label, value]` pairs. The first is the outermost ring.

The example's title is "Nine in ten accounts use the dashboard, but only half use automations" and its subtitle is "Share of accounts that used each feature, 2025". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Sort largest first so arcs shorten toward the center.
2. Labels sit in the open top-left quarter next to where each ring starts. Keep names to one or two words.
3. Values print with a `%` suffix; change `v + '%'` for other units.

## Play jazz

- Outer rings are physically longer than inner ones for the same value. That is why every ring is labelled with its number: the label, not the length, carries the exact reading.
- One ring alone is a gauge: a single feature’s adoption rate with the number beside it.
- For hours of the day or months, where position around the circle means something, use the Radial Histogram or Polar Area Chart instead.

## Watch for

- The gray track must stay visible. It is what shows how far each ring is from the maximum.
- Ring thickness shrinks as rings are added. Past six they become too thin to read.
