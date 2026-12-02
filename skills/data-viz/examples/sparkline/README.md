# Sparkline

- **Function:** Trend over Time
- **Reader's question:** Has this measure been rising, falling, or holding steady?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/sparkline/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Several measures that each need a "which way is it going" cue beside their latest number.
- A compact summary table inside an article.

## Pick something else when

- The reader needs to read values off the trend: use the Line Chart.
- Comparing the size of different measures: each sparkline has its own scale.
- A single measure with room for a full chart.

## The data it takes

```js
const DATA = {
    x: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    rows: [
      ['New sign-ups', '', [84, 79, 88, 86, 91, 95, 93, 99, 104, 101, 108, 112]],
      ['Support tickets', '', [940, 910, 980, 1010, 1040, 1100, 1080, 1150, 1210, 1190, 1260, 1310]],
      ['Average session', ' min', [31, 32, 31, 30, 32, 31, 31, 32, 30, 31, 32, 31]],
      ['Trial conversion', '%', [68, 69, 67, 66, 68, 65, 66, 64, 65, 63, 64, 62]],
    ],
  };
```

- `x`: Period labels, shared by every row.
- `rows`: `[measure name, unit suffix, [value per period]]`. The suffix (for example `%` or ` days`) is added to the latest value.

The example's title is "Sign-ups and support tickets climbed through 2025 while session length held steady" and its subtitle is "Monthly values, January to December 2025". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Each row shows the trend, the latest value, and the change from the first period to the last.
2. Every sparkline is scaled to its own minimum and maximum, so a flat-looking measure can still fill its box. Say what period the lines cover in the subtitle.

## Play jazz

- To make rows comparable in steepness, index every series to 100 at the first period and use one shared scale.
- Add a faint band for a normal range behind a line.
- Replace the change column with a target and whether it was met.
- A sparkline also sits well beside a hero number outside any table; copy one row’s SVG.

## Watch for

- Do not color the change red or green unless the page says which direction is good for each measure.
- Because scales differ per row, never compare heights between rows.
- This template adds one small style block of its own for the table; copy it with the component.
