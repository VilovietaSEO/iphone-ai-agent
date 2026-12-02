# Cycle Diagram

- **Function:** Concept Visualization
- **Reader's question:** How does each stage lead to the next, and what starts another round?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/cycle-diagram/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- A process that repeats: stages that lead back to the start.
- Three to eight stages.

## Pick something else when

- A process with a clear end: use a numbered list or the Timeline.
- Stages with quantities attached: use the Funnel Chart.
- Branching logic.

## The data it takes

```js
const DATA = {
    center: 'Release cycle',
    stages: [
      ['Plan', 'Deciding what the release will change'],
      ['Build', 'Writing the change'],
      ['Test', 'Checking it works and breaks nothing else'],
      ['Release', 'Shipping it to customers'],
      ['Monitor', 'Watching for errors and feedback'],
      ['Bug report', 'A fault found in use that restarts the cycle', 'accent'],
    ],
  };
```

- `center`: A short name for the whole cycle.
- `stages`: `[name, one-line description, optional 'accent']` in order. A third value of `'accent'` colors that stage orange.

The example's title is "A software release moves through stages, and a bug report restarts the cycle" and its subtitle is "The stages of a release, in order". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Stage one sits at 12 o’clock and the cycle runs clockwise.
2. Use the accent for the one stage that is different in kind (a setback, a decision point).
3. Descriptions appear in the tooltip and the data table. On phones the names move to a numbered list under the ring.

## Play jazz

- Add a shortcut arrow across the ring when a stage can jump back early. Draw it as a dashed curve and explain it in the subtitle.
- Size all nodes the same. This is a concept diagram with no quantities.
- When the cycle comes from a published model, name the model and its authors in the source line and keep their stage names.

## Watch for

- Do not present a model as data. The source line should say it is a model.
- Specialist wording needs review like the article text.
- More than eight stages will not fit around the ring with labels.
