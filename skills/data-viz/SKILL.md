---
name: data-viz
description: "Create verified interactive charts, maps, timelines and diagrams with the Claude Data Viz workflow and 35-type library. Assess opportunities, choose each form from the reader question, then create the visual, complete data table and branded PNG download and inspect the rendered result. Use for sourced website/article visualizations and standalone exports."
---

# Data Viz

## Purpose

Identify the opportunities for visualizations and create visualizations wherever you identify that visualization could enhance the page.

## Thorbit integration

Use this skill's complete five-phase workflow, 35-type library, chosen visualization guide, data tables, PNG exports and rendered checks for Thorbit visualization work. Reuse adequate accepted evidence and opportunity context from the originating writer or research owner.

For an HTML-builder destination, read [HTML builder integration](references/html-builder-integration.md) for packet paths, portal DATA, no-script tables, checklist records and evidence retention. For another destination, apply the same Data Viz method using its actual host implementation and browser checks. A standalone visualization does not require a website build.

## Instruction

Own evidence-to-chart judgment and the resulting website component, standalone HTML/SVG, or requested export.

Let the originating research or writing workflow own open-ended source acquisition and prose. Re-open sources only to verify the values, definitions, or caveats encoded by the visual.

Find and use the destination's approved brand guide, design tokens, component library, or site template before choosing colors or typography.

Use color to encode a distinction that matters. Do not recolor the same data merely to make the chart look designed.

Keep the main finding legible without hover. Interaction may reveal detail, not rescue an unclear chart.

Hover and tap add what the chart does not already show. They never repeat what is printed on it.

Every visual carries its data as a table too. Under the interactive visual sits a "View data table" toggle, closed by default, that opens a plain table of the same values the chart draws. It is on every visual, with no exceptions for small charts. That gives each visual up to three layers of the same data: the interactive chart, the image version, and the structured table.

Every visual also gets a PNG version with the brand's logo on it and a "Download the PNG" link under the interactive one, for any site that has a logo. That is the default, and the only question to ask is whether to leave the image out. It used to be a question asked once at the start, with no answer taken as no: seventeen charts on the roofer's blog were finished without their image, nothing failed, and the owner, whose other site has the download under every chart, asked why it was missing.

### What a Visualization Opportunity Is

An opportunity is a place in the content where a reader would understand faster or remember longer from a picture than from the sentence. It needs two things: something the page already states that can be drawn (numbers, a comparison, a sequence of dates, a set of relationships, a table, a process), and a question the reader would naturally ask about it. A paragraph that only mentions one number in passing is usually not an opportunity. A paragraph that asks the reader to hold four numbers in their head usually is.

Every option in the table below names its Reader's Question. Matching the reader's question at that spot in the page to an option's Reader's Question is how a visualization gets chosen.

### What Hover Is For

A visual has two layers. The first is what the reader sees without touching anything: the shape, the title that states the finding, and the axis or key needed to read it. The second is what hover or tap reveals. The second layer only holds what the first does not.

For numbers, that usually means the picture shows the comparison and hover gives the exact value. A bar chart shows which bars are taller and by roughly how much. The reader sees that. The exact figure for a bar appears when they hover it. Do not also print the figure on top of every bar. A chart with every value printed on it is a table with decoration, and its hover has nothing left to say.

Some visuals need their values printed or nothing makes sense. Circles sized by area, a pictorial chart, a single big figure: with no axis to read against, the reader cannot judge the size at all. Print the values there.

So the check for every value is simple. Is it printed on the visual, or is a hover going to carry it? It is one or the other, never both. Choose the lighter one that still communicates. Be as minimal as you can without making the reader work to understand the chart.

For words, it works the other way. When each mark is an event, a step or a stage, the sentence or two that explains it is the content. Print that description on the visual beside its mark, in full. Do not shorten it to a label and hide the rest behind a hover, and do not print it and then repeat it in the hover.

Before giving a mark a hover, ask what the hover will say that the reader cannot already read. If the answer is nothing, that mark gets no hover text. A hover that restates the label in a longer sentence is the same as no hover.

The printed values come back in the image version, because a still image has no hover.

