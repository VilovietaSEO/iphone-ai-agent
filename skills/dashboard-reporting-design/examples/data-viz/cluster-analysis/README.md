# Cluster Analysis Visualization

- **Function:** Distribution / Grouping
- **Reader's question:** Which observations group together under the chosen measure of similarity?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/cluster-analysis/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- A clustering method has already been run and the article explains the groups it found.
- Two measures that separate the groups well enough to see.

## Pick something else when

- No method was run: an eyeballed grouping must not be drawn as clusters.
- More than three or four clusters, or clusters that overlap heavily in two dimensions.
- Readers who only need the group sizes: use a bar chart.

## The data it takes

```js
const DATA = {
    xLabel: 'Days active in the past 30',
    yLabel: 'Features used, of 27',
    xShort: 'Days active',
    yShort: 'Features',
    xMax: 30,
    yMax: 27,
    clusters: [
      [
        'Occasional users, few features',
        [
          [9, 6],
          [10, 7],
          [5, 6],
          [9, 8],
          [3, 5],
          [11, 8],
          [8, 5],
          [6, 3],
          [5, 3],
          [8, 4],
          [10, 6],
          [7, 7],
          [7, 5],
          [4, 9],
          [6, 5],
          [5, 5],
        ],
      ],
      [
        'Daily users, a core set of features',
        [
          [20, 8],
          [23, 8],
          [21, 13],
          [24, 14],
          [27, 13],
          [25, 15],
          [29, 10],
          [26, 13],
          [29, 13],
          [24, 10],
          [18, 14],
          [20, 12],
          [27, 8],
          [24, 8],
          [23, 12],
          [23, 14],
          [27, 15],
          [28, 12],
        ],
      ],
      [
        'Weekly users, most features',
        [
          [11, 22],
          [11, 23],
          [17, 19],
          [13, 22],
          [15, 18],
          [11, 24],
          [13, 23],
          [19, 19],
          [9, 20],
          [16, 21],
          [14, 24],
          [11, 17],
          [15, 20],
          [12, 20],
          [11, 25],
        ],
      ],
    ],
  };
```

- `xLabel / yLabel`: Axis titles.
- `xShort / yShort`: Short names for the tooltip and table.
- `xMax / yMax`: Upper ends of the two axes.
- `clusters`: `[cluster name, [[x, y], …]]`. Every point is one observation.

The example's title is "Usage sorts new accounts into three distinct groups" and its subtitle is "Each dot is one account in its first month. Groups come from k-means clustering (k = 3) on both measures.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Paste the assignments the method produced. Name each cluster in plain words that describe its members.
2. State the method and its settings in the subtitle (k-means with k = 3, on which variables).
3. Each cluster gets a soft outline around its points and its size in the legend.

## Play jazz

- If the method used more than two variables, plot the two that separate the groups best and say the others exist.
- Mark each cluster’s center with a small cross when the article quotes typical values.
- For hierarchical clustering, a dendrogram is the honest view; this template does not draw one.
- Hide the outlines and it becomes a plain colored scatter plot.

## Watch for

- Use only the first three palette colors. They are the ones that stay distinct in any pairing.
- The outline is a visual aid, not a statistical boundary. Do not describe it as one.
- Individual people must not be identifiable from a point.
