# Funnel Chart

- **Function:** Comparison / Process Visualization
- **Reader's question:** Between which steps do the most people or items drop out?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/funnel-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- One group of people or items followed through ordered steps, where each step keeps a subset of the one before.
- The story is where the biggest loss happens.

## Pick something else when

- Stages that are separate groups (not the same cohort): use a bar chart.
- Steps people can skip or repeat.
- Fewer than three stages.

## The data it takes

```js
const DATA = {
    measure: 'Accounts',
    stages: [
      ['Signed up', 2400],
      ['Created a project', 1320],
      ['Invited a teammate', 890],
      ['Connected a tool', 610],
      ['Started a paid plan', 430],
    ],
  };
```

- `measure`: What is counted at each stage.
- `stages`: `[label, count]` in order. The first stage is the full width.

The example's title is "Nearly half of sign-ups are lost before the first project is created" and its subtitle is "Accounts remaining at each step from sign-up to a paid plan, 2025". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Check every count is no larger than the one before it.
2. The template finds the largest percentage drop and tints that connector orange, with its "% lost" in bold.
3. Counts print inside the bars; the stage name sits to the left (or above on phones).

## Play jazz

- If the article is about a different step than the biggest drop, set `worst` by hand to that step.
- Switch "% lost" to "% continue" by printing `1 - drop`. Use whichever framing the article uses.
- Add the overall rate (first to last) to the subtitle so the reader has the bottom line.

## Watch for

- Bar width is the encoding. Do not taper the bars into a decorative cone that distorts it.
- All counts must cover the same period and the same starting group.
- A funnel with rising counts is a data problem, not a design problem.
