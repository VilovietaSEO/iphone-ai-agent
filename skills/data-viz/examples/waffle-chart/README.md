# Waffle Chart

- **Function:** Part to Whole / Comparison
- **Reader's question:** How much of the grid does each category occupy, and how do those shares compare?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/percentage-grid/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Shares of a whole where "N out of 100" should be countable.
- Two to four categories, including small ones a pie would lose.

## Pick something else when

- Shares that need decimals.
- More than four categories.
- Comparing several wholes: use the Stacked Bar Chart.

## The data it takes

```js
const DATA = { cols: 10, parts: [['Fixed on the first visit', 62], ['Needed a part', 19], ['Needed a second trade', 14], ['Other', 5]] };
```

- `cols`: Squares per row, normally 10.
- `parts`: `[label, whole-number share]` pairs that add up to the number of squares (normally 100).

The example's title is "Six in ten appliance repairs are fixed on the first visit" and its subtitle is "Repair call-outs, 2025. Each square is 1% of call-outs.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Round shares so they total exactly 100; adjust the largest category for any rounding leftover.
2. Squares fill left to right, top to bottom, one category after another. A category named `Other` is gray.
3. Say "Each square is 1%" in the subtitle.

## Play jazz

- A 5 by 4 or 10 by 5 grid works when the natural total is 20 or 50 (each square is then 5% or 2%).
- Use squares for real units: 30 squares for the days of a stay, 52 for weeks of the year.
- Fill from the bottom up for a "filling up" feel when the message is progress.
- For people or objects, the Pictorial Percentage Chart does the same job with icons.

## Watch for

- Keep each category in one continuous block. Scattered squares cannot be counted.
- Gaps between squares are part of the design; do not merge them into bars.
- The Data Viz Project page for this type lives at the `percentage-grid` address.
