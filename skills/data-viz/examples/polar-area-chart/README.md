# Polar Area Chart

- **Function:** Comparison / Distribution
- **Reader's question:** Where in the cycle are the largest values concentrated?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/polar-area-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- A cycle with a natural order (months, weekdays, hours grouped into blocks) where the story is which part of the cycle is biggest.
- Seasonality: peaks that repeat every year.

## Pick something else when

- Categories with no cyclical order: use a bar chart.
- Fine comparison between neighbouring values: use the Vertical Bar Chart.
- Negative values.

## The data it takes

```js
const DATA = {
    measure: 'Sign-ups',
    items: [
      ['Jan', 142],
      ['Feb', 118],
      ['Mar', 104],
      ['Apr', 96],
      ['May', 90],
      ['Jun', 84],
      ['Jul', 88],
      ['Aug', 97],
      ['Sep', 131],
      ['Oct', 109],
      ['Nov', 93],
      ['Dec', 78],
    ],
  };
```

- `measure`: What the wedge area counts.
- `items`: `[label, value]` pairs in cycle order. The first wedge starts at 12 o’clock and they run clockwise.

The example's title is "Gym sign-ups peak in January and again in September" and its subtitle is "New memberships by month, 2025. Wedge area is proportional to sign-ups.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Start the cycle where a reader expects it: January, Monday, midnight.
2. Radius grows with the square root of the value so area stays honest. Do not change that to a straight scale.

## Play jazz

- Color the peak wedges `--viz-1` and the rest `var(--viz-context)` when the title is about one season.
- Stack two series by drawing an inner and an outer wedge per slot (for example new and returning members). Keep it to two.
- The ring labels are the scale. Remove them only if every wedge is labelled with its value.

## Watch for

- Twelve wedges is comfortable; twenty-four belongs in the Radial Histogram.
- Say "wedge area is proportional to" in the subtitle. Readers otherwise read radius.
