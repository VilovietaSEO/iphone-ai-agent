# Treemap

- **Function:** Comparison / Distribution
- **Reader's question:** Which groups and subgroups account for the most?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/treemap/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- A total that breaks into groups and subgroups, where the story is which blocks dominate.
- Many parts (eight to twenty) that would be too many for a pie.

## Pick something else when

- A single level with few parts: use the Horizontal Bar Chart.
- Precise comparison between similar values: area is hard to judge.
- Negative values or parts that overlap.

## The data it takes

```js
const DATA = {
    measure: 'Jobs',
    groups: [
      ['Heating', [['Boiler repairs', 310], ['Boiler installs', 150]]],
      ['Leaks', [['Burst pipes', 170], ['Dripping taps', 90], ['Cisterns', 40]]],
      ['Drains', [['Blocked sinks', 120], ['Blocked toilets', 70]]],
      ['Other', [['Showers', 60], ['Water heaters', 45], ['All other', 25]]],
    ],
  };
```

- `measure`: What area counts.
- `groups`: `[group label, [[child label, value], …]]`. Child values add up to the group.

The example's title is "Boiler repairs and burst pipes are the two largest kinds of job" and its subtitle is "A plumber's jobs by category and type, 2025. Area is proportional to jobs.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Up to four groups get their own fill: `--viz-1`, `--viz-2`, `--viz-4`, then gray. A group named `Other`, or the fourth group, is gray with dark text.
2. Blocks are laid out largest first. Names print inside only where they fit; the rest stay in the tooltip and table.

## Play jazz

- For a single level, give every item its own group or color all blocks one hue and let size carry it.
- Add the group share to the legend text if the title is about group totals.
- A block that matters but is too small for its label can get a short leader label outside the map. Do that for one block at most.

## Watch for

- Color means group, never size. Do not shade blocks by value on top of sizing them by value.
- White text on light fills is hard to read. Keep the darker brand colors for the labelled groups.
- Very small values produce slivers. Fold them into an "All other" child.
