# Proportional Area Chart with Circles

- **Function:** Comparison
- **Reader's question:** How large is each quantity relative to the others?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/proportional-area-chart-circle/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Two to five quantities that differ by a lot (several times over), where the gap itself is the message.
- A light, illustrative comparison for a general audience.

## Pick something else when

- Values that are close together: area differences under about 30% are invisible. Use bars.
- More than five items.
- Anything the reader needs to read precisely.

## The data it takes

```js
const DATA = { unit: 'days', items: [['Landing page', 7], ['Online shop', 21], ['Booking system', 35], ['Custom app', 70]] };
```

- `unit`: The unit printed in the tooltip.
- `items`: `[label, value]` pairs, drawn left to right.

The example's title is "A custom app takes ten times longer to build than a landing page" and its subtitle is "Average build time by project type. Circle area is proportional to days.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Circles sit side by side with their centers on one line, each with its name underneath, the way the Data Viz Project reference draws them.
2. Sort smallest to largest so the sizes step up from left to right.
3. Radius is the square root of the value, so area is proportional. Each circle carries its number inside, or above when the circle is small.

## Play jazz

- State the ratio in the title ("ten times longer") so the reader does not have to estimate area.
- Nest the circles on a shared bottom point to compare one thing at two times.
- Squares work the same way and make the multiple easier to count; swap `circle` for `rect` and keep the square-root sizing.

## Watch for

- Never scale radius directly by the value. That quadruples the area for a doubling and overstates every difference.
- Always print the numbers. Area alone is not readable.
- Labels wrap to two lines under small circles on phones; keep names to two words.