### The Image Version

The image version is a PNG of a finished visual, made for sharing and for other sites to reuse with credit. It is not a screenshot of the interactive one. A still image has no hover, so it prints the values the interactive version leaves to hover, drops the controls that do nothing in a picture, and carries the brand's logo and name in one of five positions: bottom right, bottom left, bottom middle, top left, or top middle.

The file also carries credit inside it: the title, the brand as creator, the data source, a copyright and usage line, and the URL of the page the visual lives on. `scripts/export-image.mjs` makes the image and writes that credit. It needs the finished visual, the brand name, the page URL, and the site folder that holds the logo (in its `logo/` folder, its `brand/final/logos/` folder, or named in its site file). What it returns is a written PNG and a summary of what it embedded. It does not judge whether the image reads well; you look at it.

Embedded credit is often stripped when an image is uploaded to social platforms, so the visible logo, brand name, and site address are the credit that reliably survives. `examples/README.md` explains all of this under "Image version".

### The Example Library

Each visualization has a working template and a guide in `examples/`. Paths are relative to this skill's folder.

- `examples/index.html` is the gallery. Open it in a browser to see all 35 side by side.
- `examples/README.md` explains how every template is built: the block you copy, the `DATA` object, the color variables, the options, the hover behavior, and the helper kit that lets you go beyond a template. Read it before making your first visual.
- `examples/{name}/index.html` is the template for one visualization. It is a single self-contained file.
- `examples/{name}/{name}.png` is a sample image version of that template, with a placeholder logo and brand.
- `examples/{name}/README.md` is the guide for that visualization: when it fits, when to pick something else, what each data field means, how to make it from the template, how to adapt it, and what to watch for. Read it every time you choose that visualization.

The numbers and source names in the templates are made up to show the format. Nothing in them is a real statistic or a real source, and none of it may be carried into a finished visual.

The Reference link on each option (in `references/chart-options.md`) is the Data Viz Project page for that chart type. It shows the general form. Where a reference and this skill's description differ, follow this skill.

### Build standards

Every control a visitor can open or choose needs a plain name it can be counted under. A filter, a card, an accordion, a tab or a menu is counted under its visible words, so write those words to stand alone ("Price list", not "More"). When two controls on one page would read the same ("View data table" under each chart), or the visible words are long or change often, give the control `data-count="a-short-plain-name"`: lowercase words joined by hyphens, 40 characters or fewer, unique on the page among controls of its kind. Never put a person's name or anything a visitor typed in it.

