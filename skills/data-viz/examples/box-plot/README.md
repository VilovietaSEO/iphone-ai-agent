# Box Plot

- **Function:** Comparison / Distribution
- **Reader's question:** Which groups have higher typical values, wider spreads, or unusual observations?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/box-plot/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Comparing how spread out values are across a few groups, not only their averages.
- An audience comfortable with medians and percentiles, or a subtitle with room to explain them.

## Pick something else when

- A general consumer audience with no room for explanation: show the median as a Dot Chart or bars.
- Fewer than about twenty observations per group: plot the points themselves.
- Only an average is available.

## The data it takes

```js
const DATA = {
    unit: 'days',
    groups: [
      { label: 'Bathroom refit', low: 3, q1: 5, median: 7, q3: 9, high: 14, outliers: [21] },
      { label: 'Kitchen refit', low: 8, q1: 15, median: 21, q3: 28, high: 42, outliers: [56] },
      { label: 'Loft conversion', low: 12, q1: 26, median: 35, q3: 45, high: 62, outliers: [88, 95] },
      { label: 'Extension', low: 20, q1: 48, median: 70, q3: 86, high: 112, outliers: [] },
    ],
  };
```

- `unit`: The unit in the tooltip.
- `groups`: `{ label, low, q1, median, q3, high, outliers }`. `low` and `high` are the whisker ends; `outliers` is a list of individual values beyond them.

The example's title is "Extensions take the longest and vary the most" and its subtitle is "Length of job in days. Boxes span the middle half of jobs; whiskers span the 5th to 95th percentile; dots are longer individual jobs.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Decide the whisker rule (5th to 95th percentile, or 1.5 times the box height) and compute `low` and `high` to match.
2. Write that rule in the subtitle. The template’s subtitle is a model sentence.
3. The median is printed beside each box.

## Play jazz

- Turn it sideways for long group names by swapping the x and y roles.
- Add the group size under each label (n = 240) when groups differ a lot in size.
- Overlay the raw points as faint dots when there are few enough to show.
- Sort groups by median so the ranking reads left to right.

## Watch for

- A box plot without a stated whisker rule cannot be read correctly.
- Outliers are real observations. Never drop them to tidy the chart.
- Use one color for all boxes; the groups are already labelled.
