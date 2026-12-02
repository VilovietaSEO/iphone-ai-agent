# Example library: how the templates work

> This is the Dashboard Reporting Design copy of the Data Viz examples. The gallery and HTML templates use the dashboard example palette. The original PNGs document the source examples and may have the earlier palette. The image generator and article-specific publishing workflow belong to the original Data Viz skill. For a dashboard, follow the [chart chooser](../../references/visual-library.md) and the product's export requirements.


Thirty-five chart templates, one folder each. Open `index.html` in a browser to see them all side by side.

Every folder holds two files:

- `index.html` is the working template. It is a complete page with no outside dependencies.
- `README.md` is the guide for that chart type: when to use it, what its data looks like, how to adapt it, and what to watch for.

Each folder also has a sample PNG export of its chart (see Image version below).

Read this file once, then read the README of the chart you chose.

## Anatomy of a template

Everything you need sits between two HTML comments, `COMPONENT START` and `COMPONENT END`. Copy that block and leave the rest of the page behind (the page header and the small script after `COMPONENT END` only serve the gallery).

The block has three parts:

1. **A `<style>` block.** The first lines are the color variables (`--viz-1` and on, then the chrome colors). Everything under them is shared layout and rarely needs touching.
2. **A `<figure class="wb-viz">`.** It holds the title, the subtitle, an empty plot area, a "View data table" toggle, the source line, and the tooltip. The source lines in the templates name made-up sources to show the format.
3. **A `<script>`**, in three parts, in this order:
   - `const DATA`: the values. This is the main thing you edit.
   - `const draw` and `const table`: `draw` turns `DATA` into SVG and `table` turns it into the data table. Edit these to change layout or behavior.
   - `const K` and `mountViz`: the shared helpers, identical in every template. Leave them alone.

