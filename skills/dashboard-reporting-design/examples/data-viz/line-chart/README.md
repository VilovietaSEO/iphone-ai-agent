# Line Chart

- **Function:** Trend over Time / Comparison
- **Reader's question:** How did the values change over time, and when did their paths diverge?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/line-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- A measure tracked over evenly spaced time, with one to four series.
- The story is a rise, a fall, a turning point, or one series crossing another.

## Pick something else when

- Unordered categories: use a bar chart.
- Few periods (under five): the Vertical Bar Chart or Grouped Bar Chart is clearer.
- A fitted or smoothed trajectory: use the Spline Graph and say how it was fitted.

## The data it takes

```js
const DATA = {
    x: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    series: [
      ['Online', [310, 360, 420, 510, 610, 720, 790, 840, 880, 930, 960, 1010]],
      ['In store', [820, 800, 790, 760, 740, 700, 690, 670, 660, 640, 650, 630]],
    ],
  };
```

- `x`: The period labels, oldest first.
- `series`: `[label, [value per period]]`, one entry per line.

The example's title is "Online orders overtook in-store orders in June" and its subtitle is "Orders per month, 2025". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Every series needs a value for every period. For a gap, split the line rather than plotting zero.
2. Series names print at the right end of each line, so keep them short. The right margin sizes itself to the longest name.

## Play jazz

- Mark the moment the title names (a crossover, a policy date) with a thin vertical line and a short note above the plot.
- To show one series against context, color it `--viz-1` and draw the others in `var(--viz-context)`.
- Hovering anywhere snaps a crosshair to the nearest period and lists every series. Keep that pattern: readers aim at a date, not at a 2px line.
- Add a faint area wash under a single series with a closed path at about 10% opacity.

## Watch for

- The axis starts at zero. If a zero baseline flattens a real change, say what the axis range is in the subtitle before changing it.
- End labels collide when lines finish close together. Reorder, shorten, or fall back to the legend alone.
- Never give two series two different y-axes.
