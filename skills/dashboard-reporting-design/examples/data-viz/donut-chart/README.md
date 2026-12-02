# Donut Chart

- **Function:** Comparison / Part to Whole
- **Reader's question:** How do the categories’ shares compare?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/donut-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- A part-to-whole breakdown where the total, or one headline percentage, deserves the center.
- Two to five categories whose exact counts the reader may want next to the shares.

## Pick something else when

- Six or more categories: use the Horizontal Bar Chart.
- Comparing two breakdowns: use the Stacked Bar Chart or Grouped Bar Chart.

## The data it takes

```js
const DATA = {
    centerLabel: 'orders',
    slices: [['Card', 719], ['Bank transfer', 260], ['Cash', 161], ['Other', 100]],
  };
```

- `centerLabel`: The word under the center number, for example `orders`.
- `slices`: `[label, count]` pairs. The center shows their sum; each row shows the share in bold and the count beside it.

The example's title is "Card payments make up most orders" and its subtitle is "Orders by payment method, 2025". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Give counts, not percentages, so the center total is real. If you only have percentages, change the center to the headline share (see below).
2. Name leftovers exactly `Other` to get the gray fill.

## Play jazz

- Swap the center for the key percentage: replace `K.fmt(total)` with the share of the slice the article is about and set `centerLabel` to its name.
- Ring thickness is `th = r * 0.36`. Thinner (0.25) feels lighter; thicker reads closer to a pie.
- The value rows double as the legend. Hovering a row highlights its segment, so there is no separate legend to maintain.

## Watch for

- The center number is 30px. Totals longer than about six characters need the compact form (12.4K).
- Below 460px the rows drop under the ring; check the figure is not too tall for its spot in the article.
