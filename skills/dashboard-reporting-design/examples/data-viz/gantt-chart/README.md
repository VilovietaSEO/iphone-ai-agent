# Gantt Chart

- **Function:** Scheduling / Chronology
- **Reader's question:** Which tasks run in parallel, and which have to finish before others begin?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/gannt-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- A plan: tasks with start and finish dates, some running in parallel, some waiting on others.
- Showing what holds up a deadline.

## Pick something else when

- Past events: use the Timeline.
- A simple ordered checklist with no dates.
- More than about twelve tasks; group them into phases first.

## The data it takes

```js
const DATA = {
    weeks: 22,
    tasks: [
      { label: 'Lease and fit-out', start: 0, end: 10 },
      { label: 'Till and ordering setup', start: 10, end: 14, after: 0 },
      { label: 'Food business registration', start: 2, end: 14 },
      { label: 'Hygiene inspection', start: 14, end: 17, after: 2 },
      { label: 'Supplier contracts', start: 4, end: 18 },
      { label: 'Hire kitchen and floor staff', start: 6, end: 16 },
      { label: 'Staff training', start: 16, end: 20, after: 5 },
      { label: 'First customers served', start: 20, after: 6 },
    ],
  };
```

- `weeks`: Length of the axis in weeks.
- `tasks`: `{ label, start, end, after }`. Leave out `end` to make a milestone. `after` is the position (starting at 0) of the task that must finish first.

The example's title is "Hiring and training, not construction, set the opening date" and its subtitle is "Plan for opening a second café, by week. Arrows show work that has to finish first.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. List each dependent task directly under the task it waits for. The arrows then drop one row and stay clear of other bars.
2. A task’s `start` should be on or after its predecessor’s `end`.
3. Milestones draw as an orange diamond; tasks as blue bars. Tick labels read "Wk 4, Wk 8".

## Play jazz

- For calendar dates, convert to weeks from the start date and change the tick labels to month names.
- Mark today with a thin vertical line and a "Today" label.
- Color the chain of tasks that sets the end date (the critical path) `--viz-1` and gray the rest. That makes the title’s claim visible.
- Group rows into phases with a small heading row when there are more than eight tasks.

## Watch for

- Bars must start and stop exactly on the scale. No decorative padding.
- Arrows mean "must finish first" and nothing else.
- On phones the task name sits above its bar; keep names short.
