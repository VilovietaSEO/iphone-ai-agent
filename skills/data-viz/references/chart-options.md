# Visualization options

The 35 charts this skill can make, each with what it draws, its input, the reader's question it answers, its template and guide (paths relative to the skill's folder) and its Data Viz Project reference. `SKILL.md` lists them as one table; this file holds each entry in full.


### Pie Chart

Slices divide a circle into shares of a whole. Slice size lets readers compare each category's contribution with the others.

- Function: Comparison / Part to Whole
- Input: Category labels and counts or shares that add up to a whole
- Reader's Question: Which categories account for the largest and smallest shares of the total?
- Template: `examples/pie-chart/index.html`
- Guide: `examples/pie-chart/README.md`
- Reference: https://datavizproject.com/data-type/pie-chart/

### Donut Chart

Segments divide a ring into shares of a whole. The center can display the total or a key percentage.

- Function: Comparison / Part to Whole
- Input: Category labels, counts or shares, and an optional center value
- Reader's Question: How do the categories' shares compare?
- Template: `examples/donut-chart/index.html`
- Guide: `examples/donut-chart/README.md`
- Reference: https://datavizproject.com/data-type/donut-chart/

### Vertical Bar Chart

Upright bars show values by height from a common zero baseline. Ordered bars can show how values differ across discrete periods.

- Function: Comparison / Trend over Time
- Input: Category or period labels and one comparable value per bar
- Reader's Question: Which categories or periods have higher values, and by how much?
- Template: `examples/vertical-bar-chart/index.html`
- Guide: `examples/vertical-bar-chart/README.md`
- Reference: https://datavizproject.com/data-type/bar-chart/

### Horizontal Bar Chart

Horizontal bars show values by length from a common zero baseline. The layout gives long labels room and makes rankings easy to scan.

- Function: Comparison
- Input: Category labels and one comparable value per bar
- Reader's Question: Which categories rank highest and lowest, and how far apart are they?
- Template: `examples/horizontal-bar-chart/index.html`
- Guide: `examples/horizontal-bar-chart/README.md`
- Reference: https://datavizproject.com/data-type/bar-chart-horizontal/

### Stacked Bar Chart

Each bar combines segments that add up to a total. Readers can compare totals and their components across groups or periods.

- Function: Comparison / Part to Whole / Trend over Time
- Input: Group or period labels, component labels, and values for each component
- Reader's Question: How do the totals and their components differ across groups or periods?
- Template: `examples/stacked-bar-chart/index.html`
- Guide: `examples/stacked-bar-chart/README.md`
- Reference: https://datavizproject.com/data-type/stacked-bar-chart/

### Line Chart

A line connects observations along a time axis to show rises, falls, and turning points. Multiple lines let readers compare how different series changed over the same period.

- Function: Trend over Time / Comparison
- Input: Dates or times and corresponding values for each series
- Reader's Question: How did the values change over time, and when did their paths diverge?
- Template: `examples/line-chart/index.html`
- Guide: `examples/line-chart/README.md`
- Reference: https://datavizproject.com/data-type/line-chart/

### Radial Bar Chart

Bars are arranged around a center, with their length or angular span representing a value. The circular layout can preserve an order such as the hours of a day.

- Function: Comparison
- Input: Ordered category labels and comparable numeric values
- Reader's Question: Which positions around the circle have the highest and lowest values?
- Template: `examples/radial-bar-chart/index.html`
- Guide: `examples/radial-bar-chart/README.md`
- Reference: https://datavizproject.com/data-type/circular-bar-chart/

### Polar Area Chart

Equal-angle wedges extend different distances from the center. The area of each wedge represents its value, showing how magnitude varies around the circle.

- Function: Comparison / Distribution
- Input: Ordered categories or periods and nonnegative values
- Reader's Question: Where in the cycle are the largest values concentrated?
- Template: `examples/polar-area-chart/index.html`
- Guide: `examples/polar-area-chart/README.md`
- Reference: https://datavizproject.com/data-type/polar-area-chart/

### Heat Map

A grid uses color to represent the value at each intersection of two dimensions. It reveals concentrations, gaps, or changes over time when one dimension is a date or period.

