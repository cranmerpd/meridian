# Meridian

A county dot atlas for the continental United States. Each county is a dot with a little space around it, so a sheet of numbers still reads as the country.

Upload a `.csv` or `.xlsx`. County sheets paint the dots. Latitude and longitude become pins. Every upload is a layer you can hide and show again. Files stay in the browser. Nothing is sent to a server.

## Sheets

County color needs either:

- `state` and `county` (names, or `Harris County, TX` in one column), or
- a 5-digit `fips` / `geoid`

Plus a numeric column to sum, average, or take the max of. If there is no number column, the layer counts rows per county.

Pins need `latitude` and `longitude` in decimal degrees, and an optional label.

Templates are in the layer panel: **County template** and **Pin template**.

## Run locally

```bash
npm install
npm run dev
```

The dev server listens on port 8080.
