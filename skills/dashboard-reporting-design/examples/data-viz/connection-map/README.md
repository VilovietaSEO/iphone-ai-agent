# Connection Map

- **Function:** Geographic Relationships / Flow
- **Reader's question:** Which places are connected, and where do the strongest flows occur?
- **Template:** [index.html](index.html)
- **Reference:** https://datavizproject.com/data-type/connection-map/

Read [../README.md](../README.md) first for how every template is built, the color variables, the options (data table, key or legend, hover description), and the helper kit.

## Use it when

- Links between places: where customers travel from, delivery routes, transfers.
- One hub with many origins, or a few routes.

## Pick something else when

- Only the volumes matter: use the Horizontal Bar Chart of origins.
- Dense many-to-many networks.
- Places outside the lower 48 states.

## The data it takes

```js
const DATA = {
    measure: 'Guests',
    hub: { name: 'Austin venue', lon: -97.74, lat: 30.27 },
    origins: [
      { name: 'Houston', lon: -95.37, lat: 29.76, value: 96 },
      { name: 'Dallas', lon: -96.8, lat: 32.78, value: 88 },
      { name: 'San Antonio', lon: -98.49, lat: 29.42, value: 61 },
      { name: 'New Orleans', lon: -90.07, lat: 29.95, value: 27, label: 'right' },
      { name: 'Oklahoma City', lon: -97.52, lat: 35.47, value: 24 },
      { name: 'Chicago', lon: -87.63, lat: 41.88, value: 21, label: 'right' },
      { name: 'Los Angeles', lon: -118.24, lat: 34.05, value: 19, label: 'right' },
      { name: 'El Paso', lon: -106.49, lat: 31.76, value: 18 },
      { name: 'New York', lon: -74, lat: 40.71, value: 16, label: 'left' },
      { name: 'Denver', lon: -104.99, lat: 39.74, value: 15, label: 'left' },
      { name: 'Phoenix', lon: -112.07, lat: 33.45, value: 14 },
      { name: 'Atlanta', lon: -84.39, lat: 33.75, value: 12, label: 'right' },
    ],
  };
```

- `measure`: What line width counts.
- `hub`: `{ name, lon, lat }` for the destination.
- `origins`: `{ name, lon, lat, value, label }`. `label` is `'left'` or `'right'` for origins named on the map.

The example's title is "Most guests travel from other Texas cities, but some cross the country" and its subtitle is "Home city of guests at an Austin wedding venue, 2025. Line width shows the number of guests.". Write yours the same way: the title states the finding, the subtitle says how to read the chart.

## Make it

1. Lines curve from each origin to the hub; width grows with the value.
2. Label the far-away origins. Nearby ones sit under the hub and are read from the tooltip.
3. On narrow screens the origin labels are hidden and the hub label stays.

## Play jazz

- Direction is implied by the single hub. For two-way or multi-hub flows add small arrowheads and say what they mean.
- When most volume is local, the short thick lines near the hub are the story; say so in the title.
- Color routes by a second attribute (in-state against out-of-state) with a two-item legend.
- Crop the `viewBox` to a region when every origin is in one part of the country.

## Watch for

- Long thin lines draw the eye more than short thick ones. Keep the title honest about where the volume is.
- Check longitude signs (negative for the US).
- Do not plot origins with tiny counts if a point could identify a person.
