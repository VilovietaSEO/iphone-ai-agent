# Spline Graph

- **Function:** Trend over Time / Comparison
- **Reader's question:** What trajectory does the curve suggest, and how does it compare with the other series?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/spline-graph/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- A handful of measurements where the smooth path between them is a reasonable reading: a score over weeks, a dose-response, a seasonal shape.
- The story is the trajectory, not individual points.

## Pick something else when

- Counts where each period is exact and the in-between has no meaning: use the Line Chart.
- Noisy data where a curve would suggest precision that is not there.
- Fewer than five points per series.

## The data it takes

```js
const DATA = {
    max: 10,
    x: ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4', 'Wk 5', 'Wk 6', 'Wk 7', 'Wk 8', 'Wk 9', 'Wk 10', 'Wk 11', 'Wk 12'],
    series: [
      ['One-to-one', [8.2, 7.6, 6.9, 6.1, 5.2, 4.6, 4.1, 3.7, 3.4, 3.2, 3, 2.9]],
      ['Group class', [7.9, 7.7, 7.3, 7, 6.4, 6, 5.3, 4.9, 4.6, 4.2, 4, 3.8]],
    ],
  };
```

- `max`: Top of the y-axis.
- `x`: Labels for the measured points, in order.
- `series`: `[label, [value per point]]`.

The example's title is "Problem barking eases fastest in the first six weeks of one-to-one training" and its subtitle is "Average owner-rated barking score, 0 to 10, by week. Curves are fitted through the weekly averages shown as dots.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Dots mark what was measured; the curve is drawn through them and never overshoots a point.
2. Say in the subtitle that the curve is fitted and what the dots are.
3. Series names print at the right end of each curve.

## Play jazz

- For a fitted trend that does not pass through every point (a regression), compute the fitted values yourself, draw them with `K.line`, and show the raw points as dots only.
- A shaded band between two curves emphasizes the gap between groups.
- Mark a threshold (a pass mark or a legal limit) with a horizontal line and label.

## Watch for

- A smooth curve implies knowledge between measurements. Always keep the dots.
- Do not extend the curve past the last measurement.
- Name the interpolation if a technical reader could ask (monotone cubic here).
