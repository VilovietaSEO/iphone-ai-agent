# Semicircle Donut Chart

- **Function:** Comparison / Part to Whole
- **Reader's question:** Which categories account for more or less of the total?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/semi-circle-donut-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- A part-to-whole split of two to four parts, in a spot where a shorter figure fits better than a full circle.
- One headline share that reads well as a big number in the opening.

## Pick something else when

- More than four parts.
- Close values that need careful comparison: use bars.
- A measure against a target: use Progress Bars.

## The data it takes

```js
const DATA = {
    measure: 'Share of trials',
    slices: [['Paid plan', 54], ['Free plan', 22], ['Cancelled', 16], ['Unknown', 8]],
  };
```

- `measure`: What a segment counts.
- `slices`: `[label, value]` pairs, left to right. The first is the headline shown in the center.

The example's title is "More than half of free trials move to a paid plan" and its subtitle is "What accounts did when a free trial ended, 2025". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Put the headline category first; its share prints large in the middle with its name underneath.
2. A segment named `Unknown` or `Other` is gray.
3. The legend above carries every name and share.

## Play jazz

- Because it looks like a gauge, it suits "how far along" messages. For a true gauge with a target, use one segment plus a gray remainder.
- Order segments from most to least desirable outcome so the arc reads as a spectrum.
- A row of small half-donuts compares the same split across three or four groups.

## Watch for

- A half ring is still 100%. Do not leave the right end unfilled unless the gap is itself a labelled part.
- Arc length along the outer edge is what readers compare; keep the ring reasonably thick.