For an HTML-builder destination, before reporting go through `build-checklist`'s chart lines (and, for a blog post, its "A blog post" lines on chart images and scripts off) against what you built, and add its short report to yours. The page's own checklist record is written by whoever finishes the page (`blog-writer` section 7, `page-build`'s final check), after the charts are placed.

In the HTML builder, a chart counts toward its page's limit of 1,500 elements in `build-checklist/references/build-standards.md`. Draw repeated marks with as few elements as the data allows, create tooltips and the data table when they are opened, and wrap each chart in a `<figure>` with a `<figcaption>`.

## Visualization Options to Choose From

Each of the 35 options has a working template and a guide in its `examples/` folder. The full entry for each (what it draws, the input it takes, its template, guide and Data Viz Project reference) is in `references/chart-options.md`: read the entries of the two or three you are weighing in Step 2.2, and the chosen one's guide in 2.4.

| Option | Function | Reader's Question | Template and guide |
|---|---|---|---|
| Pie Chart | Comparison / Part to Whole | Which categories account for the largest and smallest shares of the total? | `examples/pie-chart/` |
| Donut Chart | Comparison / Part to Whole | How do the categories' shares compare? | `examples/donut-chart/` |
| Vertical Bar Chart | Comparison / Trend over Time | Which categories or periods have higher values, and by how much? | `examples/vertical-bar-chart/` |
| Horizontal Bar Chart | Comparison | Which categories rank highest and lowest, and how far apart are they? | `examples/horizontal-bar-chart/` |
| Stacked Bar Chart | Comparison / Part to Whole / Trend over Time | How do the totals and their components differ across groups or periods? | `examples/stacked-bar-chart/` |
| Line Chart | Trend over Time / Comparison | How did the values change over time, and when did their paths diverge? | `examples/line-chart/` |
| Radial Bar Chart | Comparison | Which positions around the circle have the highest and lowest values? | `examples/radial-bar-chart/` |
| Polar Area Chart | Comparison / Distribution | Where in the cycle are the largest values concentrated? | `examples/polar-area-chart/` |
| Heat Map | Comparison / Distribution / Trend over Time | Where do high and low values cluster, and how does that pattern change across the grid? | `examples/heat-map/` |
| Pictorial Percentage Chart | Part to Whole / Comparison | Out of 100, how many are in the highlighted group? | `examples/pictorial-percentage-chart/` |
| Treemap | Comparison / Distribution | Which groups and subgroups account for the most? | `examples/treemap/` |
| Radial Histogram | Comparison / Distribution | Which directions or periods occur most and least often? | `examples/radial-histogram/` |
| Grouped Bar Chart | Comparison | How do the same series compare across categories? | `examples/grouped-bar-chart/` |
| Pictorial Stacked Chart | Part to Whole | How many units does each component contribute to the whole? | `examples/pictorial-stacked-chart/` |
| Arc Diagram | Comparison / Correlation | Which items are connected, and how do their patterns of connection differ? | `examples/arc-diagram/` |
| Proportional Area Chart with Circles | Comparison | How large is each quantity relative to the others? | `examples/proportional-area-chart-with-circles/` |
| Progress Bars | Progress / Comparison | How much of the target has been reached, and how much remains? | `examples/progress-bars/` |
| Pictorial Fraction Chart | Part to Whole | How many equal parts of the whole are highlighted? | `examples/pictorial-fraction-chart/` |
| Bubble Chart | Comparison / Distribution / Trend over Time | Where do the largest observations cluster, and how does that pattern change over time? | `examples/bubble-chart/` |
| Bubble Map | Comparison / Geographic Distribution | Where are the largest values, and how are they spread across places? | `examples/bubble-map/` |
| Box Plot | Comparison / Distribution | Which groups have higher typical values, wider spreads, or unusual observations? | `examples/box-plot/` |
| Mind Map | Concept Visualization | What ideas branch from this topic, and how do they fit together? | `examples/mind-map/` |
| Funnel Chart | Comparison / Process Visualization | Between which steps do the most people or items drop out? | `examples/funnel-chart/` |
| Timeline | Chronology | What happened when, and which events or periods overlapped? | `examples/timeline/` |
| Gantt Chart | Scheduling / Chronology | Which tasks run in parallel, and which have to finish before others begin? | `examples/gantt-chart/` |
| Population Pyramid | Comparison / Distribution | How do the two groups differ across age bands? | `examples/population-pyramid/` |
| Cycle Diagram | Concept Visualization | How does each stage lead to the next, and what starts another round? | `examples/cycle-diagram/` |
| Semicircle Donut Chart | Comparison / Part to Whole | Which categories account for more or less of the total? | `examples/semicircle-donut-chart/` |
| Cluster Analysis Visualization | Distribution / Grouping | Which observations group together under the chosen measure of similarity? | `examples/cluster-analysis/` |
| Candlestick Chart | Trend over Time / Comparison | How did the price move across periods, and when was its range widest? | `examples/candlestick-chart/` |
| Spline Graph | Trend over Time / Comparison | What trajectory does the curve suggest, and how does it compare with the other series? | `examples/spline-graph/` |
| Connection Map | Geographic Relationships / Flow | Which places are connected, and where do the strongest flows occur? | `examples/connection-map/` |
| Sparkline | Trend over Time | Has this measure been rising, falling, or holding steady? | `examples/sparkline/` |
| Waffle Chart | Part to Whole / Comparison | How much of the grid does each category occupy, and how do those shares compare? | `examples/waffle-chart/` |
| Dot Chart | Comparison | Which categories have higher or lower values, and how far apart are they? | `examples/dot-chart/` |

## Format for Skill Output

The skill leaves three things behind, and a fourth when the image was asked for.

**The opportunities file.** A working file in the post's `research/` folder: `research/data-viz-opps.md`. It states how many total opportunities exist, why each one is an opportunity, and where it is in the content. It does not name a visualization type. After Step 2 it also holds, under each opportunity, the two or three options considered and the one chosen.

**One visual per opportunity.** Each visual is the component block from its template with real values, real colors, and:

- a small title that states the finding;
- a subtitle that says what is measured, the unit, the period, and anything needed to read the chart;
- a source line naming where the values came from;
- a simple hover effect that reveals the exact values, which are not printed on the marks;
- a "View data table" toggle directly under the plot, holding every value the visual draws, with column headings that name what is measured and the unit;
- the options chosen for it: the way its key or legend is handled, and a hover description only where it says something the visual does not already show.

Write each visual to the place the request or the originating workflow names. When none is named, a blog post's visuals go in its packet's `dataviz/` (`dataviz/01-name.html`, its PNG beside it), because that is the only folder the blog build reads; never `/tmp`, which nothing builds from.

**One image per visual, unless the operator said to leave it out.** A PNG named `{brand}-{name}.png`, written beside its visual, with the logo and brand name in the chosen position and the credit embedded. The interactive visual then carries a "Download the PNG" link under its source line.

**A short wrap-up**, described at the end of this file.

A visual is one of three states and the wrap-up says which: *created* (the file exists), *placed* (it is in the page), or *checked* (it was rendered and looked at, at phone and desktop width).

## Workflow

### Step 1. Assessment

1.1 Read the page from top to bottom.

1.2 Identify the data visualization opportunities. Your output format is to simply write the working file `research/data-viz-opps.md` in the post's folder, and you do not output the visualization type. You just write how many total opportunities exist, why those are opportunities, and where they are in the content.

This step is done when the file exists and every opportunity in it has a reason and a location. If the page has no opportunities, write that in the file, say so, and stop.

### Step 2. Choose the Visualization

Do this 1-by-1. You will do this without batching, because 1-by-1 means each opportunity gets your full attention. Finish 2.1 through 2.4 for one opportunity before starting the next.

2.1 Re-read that part of the page and write the reader's question for it in one sentence.

2.2 Output a list of 2-3 options for the visual from the Visualization Options above. Explain why each particular visualization would be good here.

2.3 Reflect and choose the visualization that best explains. Keep in mind that if you've chosen the same visualization in previous parts of the article, then you should attempt to visualize differently in subsequent opportunities. Variety never outranks clarity: repeat a type when it is plainly the best answer to the reader's question.

2.4 Read the chosen visualization's Guide. If its "Pick something else when" section describes this case, go back to 2.2. Otherwise add the options and the choice under that opportunity in the opportunities file.

This step is done when every opportunity in the file has its options and one choice recorded.

### Step 3. Visual Creation

Read `examples/README.md` once before the first visual.

Create each visual either with subagent fan-out with 1 agent per visual, or do it all yourself sequentially. If you have 5 or more visuals, you'll use subagent fan-out; otherwise, you can do it sequentially. Give each agent one visual only, along with the opportunity text, the verified values and their source, the Template and Guide paths, the brand colors, and where to write the result. Each agent follows 3.1 through 3.8 and reports back the file it wrote and anything it could not verify.

For each visual:

3.1 Go to the example, pull it, and copy the block between `COMPONENT START` and `COMPONENT END`. The block carries no code comments, and a finished chart adds none, because the project's code files carry none. If you ever take comments out of a chart, render it again before going on: the line chart's script broke when its comments were taken out on the first site.

3.2 Verify the values you are about to encode against the page and its source. Re-open the source only for this. A value you cannot verify does not go in the chart; note it for the wrap-up.

3.3 Update the values. Replace the `DATA` object with the verified values in the shape the Guide describes. No sample value from the template may remain. On a blog post, keep `DATA` in a shape the card page's mini chart can draw, because the article's card page shows a chart's card with a small drawing made from that object (`page-portal`, `CHART_KINDS` in `.claude/skills/page-portal/scripts/portal_plan.mjs`): `bars` as `[label, value]` pairs for columns, `rows` with `max` for horizontal bars, `x` with `series` for lines, `periods` with `series` for stacked columns. The hail season post's two charts kept their values as `months` and `series` and as `years` and `days`; both are fine on the page, but its card page could draw neither and the plan's chart previews had to be taken out.

3.4 Update the colors. The site has a brand guide and its own color tokens, but visualizations don't require strict adherence to them. We prefer to have good contrast to the brand color, or the brand color plus adjacent colors as needed. Set them in the color variables at the top of the style block. On a page built by this project the block already takes its main color, its accent, its text colors and its font from the site's tokens through `core/theme.css`, so set a variable here only for a color the site does not have, such as a third or fourth series.

3.5 Write the small title and subtitle, and the source line. The title states the finding. The subtitle tells the reader how to read the chart.

3.6 Decide the options, described under "Options" in `examples/README.md`. Each one is a choice, not a default to accept:

- Key or legend: legend on top, legend underneath, no legend with direct labels, or value rows beside the chart. Pick the lightest one that still names every color.
- Hover description: add the line of text under the visual that rewrites itself in one or two full sentences for the mark the reader is on. Use it when a mark needs explaining, not only a value, and write each sentence from the verified data. Each sentence must tell the reader something that is not already printed on the visual. If all you have for a mark is its label said again at more length, leave the description off.

3.6a Write the data table. The "View data table" toggle stays on every visual; it is not one of the options. Update the template's `table` function so the table holds every verified value the visual draws, one row per mark, with headings that name what is measured and the unit. A value that is hover-only on the chart is still in the table. No sample row from the template may remain. Write the `table` function with `DATA` and the language's own functions only (`map`, `toLocaleString`, `toFixed`), never the helper block `K` or anything else the chart's script defines: the blog build runs that one function alone in node to put the rows into the page for a reader with scripts off, and a dental chart that called `K.fmt` there was built with an empty table. Keep the table to five columns or fewer, or set it to scroll inside its own box, and open it at 390: a wider table overflowed the phone screen on the first site.

3.7 Sort what is printed from what is left to hover, following "What Hover Is For". For each value, decide whether it is printed or carried by hover, never both. Many templates print a value on every mark by default. Where an axis or the shape already lets the reader see the comparison, take those printed values off the interactive version and keep them for the image version by drawing them only when `K.image` is true. Where the visual would not make sense without them, keep them printed and do not repeat them in the hover. Where the marks are events, steps or stages, do the opposite: print each one's full description on the visual and give it no hover text that repeats it.

3.8 Adapt the template where the content calls for it. The Guide's "Play jazz" section and the helper kit in `examples/README.md` are there for this: redraw the icon, highlight the mark the article is about, add a reference line, change the layout. Keep the rules listed under "Playing beyond the template" in `examples/README.md`.

This step is done when every chosen visual exists as a file in the created state.

### Step 4. Place and Check

4.1 Place each visual at its location in the page when the request includes placement. Otherwise leave it as a standalone file.

4.2 Render each visual at a phone width and a desktop width and look at it. Fix overlapping labels, overflow, and anything unreadable. A visual that came back from a subagent is checked here by you, not taken on the agent's word.

4.2a Open "View data table" on each visual. Confirm it sits under the plot, opens, has a row for every mark, and that its values match the chart and the source. Once the page is built, look at it with scripts off too (`node tools/shoot.mjs <built page> <your folder> --no-js`): the table must still read there, because the build writes its rows into the page for exactly that reader.

4.2b A chart shown as a picture in a narrow slot (a tab's 3:2 image, a side column) is judged at the size it is shown there: its smallest number at least 13px at 360, 390 and 1024 (`page-build`, "Drawn visuals" in its `references/rules-by-case.md`). A row of more than about ten bars cannot carry 13px numbers in a 3:2 tab image on a phone, so split it into rows that share one scale, or keep it out of the tab image and place it where it has the column's width. On the first insurance site a regulator's figures for many years in one row came out with numbers too small to read on a phone.

4.3 Hover or tap one mark on each visual and confirm the tooltip shows the right value. Then ask whether it told you anything you could not already read on the visual. If it did not, go back to 3.7.

### Step 5. Image Version

Do this step for every visual, unless the operator said to leave the image out. Do it after Step 4, because the image is made from the checked visual. A chart file without its PNG and its link is not finished, and the wrap-up lists each PNG's path.

5.1 Find the brand's logo, the brand name as it should be printed, and the URL of the page the visual will live on. The logo lives in the site folder's `logo/` folder, where `tools/guide.py logo` saves what it finds. Pass the site folder to the script and it picks the mark or logo: it looks in `logo/`, `assets/brand/` and `brand/final/logos/`, then at the logo the site file names, and takes the colourway made for a light background, because the image is drawn on white. The roofer's finished logos are in `brand/final/logos/`, and the script used to look only in `logo/` and skip every file named `light`, which is the colourway for light grounds, so it stopped with "No logo or mark found". `node scripts/export-image.mjs --find-logo <site folder>` prints the file it would use. If it finds none, take the logo from the live site and save it in `logo/` before asking.

5.2 Choose the logo position for each visual from the five allowed positions. The table under "Where the logo goes" in `examples/README.md` says when each one fits. Use the same position across one article unless a chart's shape argues otherwise.

5.3 Make the still version stand alone. Open the visual and ask what a reader loses without hover. Where a key value is hover-only, print it in image mode using `K.image`, as described under "What changes in the image" in `examples/README.md`.

5.4 Export the image with `scripts/export-image.mjs`, one visual at a time.

5.5 Open each PNG and look at it. Confirm the logo is in the chosen position, nothing is cut off, and the finding and key values can be read from the image alone. Look hardest at the right-hand end of a bar: a value printed past the end of its bar ("160 mph", "157 mph or higher") was cut off at the image's edge on three of the roofer's charts, and a label printed over a row's title on a fourth. In image mode the plot leaves room for the longest printed label.

5.6 Read the embedded credit back with `node scripts/export-image.mjs --inspect <file.png>` and confirm the title, brand, source, and page URL are correct.

5.7 Add the "Download the PNG" link to the interactive visual, pointing at where the PNG will be published. Write the address from the site's root (`/<the page's address>/<file>.png`), not as a bare file name: the same chart is shown on the article and on its portal version, which sits in another folder, so a bare name works on one and breaks on the other. The site build copies a post's `dataviz/*.png` to the article's address, `blog-page` writes the link to that address from the post's route, and the site build stops on any download link that leads to no file; build the site and open the link once. When the operator says to leave a post's chart images out, record it in that post's `post.json` as `"chart_images": false`, because a chart with no link is otherwise a build problem.

This step is done when every visual has a PNG that was looked at, its credit was read back, and its interactive version links to it.

## Final Verification

Look at each finished visual and ask one question: would a reader who never hovers still take away the finding stated in the title, and is that finding true to the source?

A truthful yes means:

- every number drawn was verified against the page or its source, and none is left over from a template;
- the title states the finding and the subtitle explains how to read the chart;
- color encodes a distinction the reader can name;
- lengths and areas are proportional to the values;
- nothing overlaps or overflows at phone or desktop width;
- the source line names the real source;
- when an image was made, it reads on its own without hover, and its logo, brand name, and embedded page URL are the brand's real ones;
- the "View data table" toggle is under the visual, and its table holds every value the visual draws;
- each value is either printed on the visual or carried by hover, not both, and it is printed only where the visual would not make sense without it;
- hover and tap show only what the visual does not already print, and descriptions of events, steps or stages are printed on the visual in full;
- the visual is as minimal as it can be without hurting what it communicates.

If the answer is no or uncertain for a visual, return to the step that failed for that visual. Rendering without errors does not answer this question.

## Wrap-Up

Report, in a few lines:

- how many opportunities were found and how many visuals were made;
- for each visual: where it sits in the content, the visualization chosen, the file path, and whether it is created, placed, or checked;
- any value that could not be verified and was left out;
- for each image: the file path, the logo position, and the page URL embedded in it;
- any place you departed from a template, and why;
- where the opportunities file is.