- Function: Comparison / Distribution / Trend over Time
- Input: Row labels, column labels, and a value or missing-data status for each cell
- Reader's Question: Where do high and low values cluster, and how does that pattern change across the grid?
- Template: `examples/heat-map/index.html`
- Guide: `examples/heat-map/README.md`
- Reference: https://datavizproject.com/data-type/heat-map/

### Pictorial Percentage Chart

Repeated icons represent a fixed total, often 100. Highlighting a subset turns a percentage into a visible count.

- Function: Part to Whole / Comparison
- Input: A percentage, the population it describes, and an icon or unit
- Reader's Question: Out of 100, how many are in the highlighted group?
- Template: `examples/pictorial-percentage-chart/index.html`
- Guide: `examples/pictorial-percentage-chart/README.md`
- Reference: https://datavizproject.com/data-type/pictorial-fraction-chart/

### Treemap

Nested rectangles represent groups and subgroups, with area proportional to value. The layout shows where value is concentrated across the hierarchy.

- Function: Comparison / Distribution
- Input: Parent and child categories with nonnegative values that add up within the hierarchy
- Reader's Question: Which groups and subgroups account for the most?
- Template: `examples/treemap/index.html`
- Guide: `examples/treemap/README.md`
- Reference: https://datavizproject.com/data-type/treemap/

### Radial Histogram

A radial or circular histogram wraps a histogram around a circle to display observations such as wind direction or time of day. Each bar is centered on its bin, with its length proportional to the frequency in that bin.

- Function: Comparison / Distribution
- Input: Circular observations and bin boundaries, or circular bins with counts or frequencies
- Reader's Question: Which directions or periods occur most and least often?
- Template: `examples/radial-histogram/index.html`
- Guide: `examples/radial-histogram/README.md`
- Reference: https://datavizproject.com/data-type/radical-histogram/

### Grouped Bar Chart

Bars for different series sit side by side within each category. A shared baseline makes it possible to compare bars within and across groups.

- Function: Comparison
- Input: Category labels, series labels, and a value for each category and series pair
- Reader's Question: How do the same series compare across categories?
- Template: `examples/grouped-bar-chart/index.html`
- Guide: `examples/grouped-bar-chart/README.md`
- Reference: https://datavizproject.com/data-type/grouped-bar-chart/

### Pictorial Stacked Chart

Repeated icons are stacked or arranged in rows to show the components of a total. Each icon represents the same quantity, and its color or shape identifies the component.

- Function: Part to Whole
- Input: Component labels and counts, plus a fixed quantity per icon
- Reader's Question: How many units does each component contribute to the whole?
- Template: `examples/pictorial-stacked-chart/index.html`
- Guide: `examples/pictorial-stacked-chart/README.md`
- Reference: https://datavizproject.com/data-type/pictorial-stacked-chart/

### Arc Diagram

Items sit along a line, with arcs connecting related pairs. The arcs show which items have many links and whether those links connect nearby or distant parts of the sequence.

- Function: Comparison / Correlation
- Input: An ordered list of items and the relationships between pairs
- Reader's Question: Which items are connected, and how do their patterns of connection differ?
- Template: `examples/arc-diagram/index.html`
- Guide: `examples/arc-diagram/README.md`
- Reference: https://datavizproject.com/data-type/arc-diagram/

### Proportional Area Chart with Circles

Circles represent quantities through their area, so twice the area represents twice the value. Direct labels give readers the exact quantities alongside the visual comparison.

- Function: Comparison
- Input: Item labels and comparable nonnegative values
- Reader's Question: How large is each quantity relative to the others?
- Template: `examples/proportional-area-chart-with-circles/index.html`
- Guide: `examples/proportional-area-chart-with-circles/README.md`
- Reference: https://datavizproject.com/data-type/proportional-area-chart-circle/

### Progress Bars

The filled portion of a track shows how much of a target has been reached. The remaining track shows the gap, and labels can give the exact current and target values.

- Function: Progress / Comparison
- Input: Current value, target value, and unit for each tracked item
- Reader's Question: How much of the target has been reached, and how much remains?
- Template: `examples/progress-bars/index.html`
- Guide: `examples/progress-bars/README.md`
- Reference: https://datavizproject.com/data-type/progress-bar/

### Pictorial Fraction Chart

A shape or set of icons is divided into equal parts, with some parts highlighted. Readers can count both the selected parts and the total.

