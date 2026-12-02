# Grouped Bar Chart

- **Function:** Comparison
- **Reader's question:** How do the same series compare across categories?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/grouped-bar-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Two (at most three) series compared within each of a few categories: before and after, this year and last, two groups.
- The reader should compare the pair inside each category first, then across categories.

## Pick something else when

- More than three series or more than six categories: use small multiples or a Dot Chart.
- Parts of a whole: use the Stacked Bar Chart.

## The data it takes

```js
const DATA = {
    measure: 'On time',
    max: 100,
    categories: ['Emergency repairs', 'Installations', 'Annual checks', 'Inspections'],
    series: [['2023', [72, 64, 58, 47]], ['2025', [78, 71, 64, 52]]],
  };
```

- `measure`: What the bar height counts.
- `max`: The top of the axis, for example 100 for percentages.
- `categories`: Group labels along the baseline.
- `series`: `[label, [value per category]]`, one entry per bar within each group.

The example's title is "On-time arrivals improved for every kind of visit between 2023 and 2025" and its subtitle is "Share of an electrician's visits that started on time". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. With two periods, the earlier one takes the lighter tint (`--viz-seq-2`) and the later one `--viz-1`, so time reads light to dark.
2. For two unrelated groups (not time), change the `fills` array to `[K.c(1), K.c(2)]`.
3. Axis ticks and tooltips print `%`. Change those two spots for other units.

## Play jazz

- If the story is the change itself, consider plotting the difference as a single bar per category instead.
- A third series needs a third entry in `fills`; keep the bars at least 14px wide or drop the cap labels.
- Long category names wrap onto two lines automatically.

## Watch for

- Keep series order identical in every group.
- Bars in a group touch with a 2px gap; groups are separated by air. Do not add outlines.
