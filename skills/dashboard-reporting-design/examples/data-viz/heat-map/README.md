# Heat Map

- **Function:** Comparison / Distribution / Trend over Time
- **Reader's question:** Where do high and low values cluster, and how does that pattern change across the grid?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/heat-map/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- One measure across two dimensions, such as day by time block, product by month, or location by quarter.
- The story is where values concentrate, not any single number.

## Pick something else when

- Fewer than about twelve cells: a table or grouped bars is clearer.
- The reader needs exact values from every cell: use a table.

## The data it takes

```js
const DATA = {
    measure: 'Bookings per week',
    cols: ['12 a.m.', '4 a.m.', '8 a.m.', '12 p.m.', '4 p.m.', '8 p.m.'],
    rows: [
      ['Mon', [6, 3, 18, 24, 31, 42]],
      ['Tue', [5, 2, 16, 22, 29, 44]],
      ['Wed', [4, 3, 15, 21, 30, 40]],
      ['Thu', [5, 2, 14, 20, 27, 38]],
      ['Fri', [7, 4, 13, 18, 22, 29]],
      ['Sat', [11, 6, 8, 12, 15, 21]],
      ['Sun', [9, 5, 7, null, 16, 24]],
    ],
  };
```

- `measure`: What a cell counts.
- `cols`: Column labels, left to right.
- `rows`: `[row label, [value per column]]`. Use `null` for a cell with no data.

The example's title is "Class bookings cluster on weekday evenings" and its subtitle is "Average bookings per week at a gym, by day and four-hour block. Column labels show when each block starts.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Order both dimensions meaningfully (time order, or sorted by row total).
2. Cells fall into five equal steps between the smallest and largest value, painted with `--viz-seq-1` to `--viz-seq-5`.
3. Mark missing cells `null`. They draw as a neutral cell that says "no data", never as zero.

## Play jazz

- For a measure with a meaningful midpoint (change versus last year), use a two-color diverging ramp with a neutral gray in the middle instead of the one-hue ramp.
- If a few extreme cells wash out the rest, bin by quantiles instead of equal steps, and print the bin edges in the legend.
- Print the value inside only the highest cell or two to anchor the scale.

## Watch for

- Keep it to one hue running light to dark. A rainbow hides the order.
- Column labels need to be short; six columns on a phone leave about 40px each.
- The legend prints the minimum and maximum. Keep it: without it the colors have no meaning.
