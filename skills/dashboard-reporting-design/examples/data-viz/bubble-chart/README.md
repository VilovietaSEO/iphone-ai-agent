# Bubble Chart

- **Function:** Comparison / Distribution / Trend over Time
- **Reader's question:** Where do the largest observations cluster, and how does that pattern change over time?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/bubble-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Three numbers per item: two that might be related, plus a size that says how much each item matters.
- Roughly five to twenty items a reader could name (products, locations, states).

## Pick something else when

- Only two numbers per item: a plain scatter (this template with one fixed size) or a Dot Chart.
- Dozens of unnamed points: use the Cluster Analysis template or a plain scatter.
- A size variable that barely varies; it adds noise.

## The data it takes

```js
const DATA = {
    xLabel: 'Course length (days)',
    yLabel: 'Completion rate',
    sizeLabel: 'Enrolments',
    types: ['Live classes', 'Self-paced'],
    items: [
      { name: 'Spreadsheet basics', type: 'Self-paced', x: 56, y: 72, size: 420, label: true },
      { name: 'Bookkeeping', type: 'Self-paced', x: 47, y: 65, size: 360 },
      { name: 'Project management', type: 'Live classes', x: 42, y: 81, size: 310, label: true },
      { name: 'Data analysis', type: 'Self-paced', x: 84, y: 79, size: 260 },
      { name: 'Public speaking', type: 'Live classes', x: 33, y: 74, size: 240 },
      { name: 'Email writing', type: 'Live classes', x: 26, y: 67, size: 180 },
      { name: 'Web design', type: 'Self-paced', x: 66, y: 76, size: 150 },
      { name: 'Touch typing', type: 'Self-paced', x: 22, y: 60, size: 130 },
      { name: 'Leadership', type: 'Live classes', x: 62, y: 88, size: 120, label: true },
    ],
  };
```

- `xLabel / yLabel / sizeLabel`: Axis titles and the tooltip name for bubble size.
- `types`: Up to three categories. Each gets a color in order.
- `items`: `{ name, type, x, y, size, label }`. Set `label: true` on the three or four bubbles worth naming on the chart.

The example's title is "Longer courses tend to have higher completion rates" and its subtitle is "Each bubble is one course, 2025. Bubble area shows annual enrolments.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Put the suspected cause on the x-axis and the outcome on the y-axis.
2. Bubble area is proportional to `size`. Big bubbles are drawn first so small ones stay reachable.
3. The y-axis prints `%` and the tooltip prints `days` for x. Change those strings for other units.

## Play jazz

- The y-axis does not start at zero; it fits the data with a little room. That is fine for position, but say the range in the subtitle if it could mislead.
- To show change over time, draw each item twice (faint for then, solid for now) joined by a thin line, or make one small chart per year.
- Label by exception: the biggest, the outlier, and the one the article discusses.
- One category only? Drop `types` to a single entry and the legend goes away with it.

## Watch for

- A pattern in a dozen bubbles is not proof of a relationship. Word the title as "tend to", not "cause".
- Keep to three colors. The first three palette slots are the ones that stay distinct when any two can sit side by side.
- Say what size means in the subtitle.
