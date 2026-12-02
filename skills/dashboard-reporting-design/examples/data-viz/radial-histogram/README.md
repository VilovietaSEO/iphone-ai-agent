# Radial Histogram

- **Function:** Comparison / Distribution
- **Reader's question:** Which directions or periods occur most and least often?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/radical-histogram/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Counts across a cycle with many bins: 24 hours, 16 compass directions, 52 weeks.
- The story is when in the cycle something peaks or goes quiet.

## Pick something else when

- Data with no wrap-around (a normal histogram is clearer).
- Fewer than about eight bins: use the Polar Area Chart or bars.

## The data it takes

```js
const DATA = {
    measure: 'Orders per week',
    bins: [14, 9, 6, 4, 3, 4, 7, 12, 18, 22, 24, 26, 28, 27, 25, 26, 29, 34, 41, 52, 58, 55, 43, 27],
  };
```

- `measure`: What the bar length counts.
- `bins`: One count per bin, in order, starting at the top and running clockwise. The template expects 24 hourly bins starting at midnight.

The example's title is "Takeaway orders peak between 7 and 10 p.m." and its subtitle is "Average orders per week by hour of the day, 2025. The tallest bar is the busiest hour.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Each bin has a pale full-length track, and the colored bar fills it in proportion to the count. The largest bin fills its track completely, so there is no numeric scale to read; exact values are in the tooltip and the data table.
2. The cycle labels sit inside the ring like a clock face (12a, 3a, 6a and so on). They come from the `short` helper and the tooltip text from the `hour` helper. For other cycles, replace both helpers and the label spacing (`every`).
3. Say in the subtitle that the tallest bar is the busiest bin, since nothing else states the scale.

## Play jazz

- Compass data: 16 bins, with N, E, S, W printed inside at positions 0, 4, 8, 12.
- The empty center can hold one short fact, such as the peak hour or the daily total. Keep it to a number and two or three words.
- If readers need to compare against a fixed capacity instead of the busiest bin, scale the tracks to that capacity and say what a full track means.
- Shade a meaningful span (business hours, night shift) with a faint wedge behind the bars and name it in the subtitle.
- Color the peak bins `--viz-1` and the rest gray when the title names a time window.

## Watch for

- Put the start of the cycle at 12 o’clock and run clockwise, like a clock face.
- The inner ring is the zero line and holds the labels. Do not shrink it or the labels collide and short bars vanish.
- Do not add outside labels or ring values back; the inside labels and the tracks already do both jobs.