- Function: Part to Whole
- Input: Numerator, denominator, and a shape or icon that represents equal parts
- Reader's Question: How many equal parts of the whole are highlighted?
- Template: `examples/pictorial-fraction-chart/index.html`
- Guide: `examples/pictorial-fraction-chart/README.md`
- Reference: https://datavizproject.com/data-type/fraction-of-pictograms/

### Bubble Chart

Each bubble's horizontal and vertical positions encode two variables, and its area encodes a third. A time axis or sequence of dated views can show how the bubbles change over time.

- Function: Comparison / Distribution / Trend over Time
- Input: An x value, a y value, and a nonnegative size per observation, plus dates for a time-based view
- Reader's Question: Where do the largest observations cluster, and how does that pattern change over time?
- Template: `examples/bubble-chart/index.html`
- Guide: `examples/bubble-chart/README.md`
- Reference: https://datavizproject.com/data-type/bubble-chart/

### Bubble Map

Circles sit at geographic locations, with their areas proportional to the values they represent. The map shows both the magnitude of each value and where it occurs.

- Function: Comparison / Geographic Distribution
- Input: Place names or coordinates and a nonnegative value for each location
- Reader's Question: Where are the largest values, and how are they spread across places?
- Template: `examples/bubble-map/index.html`
- Guide: `examples/bubble-map/README.md`
- Reference: https://datavizproject.com/data-type/bubble-map-chart/

### Box Plot

A box shows the middle half of the values and marks the median. Whiskers and any separately plotted points show the spread beyond the box under a stated rule.

- Function: Comparison / Distribution
- Input: Numeric observations by group, or quartiles, medians, whisker endpoints, and any separately plotted points
- Reader's Question: Which groups have higher typical values, wider spreads, or unusual observations?
- Template: `examples/box-plot/index.html`
- Guide: `examples/box-plot/README.md`
- Reference: https://datavizproject.com/data-type/box-plot/

### Mind Map

A central idea branches into themes, subtopics, and details. The branches show where each idea fits within the broader subject.

- Function: Concept Visualization
- Input: A central topic, related ideas, and their parent–child relationships
- Reader's Question: What ideas branch from this topic, and how do they fit together?
- Template: `examples/mind-map/index.html`
- Guide: `examples/mind-map/README.md`
- Reference: https://datavizproject.com/data-type/mind-map/

### Funnel Chart

Successive stages show how many members of the same starting group reached each step. Comparing adjacent stages reveals where the biggest losses occurred.

- Function: Comparison / Process Visualization
- Input: Ordered stages and counts for the same cohort at each stage
- Reader's Question: Between which steps do the most people or items drop out?
- Template: `examples/funnel-chart/index.html`
- Guide: `examples/funnel-chart/README.md`
- Reference: https://datavizproject.com/data-type/funnel-chart/

### Timeline

Events sit on a chronological axis, with spacing that reflects elapsed time. Spans can show how long events lasted and whether they overlapped.

- Function: Chronology
- Input: Event labels and dates, plus start and end dates for events with duration
- Reader's Question: What happened when, and which events or periods overlapped?
- Template: `examples/timeline/index.html`
- Guide: `examples/timeline/README.md`
- Reference: https://datavizproject.com/data-type/timeline/

### Gantt Chart

Each task occupies a row, with a horizontal bar spanning its scheduled start and finish. Milestones and dependencies show when handoffs occur and which tasks rely on them.

- Function: Scheduling / Chronology
- Input: Task names, start and finish dates, and optional milestones and dependencies
- Reader's Question: Which tasks run in parallel, and which have to finish before others begin?
- Template: `examples/gantt-chart/index.html`
- Guide: `examples/gantt-chart/README.md`
- Reference: https://datavizproject.com/data-type/gannt-chart/

### Population Pyramid

Mirrored horizontal bars show counts or shares for two groups across the same age bands. The overall shape reveals where the population is concentrated and how the groups differ.

- Function: Comparison / Distribution
- Input: Matching age bands and counts or shares for two groups on a common scale
- Reader's Question: How do the two groups differ across age bands?
- Template: `examples/population-pyramid/index.html`
- Guide: `examples/population-pyramid/README.md`
- Reference: https://datavizproject.com/data-type/population-pyramid-2/

