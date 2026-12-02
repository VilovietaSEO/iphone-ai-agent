# Pie Chart

- **Function:** Comparison / Part to Whole
- **Reader's question:** Which categories account for the largest and smallest shares of the total?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/pie-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- One whole split into two to five parts, and the story is which part is biggest or smallest.
- The shares are far enough apart that a reader can rank the slices by eye.

## Pick something else when

- More than five slices, or several slices within a few points of each other: use the Horizontal Bar Chart.
- The same breakdown compared across groups or years: use the Stacked Bar Chart.
- Values that are not parts of one whole (averages, rates, overlapping groups).

## The data it takes

```js
const DATA = {
    measure: 'Share of projects',
    slices: [['Kitchens', 46], ['Bathrooms', 24], ['Extensions', 17], ['Lofts', 8], ['Other', 5]],
  };
```

- `measure`: What a slice counts. It labels the tooltip and the data table.
- `slices`: One `[label, value]` pair per slice, drawn clockwise from 12 o’clock in the order listed. Shares are computed from the total, so values can be counts or percentages.

The example's title is "Kitchens are the job in nearly half of projects" and its subtitle is "Share of projects by room, 2025". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. List slices largest first so the biggest starts at 12 o’clock.
2. Fold small leftovers into one slice labelled exactly `Other`. The template paints that label gray so it steps back.
3. Slices take `--viz-1` to `--viz-6` in order. Past five, switch chart type instead of adding colors.

## Play jazz

- To make one slice the story, give it `--viz-1` and set every other fill to `var(--viz-context)`. The pie then reads as "this share against everything else".
- Two slices is a legitimate pie: one share and the rest.
- On a narrow column the outside labels become a legend above the pie. That switch is the `wide` flag in `draw`; move the 440 threshold if labels are long.
- If the total matters as much as the shares, use the Donut Chart, which has a center for it.

## Watch for

- Shares are rounded to whole percents for display. Check the rounded labels still add to 100, or say "rounded" in the source line.
- Long slice names overflow the outside labels. Shorten them to one or two words.
