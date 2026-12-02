# Population Pyramid

- **Function:** Comparison / Distribution
- **Reader's question:** How do the two groups differ across age bands?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/population-pyramid-2/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Two groups compared across the same ordered bands, classically men and women by age.
- The story is the overall shape and where the two sides differ.

## Pick something else when

- More than two groups: use the Grouped Bar Chart.
- Bands with no order.
- A single group: use a bar chart.

## The data it takes

```js
const DATA = {
    measure: 'Share of customers',
    bands: ['65+', '55–64', '45–54', '35–44', '25–34', '18–24'],
    left: ['Renters', [2, 5, 9, 14, 19, 9]],
    right: ['Owners', [2, 4, 7, 10, 13, 6]],
  };
```

- `measure`: What bar length counts.
- `bands`: Band labels listed top to bottom (oldest first for age).
- `left / right`: `[group label, [value per band]]` for each side.

The example's title is "Renters aged 25 to 34 are the largest single group of customers" and its subtitle is "Share of a removals firm's customers by age and housing, 2025". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Both sides share one scale. Never scale them separately.
2. Decide whether values are shares of everyone (both sides add to 100) or shares within each group (each side adds to 100), and say which in the subtitle.
3. Values print with `%`.

## Play jazz

- Any two-sided comparison over ordered bands works: this year and five years ago, two locations, two services by length of job.
- For counts instead of shares, drop the `%` and let the labels be numbers.
- Overlay a thin outline of a comparison population (the state, the country) to show how the group differs from the norm.

## Watch for

- Keep the bands the same width in meaning (ten-year bands throughout), or flag the odd one (65+).
- The two colors identify the groups; the headers above each side carry the names too, so color is never the only cue.