### Cycle Diagram

Stages are arranged in a loop, with arrows showing how one leads to the next. The connection back to the first stage shows how the process repeats.

- Function: Concept Visualization
- Input: Recurring stages, their order, and the transition that closes the loop
- Reader's Question: How does each stage lead to the next, and what starts another round?
- Template: `examples/cycle-diagram/index.html`
- Guide: `examples/cycle-diagram/README.md`
- Reference: https://datavizproject.com/data-type/cycle-diagram/

### Semicircle Donut Chart

Segments of a half-ring represent shares of a whole. The open center can hold the total or a highlighted percentage.

- Function: Comparison / Part to Whole
- Input: Category labels, counts or shares, and an optional center value
- Reader's Question: Which categories account for more or less of the total?
- Template: `examples/semicircle-donut-chart/index.html`
- Guide: `examples/semicircle-donut-chart/README.md`
- Reference: https://datavizproject.com/data-type/semi-circle-donut-chart/

### Cluster Analysis Visualization

A scatter plot, dendrogram, or similar view displays groups identified by a clustering method. The visual shows which observations group together and how distinctly the groups separate.

- Function: Distribution / Grouping
- Input: Observations and their features, plus cluster assignments or a hierarchy from a stated method
- Reader's Question: Which observations group together under the chosen measure of similarity?
- Template: `examples/cluster-analysis/index.html`
- Guide: `examples/cluster-analysis/README.md`
- Reference: https://datavizproject.com/data-type/cluster-analysis/

### Candlestick Chart

Each candle's body spans the opening and closing values for a period, while its wicks extend to the high and low. A series of candles shows price movement between periods and the range within each one.

- Function: Trend over Time / Comparison
- Input: Open, high, low, and close values for each time period
- Reader's Question: How did the price move across periods, and when was its range widest?
- Template: `examples/candlestick-chart/index.html`
- Guide: `examples/candlestick-chart/README.md`
- Reference: https://datavizproject.com/data-type/candlestick-chart/

### Spline Graph

A spline uses curved segments to interpolate between observations or represent a fitted trend. Markers identify the measured values along the curve.

- Function: Trend over Time / Comparison
- Input: Ordered observations for each series and a defined interpolation or fitting method
- Reader's Question: What trajectory does the curve suggest, and how does it compare with the other series?
- Template: `examples/spline-graph/index.html`
- Guide: `examples/spline-graph/README.md`
- Reference: https://datavizproject.com/data-type/spline-graph/

### Connection Map

Lines link geographic locations to show relationships such as flights, trade, or migration. Arrows or line width can show direction or volume when the data includes those measures.

- Function: Geographic Relationships / Flow
- Input: Origin and destination locations, with direction or volume when relevant
- Reader's Question: Which places are connected, and where do the strongest flows occur?
- Template: `examples/connection-map/index.html`
- Guide: `examples/connection-map/README.md`
- Reference: https://datavizproject.com/data-type/connection-map/

### Sparkline

A small line chart fits beside a label or number, often inside a table. It shows the shape of recent change in a small space.

- Function: Trend over Time
- Input: An ordered series of values and an optional latest-value label
- Reader's Question: Has this measure been rising, falling, or holding steady?
- Template: `examples/sparkline/index.html`
- Guide: `examples/sparkline/README.md`
- Reference: https://datavizproject.com/data-type/sparkline/

### Waffle Chart

A grid of equal squares represents a whole, commonly with 100 cells. Each category occupies a number of squares proportional to its share.

- Function: Part to Whole / Comparison
- Input: Category shares that add up to a whole and the number of cells in the grid
- Reader's Question: How much of the grid does each category occupy, and how do those shares compare?
- Template: `examples/waffle-chart/index.html`
- Guide: `examples/waffle-chart/README.md`
- Reference: https://datavizproject.com/data-type/percentage-grid/

### Dot Chart

A dot marks each category's value along a common quantitative scale. Readers compare positions directly, which makes small differences easy to see.

- Function: Comparison
- Input: Category labels and one comparable value per dot
- Reader's Question: Which categories have higher or lower values, and how far apart are they?
- Template: `examples/dot-chart/index.html`
- Guide: `examples/dot-chart/README.md`
- Reference: https://datavizproject.com/data-type/dot-chart/
