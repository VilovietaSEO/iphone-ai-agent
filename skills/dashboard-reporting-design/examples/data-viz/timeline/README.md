# Timeline

- **Function:** Chronology
- **Reader's question:** What happened when, and which events or periods overlapped?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/timeline/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Dated events, some of which last a while, where the spacing between them matters.
- History of an organization, a policy, a building project, a case.

## Pick something else when

- Evenly numbered steps with no dates: use a numbered list or the Cycle Diagram.
- Scheduled tasks with dependencies: use the Gantt Chart.
- More than about ten events.

## The data it takes

```js
const DATA = {
    start: 2010,
    end: 2026,
    items: [
      { date: '2011-03', label: 'Opens as a market stall' },
      { date: '2013-09', label: 'Wins a national baking award' },
      { date: '2016-01', label: 'Second shop opens' },
      { date: '2018-06', end: '2020-02', label: 'Central bakery built' },
      { date: '2020-04', label: 'Online ordering begins' },
      { date: '2021-01', end: '2023-06', label: 'Supermarket supply trial' },
      { date: '2024-10', label: '10,000th online order' },
    ],
  };
```

- `start / end`: First and last year on the axis.
- `items`: `{ date: 'YYYY-MM', label }` for a moment; add `end: 'YYYY-MM'` for something with a duration.

The example's title is "Fifteen years from a market stall to 10,000 online orders" and its subtitle is "Milestones and multi-year projects, 2010 to 2026. Spacing reflects elapsed time.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. The axis runs top to bottom and is scaled to real time, so a long gap looks long.
2. Moments are dots; durations are bars along the axis. Labels are nudged apart when dates are close.
3. Keep labels under about 28 characters. They are not wrapped.

## Play jazz

- Change the tick step (every 2 years here) to match the span: months for a building project, decades for a history.
- For day-level data, extend the `num` and `nice` helpers to read `YYYY-MM-DD`.
- Color one event differently when the article turns on it.
- On a very wide layout a horizontal version works; alternate labels above and below the axis.

## Watch for

- Do not space events evenly. Honest spacing is the whole point of the form.
- Verify every date against its source. A wrong year in a timeline is very visible.
- Overlapping durations are fine and worth showing; the bars sit on the same axis.
