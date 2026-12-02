# Horizontal Bar Chart

- **Function:** Comparison
- **Reader's question:** Which categories rank highest and lowest, and how far apart are they?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/bar-chart-horizontal/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- A ranking, especially with long category names.
- Survey answers, reasons, barriers: anything a reader scans top to bottom.

## Pick something else when

- Time series: use the Vertical Bar Chart or Line Chart.
- More than about twelve rows: cut to the top items and say so in the subtitle.

## The data it takes

```js
const DATA = {
    measure: 'Share of customers',
    bars: [
      ['Worried about the cost', 41],
      ['Hoped it would fix itself', 33],
      ['Could not take time off work', 27],
      ['Did not trust the quotes', 22],
      ['No one to let the workers in', 14],
      ['Did not know who to call', 11],
    ],
  };
```

- `measure`: What the bar length counts. Shown in the tooltip and table header.
- `bars`: `[label, value]` pairs, already sorted largest first.

The example's title is "Cost is the most common reason people put off a repair" and its subtitle is "Share of new customers who named each reason for waiting". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Sort before pasting. The template draws rows in the order given.
2. Values print with a `%` suffix. For another unit, change the two `v + '%'` expressions in `draw`.

## Play jazz

- To call out one row, fill it with `K.c(1)` and the rest with `var(--viz-context)`, the same pattern the Vertical Bar Chart uses.
- If answers overlap (respondents could pick several), say so in the subtitle so nobody adds the bars to 100.
- Below 480px each label moves above its bar. That keeps long labels readable without shrinking the bars.

## Watch for

- The label column is capped at 200px on wide layouts. Longer labels need shortening or the stacked layout.
- One color only. Different colors per bar would suggest categories that the data does not have.