The templates carry no code comments, so a chart copied from one carries none either (this project's checks refuse new comments). They were taken out on 2026-11-15 and every template was rendered again at 1100 and 390 and matched its earlier render pixel for pixel.

## Making a chart from a template

1. Copy the block between the two markers.
2. Replace `DATA` with the verified values, keeping the same shape. The chart's README explains each field.
3. Rewrite the title as the finding, in one sentence. Rewrite the subtitle to say what is measured, the unit, the period, and anything a reader needs to decode the chart.
4. Replace the source line with the real source.
5. Set the colors (next section).
6. Update the data table (it stays on every visual), then decide the options: key or legend, and hover description (see Options).
7. If the page will hold two charts of the same type, change the figure's `id` and the matching `getElementById` at the bottom of the script so both are unique.
8. Open the result at a phone width and a desktop width and look at it.

## Colors

All colors are CSS variables at the top of the style block.

| Variable | Job |
| --- | --- |
| `--viz-1` | The main series. Normally the brand color, or a color with good contrast to it. |
| `--viz-2` | The second series, or the contrast accent for the one mark that is different. |
| `--viz-3` to `--viz-6` | Further categories, in order. |
| `--viz-context` | Marks that should step back: "Other", "the rest", non-highlighted bars. |
| `--viz-track` | Empty tracks, unfilled icons, the base map. |
| `--viz-seq-1` to `--viz-seq-5` | One hue from light to dark, for ordered values (heat map, earlier and later periods). |
| `--viz-surface`, `--viz-ink`, `--viz-ink-2`, `--viz-muted`, `--viz-grid`, `--viz-axis` | Background, text, and gridlines. |

Rules that hold for every chart:

- Start from the brand color for `--viz-1`. Pick `--viz-2` for clear contrast with it. Add more only when the data has more categories.
- A color must mean something: a category, a highlighted mark, or a step on an ordered scale. Do not give bars of one series different colors.
- Build `--viz-seq-*` as five steps of a single hue, light to dark.
- Text stays in the ink colors. Do not color labels with the series color.
- Marks are separated by a 2px gap in the surface color, not by outlines. If you change `--viz-surface`, the gaps follow.

## What every template already does

- **Redraws to its container.** `draw(W, D, K)` receives the available width `W` and lays the chart out for it, so text stays the same size on a phone. Most templates switch layout below a width threshold (labels move above bars, outside labels become a legend).
- **Shows a tooltip on hover, tap, and keyboard focus.** The hovered mark stays solid and the others fade.
- **Keeps the finding readable without hover.** The title states it and the shape shows it. Each value is either printed on the visual or left to hover, never both. Where an axis or the shape lets the reader see the comparison, leave the exact values to hover and print them only in the image version. Where the visual has nothing to read a size against (circles, pictorial charts, a single figure), print them. Several templates still print a value on every mark by default; where that is not needed, take them off the interactive version by drawing them only when `K.image` is true.
- **Includes a data table** behind the "View data table" toggle, built by `table(D)`.

## Options

Every template supports the same set of switches. Decide them per visual; the defaults suit most article charts.

### Data table

The "View data table" toggle is on every visual and is not optional. It sits directly under the plot, closed by default, and holds every value the visual draws, built by `table(D)`. Keep the `<details class="viz-data">` line in the figure even when the chart shows only one or two numbers. Together with the interactive chart and the image version, the table is the third layer of the same data.

### Key or legend

There are five ways to tell the reader what the colors mean. Pick the lightest one that works.

- **Legend on top (default).** Charts with two or more series print a legend row above the plot.
- **Legend underneath.** Add `data-legend="bottom"` to the `<figure>`. Good when the chart shape should come first (the Semicircle Donut Chart template does this).
- **No legend.** Add `data-legend="none"` to the `<figure>`. Only do this when every series is already named on the chart by a direct label, or named in the title or subtitle.
- **Direct labels.** Put the name on or beside the mark itself: at the end of a line, outside a pie slice, inside a block. The Line Chart, Pie Chart and Treemap templates show how. With four or fewer series this can replace the legend.
- **Value rows.** A short list beside or under the chart where each row has the color swatch, the name, and the value. The Donut Chart and Waffle Chart templates use it. It is a legend and a small table in one, and suits part-to-whole charts.

A single series needs no key at all; the title says what is plotted.

### Hover description

A chart can carry a line of text underneath that rewrites itself for whichever mark the reader is on. Use it when a mark deserves a sentence, not only a number: a step in a process, a stage in a model, an event, an outlier.

1. Add `<p class="viz-note" aria-live="polite">…</p>` inside the figure, after the plot. The text you put in it is the resting state, for example "Hover or tap a step to read what happened there."
2. In `draw`, give each mark a `note` in its tooltip object: `K.m(shape, { h: 'Heading', rows: [...], note: 'One or two full sentences about this mark.' })`.
3. Write each note as a complete sentence a person would say, built from the data: its value, and how it relates to its neighbour or to the whole. Keep to one or two sentences so the box does not change height. The note must say something that is not already printed on the visual. A note that repeats the mark's label at more length is not a note; leave it off.
4. Optional: add `data-tooltip="off"` to the `<figure>` to let the description replace the floating tooltip. Keep the tooltip when readers also need several exact figures at once.

A mark with no `note` falls back to its heading and values joined into a line. The Funnel Chart and Cycle Diagram templates have the description switched on.

When the marks are events, steps or stages and the sentence about each one is the point of the visual, do not use the hover description for it. Print each description on the visual beside its mark, in full, and leave the hover off or keep it for a detail the printed text does not give.

### Hover itself

The default hover is the floating tooltip plus the fade on the other marks. Both stay unless you choose the description in its place. Hover never carries the main finding: that belongs in the title and the shape of the chart. Hover carries the exact values and anything else the visual does not print. It never repeats what is already on the chart.

## Image version

Any visual can also be exported as a PNG for sharing, for places that cannot run the interactive version, and for other sites to reuse with credit. The image is made from the finished interactive visual, so make that first.

Every example folder holds a sample export named after the chart (for example `line-chart/line-chart.png`), made with a placeholder logo and brand.

### What changes in the image

A still image has no hover, so it is drawn a little differently. The script switches the visual into image mode, which:

- removes the data table toggle, the hover description, the tooltip, and the download link;
- adds the brand's logo and name, with the site's address beside them;
- prints values that the interactive version leaves to hover, where the template supports it (segment values on the Stacked Bar Chart, cell values on the Heat Map, end values on the Line Chart and Spline Graph, the busiest hour on the Radial Histogram, the stage descriptions on the Cycle Diagram).

Inside `draw`, `K.image` is `true` in image mode. Use it to add whatever the still version needs to stand alone: `if (K.image) s += K.T(...)`. The test is the same as for hover: could someone who only ever sees the PNG take away the finding and the key values?

### Where the logo goes

The logo and brand name sit in one of five places. Choose with `--position`:

| Position | Use it when |
| --- | --- |
| `bottom-right` (default) | Most charts. It reads as a signature. |
| `bottom-left` | The chart's weight is on the right, or the brand should line up with the source line. |
| `bottom-middle` | Symmetrical charts: pies, donuts, radial charts, maps. |
| `top-left` | The image will be cropped from the bottom by the platform, or brand recognition matters most. |
| `top-middle` | Symmetrical charts that will be shared as a standalone card. |

The logo comes from the site folder's `logo/` folder, where `tools/guide.py logo` saves what it finds. Pass the site folder with `--brand-folder` and the script picks the file:

- a mark (an icon-only file such as `mark.svg`) is printed with the brand name beside it;
- when the folder only has a full logo that already spells the name (`logo.svg`), the logo is printed alone so the name is not repeated;
- white, reverse and light versions are skipped, since the image background is light.

To use a specific file, pass `--logo path/to/file` instead, and add `--hide-name` if that file already contains the name. With no logo at all, the brand name is printed alone. If the site folder has no logo, find one on the live site and save it to `logo/` before asking.

### Making the image

Run the export script from the project so it can find the browser it uses:

```
node scripts/export-image.mjs <visual.html> --out <brand>-<chart-name>.png \
  --brand "Brand Name" --url https://www.brandsite.com/page-the-visual-is-on/ \
  --brand-folder <site folder> --position bottom-right
```

- `--url` is the page the visual lives on. It becomes the link in the metadata, and its domain is printed beside the brand name.
- `--width` (default 720) is the layout width and `--scale` (default 2) the pixel density, so the default image is 1440 pixels wide.
- `--license` replaces the default usage line, "Free to share with credit and a link to" the site.
- Name the file with the brand and the chart so the name itself carries credit.

Open the PNG and look at it before using it. The script reports where it wrote the file; it cannot tell you the image reads well.

### The download link

When a visual has an image version, add this line inside the figure, directly after the source line:

```html
<p class="viz-download"><a href="brand-chart-name.png" download>Download the PNG</a></p>
```

It shows as a small link under the source. Point `href` at wherever the PNG is published. Leave the line out when there is no image.

### Credit carried inside the file

The script writes credit into the PNG so the file names its origin wherever it travels:

- title, author (the brand), a description with the data source, a copyright line, and the page URL as plain PNG text fields;
- an XMP block with the same facts in the fields that image tools and search engines read: creator, credit line, copyright notice, usage terms, source URL, web statement of rights, and licensor name and URL.

Check what a file carries with `node scripts/export-image.mjs --inspect <file.png>`.

This has limits worth knowing. Many social platforms, messaging apps, and some site builders strip metadata when an image is uploaded, and no metadata makes an image clickable. The credit that always survives is what is visible in the picture: the logo, the brand name, and the site address. For a real link back, publish the image on the brand's page with a short credit line and, if wanted, an embed snippet other sites can paste (an `<img>` wrapped in a link to the page).

## The helper kit

`draw` receives `K`, a small set of helpers. Knowing them is what lets you go beyond the template.

| Helper | What it gives you |
| --- | --- |
| `K.P(tag, attrs, inner)` | An SVG element as a string, for example `K.P('rect', { x, y, width, height, fill: K.c(1) })`. |
| `K.T(x, y, text, classes, anchor, attrs)` | A text label. Classes: `t-strong` (bold, dark), `t-mut` (small, gray), `t-in` (white, for inside a fill), `t-big` (hero number), `t-num` (aligned digits), `halo` (white outline for text over marks). Anchor is `start`, `middle` or `end`. |
| `K.T2(x, y, bold, regular, anchor)` | A label with a bold part and a regular part. |
| `K.TL(x, y, lines, classes, anchor)` with `K.wrap(text, maxWidth)` | A label wrapped onto two lines when it is too wide. |
| `K.m(svg, tip, classes, link)` | Wraps marks so they get a tooltip, focus, and the hover fade. `tip` is `{ h: 'Heading', rows: [['Label', 'Value', optionalColor]] }`. |
| `K.scale(d0, d1, r0, r1)` | A straight-line scale from data values to pixels. |
| `K.ticks(max, count, min)` | Round axis values from `min` (default 0) to just past `max`. |
| `K.yGrid(...)`, `K.xGrid(...)` | Gridlines with tick labels. |
| `K.bar(x, y, w, h, end)` | A bar with a rounded data end (`top`, `right` or `left`) and a square baseline. |
| `K.arc(cx, cy, r0, r1, a0, a1)`, `K.polar(cx, cy, r, a)` | Ring segments, pie slices, and points on a circle. Angles are in radians, clockwise from 12 o'clock. |
| `K.line(points)`, `K.smooth(points)` | A straight path or a smooth curve through `[x, y]` points. |
| `K.legend([[label, color, kind]])` | A legend row. Kind is `box`, `line`, `dot` or `ring`. |
| `K.person(x, y, size, fill)` | The person icon used by the pictorial charts. |
| `K.c(n)` | The color variable `--viz-n`. |
| `K.image` | `true` while the visual is being exported as a still image. |
| `K.fmt(n)`, `K.tw(text)` | A number with thousands separators; a rough text width for layout decisions. |

Three patterns worth knowing:

- **Linked highlighting.** Pass `{ id: 'a', rel: ['b', 'c'] }` as the fourth argument of `K.m`. Hovering that mark keeps the marks with ids `b` and `c` lit. The Arc Diagram and Mind Map use it.
- **Crosshair bands.** Give a mark the class `band` and it will not fade the others. Elements inside it with class `on` appear only while it is active. The Line Chart uses this for its crosshair.
- **Labels over marks.** Draw them last, with the `halo` class and `'pointer-events': 'none'`, so they stay readable and do not block hovering.

## Playing beyond the template

The templates are starting points. You may combine ideas (a reference line on a bar chart, a highlighted row on a dot chart), change thresholds, redraw icons, or write a new `draw` with the same kit. Whatever you change, keep these:

- The title states the finding and the subtitle says how to read the chart.
- The main finding is readable without hovering.
- Lengths and areas stay proportional to the values. Bars start at zero; areas use a square root.
- Color carries a meaning the reader can name.
- The "View data table" toggle is present under the plot and its table holds every value on the chart.
- Each value is printed on the visual or carried by hover, never both. Print it only where the visual would not make sense without it.
- Hover and tap add what the visual does not already show. They never repeat it.
- Keep the visual as minimal as it can be without hurting what it communicates.
- Nothing overflows at 320px wide.

## Using a chart on a site

The component is plain HTML, CSS and JavaScript. Paste it into a standalone HTML page as it is. For a site built from templates or components, follow that site's own way of embedding raw HTML and scripts, and check the rendered page afterwards. Several charts can share one page, since each script is wrapped in its own scope; the repeated style blocks are identical and harmless.
