# Stacked Bar Chart

- **Function:** Comparison / Part to Whole / Trend over Time
- **Reader's question:** How do the totals and their components differ across groups or periods?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/stacked-bar-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Totals across groups or periods, plus what each total is made of.
- The story is about the total and one component (usually the bottom or the top one).

## Pick something else when

- The reader must compare a middle component across bars: use the Grouped Bar Chart or small line charts.
- More than four components: fold the small ones into "Other".

## The data it takes

```js
const DATA = {
    measure: 'Jobs',
    periods: ['2021', '2022', '2023', '2024', '2025'],
    series: [
      ['Servicing', [310, 325, 330, 340, 345]],
      ['Tyres and brakes', [120, 140, 165, 180, 200]],
      ['Electric vehicles', [180, 230, 290, 360, 420]],
    ],
  };
```

- `measure`: What the bar height counts.
- `periods`: The bar labels, in order.
- `series`: `[label, [value per period]]`. The first series sits on the baseline; later series stack on top.

The example's title is "Electric vehicle work drove most of the growth in jobs" and its subtitle is "Jobs per year at a garage, by type of work". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Put the component the title talks about first (on the baseline) or last (on top). Those are the only two a reader can compare accurately.
2. Each series takes the next color, `--viz-1` upward. Totals print on the caps automatically.

## Play jazz

- For shares instead of counts, divide each value by its period total before pasting and set the axis to 0 to 100. Every bar then has the same height and the chart is about mix.
- To emphasize one component, color it `--viz-1` and give the others two neutral grays.
- Segment values are in the tooltip, not on the bars. Add inside labels only for one series, and only where the segment is tall enough.

## Watch for

- Segments are separated by a 2px gap, not an outline. Keep it that way.
- Legend order follows the stack from bottom to top.
