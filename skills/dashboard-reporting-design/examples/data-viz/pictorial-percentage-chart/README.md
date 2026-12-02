# Pictorial Percentage Chart

- **Function:** Part to Whole / Comparison
- **Reader's question:** Out of 100, how many are in the highlighted group?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/pictorial-fraction-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- One percentage about people (or another countable thing) that should feel like a count: "23 of every 100".
- A single figure that deserves more weight than a sentence but has no comparison.

## Pick something else when

- Comparing several percentages: use bars.
- A share that is not about countable units (percent of revenue, percent change).
- A simple fraction like 3 in 5: use the Pictorial Fraction Chart.

## The data it takes

```js
const DATA = {
    value: 23,
    total: 100,
    perRow: 10,
    lines: ['of every 100 quotes', 'became jobs'],
    highlight: 'Became a job',
    rest: 'Did not',
  };
```

- `value`: How many of the icons are highlighted.
- `total`: How many icons there are, normally 100.
- `perRow`: Icons per row, normally 10.
- `lines`: Two short lines of text beside the big number.
- `highlight / rest`: Names for the two groups, used in the tooltip and table.

The example's title is "Fewer than one in four quotes turns into a job" and its subtitle is "Each figure is one of every 100 people who asked an electrician for a quote in 2025". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Round the percentage to a whole number of icons and make sure the title says the same thing.
2. Highlighted icons fill from the top-left in reading order so the count is easy to verify.

## Play jazz

- Choosing the icon: pick the thing being counted, drawn as simply as a road sign. People for customers, beds for capacity, calendar squares for days, houses for homes. If no plain icon fits, use the Waffle Chart, whose squares make no claim about what a unit looks like.
- Drawing the icon: write one function `(x, y, s, fill)` that returns two to four basic shapes inside a box `s` wide and `1.25 * s` tall. `K.person` is the model: a circle for the head and one path for the shoulders. Avoid detail that disappears at 20px.
- For a rate of 1 in 20 or 1 in 50, change `total` and `perRow` so one icon is highlighted in a small grid.
- Group the highlighted icons together. Scattering them looks random and is harder to count.

## Watch for

- The Data Viz Project page with this name shows one shape filled to a level. This template follows the skill’s definition: repeated icons with a highlighted subset.
- Never scale one icon larger to show a bigger number; count is the encoding.
- Icons of people should stay neutral: no gendered or stereotyped shapes unless the data is about that.
