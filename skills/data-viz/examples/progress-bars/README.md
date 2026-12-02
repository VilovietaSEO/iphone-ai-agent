# Progress Bars

- **Function:** Progress / Comparison
- **Reader's question:** How much of the target has been reached, and how much remains?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/progress-bar/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- One or more measures tracked against a target: goals, capacity, fundraising, completion.
- The reader wants both how far along and how much is left.

## Pick something else when

- Values with no target or maximum: use the Horizontal Bar Chart.
- Change over time toward a target: use a Line Chart with a target line.

## The data it takes

```js
const DATA = {
    items: [
      ['Enterprise customers signed', 18, 24],
      ['Support staff certified', 46, 50],
      ['Customer interviews held', 310, 400],
      ['Help articles updated', 620, 1200],
    ],
  };
```

- `items`: `[label, current value, target]` per row.

The example's title is "Three of four annual goals are at least three-quarters complete" and its subtitle is "Progress toward 2025 targets as of September 30". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Each row prints the percentage in bold and "current of target" beside it; the bar fills to the same share.
2. State the as-of date in the subtitle. Progress without a date is meaningless.

## Play jazz

- Sort by percent complete when the rows are comparable goals; keep a fixed order when they are steps in a plan.
- Mark where the bar should be by now (for example 75% through the year) with a thin tick across every track.
- A single wide bar with the big percentage above it works as a hero figure.
- For a value past its target, let the label show the real figure (112%) while the bar stays full.

## Watch for

- The fill never exceeds the track. The label carries any overshoot.
- Avoid red, amber and green fills unless the page also explains the thresholds; a status color is a claim.
- Rows with very different targets are still comparable here because each bar is a share of its own target. Say that if it could confuse.
