# Bubble Map

- **Function:** Comparison / Geographic Distribution
- **Reader's question:** Where are the largest values, and how are they spread across places?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/bubble-map-chart/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Counts tied to places, where geography is part of the story (clustering, a regional gap, distance).
- Five to thirty locations in the lower 48 states.

## Pick something else when

- Geography is incidental: a sorted Horizontal Bar Chart of the places is easier to read.
- Rates per state or county: that is a choropleth, which this library does not include.
- Places in Alaska, Hawaii or outside the US. The base map does not cover them.

## The data it takes

```js
const DATA = {
    measure: 'Orders',
    legend: [100, 400],
    places: [
      { name: 'Houston', lon: -95.37, lat: 29.76, value: 420, label: 'right' },
      { name: 'Dallas', lon: -96.8, lat: 32.78, value: 380, label: 'right' },
      { name: 'Austin', lon: -97.74, lat: 30.27, value: 190, label: 'left' },
      { name: 'Los Angeles', lon: -118.24, lat: 34.05, value: 120, label: 'right' },
      { name: 'New Orleans', lon: -90.07, lat: 29.95, value: 110 },
      { name: 'Chicago', lon: -87.63, lat: 41.88, value: 95 },
      { name: 'Oklahoma City', lon: -97.52, lat: 35.47, value: 90 },
      { name: 'Atlanta', lon: -84.39, lat: 33.75, value: 85 },
      { name: 'New York', lon: -74, lat: 40.71, value: 75 },
      { name: 'Phoenix', lon: -112.07, lat: 33.45, value: 70 },
      { name: 'Miami', lon: -80.19, lat: 25.76, value: 65 },
      { name: 'Denver', lon: -104.99, lat: 39.74, value: 60 },
      { name: 'Nashville', lon: -86.78, lat: 36.16, value: 55 },
      { name: 'El Paso', lon: -106.49, lat: 31.76, value: 40 },
      { name: 'Seattle', lon: -122.33, lat: 47.61, value: 30 },
    ],
  };
```

- `measure`: What circle area counts.
- `legend`: Two reference values for the size key, small then large.
- `places`: `{ name, lon, lat, value, label }`. Longitude is negative in the US. `label` is `'left'` or `'right'` for the few places named on the map.

The example's title is "Houston and Dallas place more orders than any other metro area" and its subtitle is "Delivery metro area of orders placed in 2025. Circle area is proportional to orders.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Look up each place’s longitude and latitude; `project(lon, lat)` puts it on the map.
2. Label three or four places at most and choose the side with open space.
3. Pick legend values that are round and near the data’s range.

## Play jazz

- When several large circles pile up in one region, that is often the finding. Say it in the title; do not shrink the circles to hide it.
- Zooming to one state means cropping the SVG `viewBox` to that region; the projection stays the same.
- Add a second color for a second kind of place (for example shops versus warehouses) and a two-item legend.
- The base map is one filled outline plus state borders in `MAP`. It is deliberately quiet; keep it that way.

## Watch for

- Circle area, not radius, carries the value. The template already uses a square root.
- Big cities will always be big. If the story is about rates, divide by population first and say so.
- Circles are semi-transparent with a white ring so overlaps stay readable.
