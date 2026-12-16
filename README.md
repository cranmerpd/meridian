# Meridian

A county dot atlas for the continental United States. Each county is a dot with a little space around it, so a sheet of numbers still reads as the country.

The local-market ZIP book and the 2026 retail tracker open with the map. Markets color the dots. Stores are pins on ZIP centers. Alaska, Hawaii, Puerto Rico, and the Virgin Islands are outside this map.

Upload another `.csv` or `.xlsx`. Every upload is a layer you can hide and show again. Files stay in the browser. Nothing is sent to a server.

## Sheets

County color needs one of:

- `state` and `county` (names, or `Harris County, TX` in one column)
- a 5-digit `fips` / `geoid`
- a `zip` / `zip code` column (rolled up to the county that ZIP sits in)

Plus an optional numeric column to sum, average, or take the max of. If there is no number column, the layer counts rows per county. A text column such as `Local Market` or `Banner` can color dots by name instead of by count.

Pins need `latitude` and `longitude` in decimal degrees, or a ZIP. Several rows in one ZIP are spread slightly so they do not stack.

Templates are in the layer panel: **County template** and **Pin template**.

ZIP centers come from GeoNames, used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Run locally

```bash
npm install
npm run dev
```

The dev server listens on port 8080.
