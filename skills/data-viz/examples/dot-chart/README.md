# Dot Chart

- **Function:** Comparison
- **Reader's question:** Which categories have higher or lower values, and how far apart are they?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/dot-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Comparing many categories on one measure with precision, especially when values are close.
- Rankings where bars would be heavy or the scale need not start at zero.

## Pick something else when

- Parts of a whole.
- Fewer than four categories: a sentence or bars will do.
- Time series.

## The data it takes

```js
const DATA = {
    unit: 'days',
    xLabel: 'Days from first call to start of work',
    dots: [
      ['Boiler repair', 1.5],
      ['Annual service', 2],
      ['Radiator fitting', 3],
      ['Thermostat upgrade', 4.5],
      ['Boiler replacement', 6],
      ['Underfloor heating', 8],
      ['Heat pump install', 9.5],
    ],
  };
```

- `unit`: Unit for the tooltip.
- `xLabel`: Axis title under the scale.
- `dots`: `[label, value]` pairs, already sorted.

The example's title is "Boiler repairs start within two days; the largest installs take more than a week" and its subtitle is "Average days from first call to the start of work, by service, 2025". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Sort by value so the dots form a slope.
2. Each row has a light guide line, a dot, and the value beside it.
3. On phones each label moves above its row, on a plate of the chart's ground so no line runs through it.
4. Write the data table into the markup, inside the closed `details`, one row per dot in the order of `DATA`, so it is in the page's first HTML. The script does not build it.

## Play jazz

- Two dots per row joined by a line (a dumbbell) shows before and after, or two groups. Color the two dots `--viz-1` and `--viz-2` and add a legend.
- Because position, not length, carries the value, the scale may start above zero when all values are far from it. Label the axis clearly if you do.
- Add a vertical reference line for an average or a target. Draw it before the rows, so the label plates sit over it.
- Highlight one row by coloring its dot and graying the others.

## Watch for

- Keep the dot at least 12px wide so it is easy to hover and tap.
- One measure only. Two unrelated measures on one scale mislead.
