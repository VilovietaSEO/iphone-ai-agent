# Pictorial Fraction Chart

- **Function:** Part to Whole
- **Reader's question:** How many equal parts of the whole are highlighted?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/fraction-of-pictograms/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- A simple fraction about people or things: 3 in 5, 1 in 4, 2 of 3.
- A statistic that should be felt, not looked up.

## Pick something else when

- Percentages that do not reduce to small numbers (37%): use the Pictorial Percentage Chart or Waffle Chart.
- Comparing several fractions: use bars.

## The data it takes

```js
const DATA = { numerator: 3, denominator: 5, highlight: 'Booked again', rest: 'Did not' };
```

- `numerator`: How many icons are highlighted.
- `denominator`: How many icons in total, ideally ten or fewer.
- `highlight / rest`: Names for the two groups. The highlight name prints under the big fraction in lower case.

The example's title is "Three in five customers book a second clean within a year" and its subtitle is "Customers of a cleaning company in 2025 who booked again within twelve months". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Reduce the statistic honestly: 61% is "about 3 in 5", and the title or subtitle should keep the exact figure.
2. Highlighted icons come first, left to right.

## Play jazz

- Choosing the picture: icons of the thing counted (people, beds, homes) or one shape cut into equal parts (a pizza cut in four, a ring in five segments, a calendar week with days filled). Use the single-shape version when the whole is one object or one period of time.
- Drawing a split shape: draw `denominator` equal pieces with `K.arc` (ring segments) or equal rectangles, and fill the first `numerator` of them.
- Two rows, one per group, compare two fractions with the same denominator (3 in 5 here, 1 in 5 there).
- The big "3 in 5" text is the anchor. Keep it even if the title says the same thing.

## Watch for

- Keep the denominator the same across any charts that sit near each other.
- Do not say "3 in 5" for 55%. Round to the nearest honest simple fraction or use a percentage chart.
- The Data Viz Project page for this type is "Pictorial Fraction Chart" at the `fraction-of-pictograms` address.
