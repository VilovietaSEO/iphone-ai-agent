# Pictorial Stacked Chart

- **Function:** Part to Whole
- **Reader's question:** How many units does each component contribute to the whole?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/pictorial-stacked-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- A total made of a few components, where each unit is a countable thing a reader can picture: beds, staff, sessions, homes.
- Small totals (roughly 10 to 60 icons) where counting is part of the appeal.

## Pick something else when

- Large or fractional totals that need hundreds of icons.
- More than four components.
- Abstract quantities (dollars, percentages): use the Waffle Chart or Stacked Bar Chart.

## The data it takes

```js
const DATA = { unit: 'beds', per: 2, perRow: 10, parts: [['Single rooms', 8], ['Double rooms', 30], ['Family rooms', 22]] };
```

- `unit`: What is being counted, for the tooltip.
- `per`: How many units one icon stands for.
- `perRow`: Most icons allowed in a row.
- `parts`: `[label, count]` pairs. Icons are drawn in this order.

The example's title is "Half of the hotel’s 60 beds are in double rooms" and its subtitle is "Beds by room type. Each icon is 2 beds.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Choose `per` so every count divides evenly and the total lands between 10 and 60 icons. Say "Each icon is N" in the subtitle.
2. Components take `--viz-1`, `--viz-2`, `--viz-3` in order, and the legend prints each name with its count.

## Play jazz

- Choosing the icon: draw the unit itself, side-on and simple. The bed here is four rounded rectangles: headboard, mattress, pillow, foot. A chair, a house, a van, a calendar page can each be built the same way from three or four rectangles and circles.
- Drawing the icon: replace the `bed` function with your own `(x, y, fill)` that draws inside a 36 by 24 box multiplied by `k`. Keep every part one flat fill so the component color reads.
- Start each component on a new row when the components are very different in size; it makes each count easier to see.
- Use shape as well as color (two different icons) only when the components are different kinds of thing.

## Watch for

- Every icon must be the same size. A bigger icon does not mean a bigger number.
- Half icons are hard to read. Change `per` rather than drawing a fraction of an icon.
- The Data Viz Project page with this name shows one shape split into layers. This template follows the skill’s definition: repeated icons colored by component.
