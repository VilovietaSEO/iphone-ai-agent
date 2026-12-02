# Mind Map

- **Function:** Concept Visualization
- **Reader's question:** What ideas branch from this topic, and how do they fit together?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/mind-map/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- An idea with a few themes and a few points under each: what a plan covers, the parts of a service, factors behind a decision.
- A section that would otherwise be a list of lists.

## Pick something else when

- Steps in order: use the Timeline, Gantt Chart or Cycle Diagram.
- Quantities: a mind map has no scale.
- More than six branches or about five leaves per branch.

## The data it takes

```js
const DATA = {
    center: 'Home maintenance plan',
    branches: [
      [
        'Keep water out',
        [
          ['Roof', 'Slipped tiles and cracked flashing'],
          ['Gutters', 'Leaves and moss cleared twice a year'],
          ['Windows', 'Sealant and paint on the frames'],
        ],
      ],
      [
        'Heating and power',
        [
          ['Boiler', 'A yearly service before winter'],
          ['Radiators', 'Bled when the tops stay cold'],
          ['Wiring', 'An electrical check every ten years'],
        ],
      ],
      [
        'Warning signs',
        [
          ['Damp patches', 'Stains that grow after rain'],
          ['Cracks', 'Wider than a coin or getting longer'],
          ['Smells', 'Musty air in cupboards and lofts'],
        ],
      ],
      [
        'Who to call',
        [
          ['Roofer', 'For anything above the gutter line'],
          ['Plumber', 'For leaks, pressure and drains'],
          ['Electrician', 'For tripping switches and old fuse boxes'],
        ],
      ],
    ],
  };
```

- `center`: The topic in the middle.
- `branches`: `[branch label, [[leaf, optional note], …]]`. The note appears in the tooltip and the data table.

The example's title is "A home maintenance plan has four parts" and its subtitle is "What a yearly plan for a house usually covers". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Keep branch labels to two or three words and leaves to one or two.
2. The first half of the branches go to the right, the rest to the left. Below 640px the map becomes an indented tree.
3. Each branch takes the next palette color; leaves inherit it.

## Play jazz

- Order branches the way the article discusses them, clockwise from the top right.
- Give every leaf a one-line note. The tooltip turns the map into a compact glossary.
- For a branch that matters most, thicken its connector or fill its pill.
- If the content is really a hierarchy with sizes, use the Treemap.

## Watch for

- Specialist or legal content needs the same review as the article text. The source line should say who reviewed it.
- Do not let leaf labels run long; they are not wrapped.
- Color here means "belongs to this branch" and nothing else.
