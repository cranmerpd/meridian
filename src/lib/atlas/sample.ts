import { projectPoint, placed } from "@/lib/atlas/geo";
import type { CountyLayer, Pin, PinLayer } from "@/lib/atlas/types";

function demand(lat: number, lon: number): number {
  const blobs: ReadonlyArray<readonly [number, number, number, number]> = [
    [33.75, -84.39, 1.2, 5.4],
    [32.78, -96.8, 1, 4.6],
    [35.25, -81.0, 0.78, 3.6],
    [36.16, -86.78, 0.7, 2.7],
    [30.45, -91.15, 0.55, 3],
    [32.37, -86.3, 0.5, 2.5],
    [41.6, -93.6, 0.5, 3.8],
    [39.77, -86.16, 0.42, 2.8],
    [35.47, -97.52, 0.4, 2.7],
    [37.54, -77.46, 0.46, 2.4],
    [40.0, -83.0, 0.3, 2.3],
    [33.5, -112.07, 0.18, 2.2],
    [34.05, -118.24, 0.2, 1.7],
  ];
  let value = 0.35;
  for (const [blat, blon, weight, spread] of blobs) {
    const dlat = lat - blat;
    const dlon = (lon - blon) * Math.cos((lat * Math.PI) / 180);
    value += weight * 150 * Math.exp(-(dlat * dlat + dlon * dlon) / (2 * spread * spread));
  }
  return Math.round(value);
}

export function sampleCountyLayer(): CountyLayer {
  const values: Record<string, number> = {};
  for (const county of placed) values[county.fips] = demand(county.lat, county.lon);
  return {
    id: "sample-demand",
    kind: "counties",
    name: "Sample · regional demand",
    visible: true,
    fileName: "sample",
    createdAt: 0,
    ramp: "tide",
    issues: [],
    values,
    matchedRows: placed.length,
    unmatchedRows: 0,
    rowCount: placed.length,
    agg: "sum",
    valueLabel: "Demand index",
    mode: "continuous",
    classes: 5,
  };
}

export function samplePinLayer(): PinLayer {
  const seeds: ReadonlyArray<readonly [string, number, number, number]> = [
    ["Atlanta desk", 33.749, -84.388, 86],
    ["Dallas desk", 32.776, -96.797, 74],
    ["Nashville desk", 36.162, -86.781, 41],
    ["Charlotte desk", 35.227, -80.843, 33],
    ["Richmond desk", 37.541, -77.436, 28],
    ["Des Moines desk", 41.586, -93.625, 22],
  ];
  const pins: Pin[] = [];
  for (const [label, lat, lon, value] of seeds) {
    const point = projectPoint(lon, lat);
    if (!point) continue;
    pins.push({
      id: `sample-${label}`,
      lat,
      lon,
      x: point[0],
      y: point[1],
      label,
      value,
    });
  }
  return {
    id: "sample-pins",
    kind: "pins",
    name: "Sample · desks",
    visible: true,
    fileName: "sample",
    createdAt: 0,
    ramp: "copper",
    issues: [],
    pins,
    skipped: 0,
    offMap: 0,
    valueLabel: "Accounts",
  };
}
