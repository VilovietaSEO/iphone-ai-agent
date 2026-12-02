# Candlestick Chart

- **Function:** Trend over Time / Comparison
- **Reader's question:** How did the price move across periods, and when was its range widest?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/candlestick-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Price data with an open, high, low and close for each period.
- Readers who know the form (finance and investor audiences).

## Pick something else when

- Anything that is not open-high-low-close data.
- A general audience that only needs the trend: use the Line Chart of closing prices.
- More than about sixty periods at article width.

## The data it takes

```js
const DATA = {
    unit: '$',
    candles: [
      ['Mar 2', 42, 42.98, 41.21, 42.29],
      ['Mar 3', 42.29, 43.94, 41.59, 42.83],
      ['Mar 4', 42.83, 43.52, 40.95, 41.74],
      ['Mar 5', 41.74, 42.46, 40.64, 41.84],
      ['Mar 6', 41.84, 42.71, 40.95, 41.84],
      ['Mar 9', 41.84, 42.07, 40.65, 41.01],
      ['Mar 10', 41.01, 41.5, 40.17, 40.93],
      ['Mar 11', 40.93, 41.71, 39.24, 39.99],
      ['Mar 12', 39.99, 41.09, 38.93, 39.98],
      ['Mar 13', 39.98, 41.51, 39.17, 41.1],
      ['Mar 16', 41.1, 41.17, 39.6, 40.56],
      ['Mar 17', 40.56, 42.73, 40.37, 42.34],
      ['Mar 18', 42.34, 43.83, 41.62, 43.38],
      ['Mar 19', 43.38, 44.98, 43.19, 43.88],
      ['Mar 20', 43.88, 46.33, 43.38, 45.26],
      ['Mar 23', 45.26, 45.36, 42.91, 44],
      ['Mar 24', 44, 44.93, 43.65, 44.25],
      ['Mar 25', 44.25, 45.46, 44.13, 44.51],
      ['Mar 26', 44.51, 45.29, 43.93, 45.23],
      ['Mar 27', 45.23, 47.2, 44.67, 45.92],
    ],
  };
```

- `unit`: Currency symbol placed before values.
- `candles`: `[date label, open, high, low, close]` per period, oldest first.

The example's title is "The share price dipped in mid-March, then climbed to its high for the month" and its subtitle is "Daily open, high, low and close in dollars. Hollow candles closed higher than they opened.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Candles that closed higher are hollow with a green outline; candles that closed lower are solid orange. The subtitle should say so.
2. The y-axis fits the price range and does not start at zero, which is standard for prices.
3. A date label prints every fifth candle.

## Play jazz

- Any range-with-direction data fits: daily census with opening and closing counts, temperature, wait times.
- Add a moving average as a thin line with `K.line` over the candles.
- To follow a house convention (green and red, or black and white), change `up` and `down`; keep hollow against solid so the two are not told apart by color alone.

## Watch for

- Leave gaps for non-trading days out; do not plot empty slots.
- Hovering a column shows all four values and the percent change.
- Do not use status red and green if the page uses those colors for something else.
