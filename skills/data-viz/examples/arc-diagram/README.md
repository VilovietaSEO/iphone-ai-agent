# Arc Diagram

- **Function:** Comparison / Correlation
- **Reader's question:** Which items are connected, and how do their patterns of connection differ?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/arc-diagram/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Relationships between a handful of items that have a sensible order or grouping along a line.
- The story is which pairs are linked and how strongly, such as conditions that occur together.

## Pick something else when

- More than about twelve items or thirty links: it turns into a tangle.
- Flows with direction and volume between stages: that is a Sankey, which this library does not include.
- A single ranking of pair counts: a Horizontal Bar Chart of the pairs is clearer.

## The data it takes

```js
const DATA = {
    measure: 'Customers with both',
    groups: ['Garden work', 'House exterior'],
    nodes: [
      ['Lawn care', 0],
      ['Hedge cutting', 0],
      ['Tree work', 0],
      ['Planting', 0],
      ['Gutter clearing', 1],
      ['Pressure washing', 1],
      ['Fence repair', 1],
      ['Window cleaning', 1],
    ],
    links: [
      ['Lawn care', 'Gutter clearing', 164],
      ['Lawn care', 'Pressure washing', 131],
      ['Gutter clearing', 'Pressure washing', 120],
      ['Lawn care', 'Planting', 96],
      ['Hedge cutting', 'Gutter clearing', 88],
      ['Hedge cutting', 'Tree work', 84],
      ['Lawn care', 'Fence repair', 77],
      ['Hedge cutting', 'Fence repair', 72],
      ['Planting', 'Pressure washing', 63],
      ['Tree work', 'Pressure washing', 57],
      ['Tree work', 'Window cleaning', 41],
    ],
  };
```

- `measure`: What a link counts.
- `groups`: Names of the node groups, shown under the line.
- `nodes`: `[name, group index]` in left-to-right order.
- `links`: `[name A, name B, value]`. Names must match the nodes exactly.

The example's title is "Lawn care and gutter clearing are the most common pairing" and its subtitle is "Customers who booked both services in each pair, 2025. Thicker arcs mean more customers.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Order nodes so members of a group sit together. Arcs that cross between groups are blue; arcs inside a group are gray.
2. Arc thickness scales with the value, so the title’s pair should be the thickest.
3. Below 600px node labels rotate; keep names short.

## Play jazz

- Reorder nodes to shorten the most important arcs or to make the story’s arc the tallest. Order is the main design decision here.
- Hovering a node keeps its arcs lit and dims the rest. That comes from the `rel` list passed to `K.m`; reuse it for any chart with linked marks.
- For a single focus item, color only its arcs and gray the others.

## Watch for

- Arcs carry no direction. Do not use this for cause and effect.
- Say what a link means in the subtitle ("customers who booked both").
- Thin arcs under about 1.5px are hard to hover; drop links below a threshold and say so.
