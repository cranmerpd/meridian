import { geoAlbers, geoPath } from "d3-geo";
import countiesJson from "@/data/counties.json";
import statesJson from "@/data/states.json";
import type { County, PlacedCounty } from "@/lib/atlas/types";

export const MAP_W = 1000;
export const MAP_H = 620;

export const counties = countiesJson as County[];

type StateFeature = {
  type: "Feature";
  properties: { name: string; usps: string };
  geometry: unknown;
};

const states = statesJson as {
  type: "FeatureCollection";
  features: StateFeature[];
};

export const projection = geoAlbers().fitExtent(
  [
    [16, 14],
    [MAP_W - 16, MAP_H - 14],
  ],
  states as unknown,
);

const path = geoPath(projection);

export const statePaths = states.features
  .map((feature) => ({
    usps: feature.properties.usps,
    name: feature.properties.name,
    d: path(feature) ?? "",
  }))
  .filter((feature) => feature.d);

export const STATE_NAME: Record<string, string> = Object.fromEntries(
  statePaths.map((feature) => [feature.usps, feature.name]),
);

export const placed: PlacedCounty[] = counties.map((county) => {
  const point = projection([county.lon, county.lat]);
  if (!point) {
    return { ...county, x: -9999, y: -9999 };
  }
  return { ...county, x: point[0], y: point[1] };
});

export const byFips = new Map(placed.map((county) => [county.fips, county]));

const CELL = 18;
const grid = new Map<string, number[]>();
placed.forEach((county, index) => {
  const key = `${Math.floor(county.x / CELL)}:${Math.floor(county.y / CELL)}`;
  const bucket = grid.get(key);
  if (bucket) bucket.push(index);
  else grid.set(key, [index]);
});

function nearestDistances(): number[] {
  const dists: number[] = [];
  for (let index = 0; index < placed.length; index++) {
    const county = placed[index]!;
    const cx = Math.floor(county.x / CELL);
    const cy = Math.floor(county.y / CELL);
    let best = Infinity;
    for (let oy = -3; oy <= 3; oy++) {
      for (let ox = -3; ox <= 3; ox++) {
        const bucket = grid.get(`${cx + ox}:${cy + oy}`);
        if (!bucket) continue;
        for (const other of bucket) {
          if (other === index) continue;
          const neighbor = placed[other]!;
          const distance = Math.hypot(county.x - neighbor.x, county.y - neighbor.y);
          if (distance > 0 && distance < best) best = distance;
        }
      }
    }
    if (best < Infinity) dists.push(best);
  }
  dists.sort((a, b) => a - b);
  return dists;
}

const distances = nearestDistances();
const spacing = distances[Math.floor(distances.length * 0.22)] ?? 6;
/** Diameter sits under typical county spacing, so the field reads as dots, not a fill. */
export const BASE_RADIUS = spacing * 0.46;

export function nearestCounty(x: number, y: number, maxDist: number): PlacedCounty | null {
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  const reach = Math.max(1, Math.ceil(maxDist / CELL));
  let best: PlacedCounty | null = null;
  let bestDistance = maxDist;
  for (let oy = -reach; oy <= reach; oy++) {
    for (let ox = -reach; ox <= reach; ox++) {
      const bucket = grid.get(`${cx + ox}:${cy + oy}`);
      if (!bucket) continue;
      for (const index of bucket) {
        const county = placed[index]!;
        const distance = Math.hypot(county.x - x, county.y - y);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = county;
        }
      }
    }
  }
  return best;
}

export function unproject(x: number, y: number): [number, number] | null {
  const invert = (projection as unknown as { invert?: (xy: [number, number]) => [number, number] | null }).invert;
  const point = invert?.([x, y]);
  if (!point || Number.isNaN(point[0]) || Number.isNaN(point[1])) return null;
  return [point[0], point[1]];
}

export function projectPoint(lon: number, lat: number): [number, number] | null {
  const point = projection([lon, lat]);
  if (!point) return null;
  if (point[0] < -40 || point[0] > MAP_W + 40 || point[1] < -40 || point[1] > MAP_H + 40) {
    return null;
  }
  return [point[0], point[1]];
}

const labelBuckets = new Map<string, { name: string; sx: number; sy: number; n: number }>();
for (const county of placed) {
  const bucket = labelBuckets.get(county.state) ?? {
    name: STATE_NAME[county.state] ?? county.state,
    sx: 0,
    sy: 0,
    n: 0,
  };
  bucket.sx += county.x;
  bucket.sy += county.y;
  bucket.n += 1;
  labelBuckets.set(county.state, bucket);
}

export const stateLabels = [...labelBuckets.entries()].map(([usps, bucket]) => ({
  usps,
  name: bucket.name,
  x: bucket.sx / bucket.n,
  y: bucket.sy / bucket.n,
}));

export function clampView(view: { x: number; y: number; k: number }) {
  const k = Math.min(14, Math.max(1, view.k));
  if (k <= 1.001) return { x: 0, y: 0, k: 1 };
  const slackX = MAP_W * 0.08;
  const slackY = MAP_H * 0.08;
  const x = Math.min(slackX, Math.max(MAP_W - k * MAP_W - slackX, view.x));
  const y = Math.min(slackY, Math.max(MAP_H - k * MAP_H - slackY, view.y));
  return { x, y, k };
}

export function frameOn(x: number, y: number, k = 3.4) {
  return clampView({
    k,
    x: MAP_W / 2 - k * x,
    y: MAP_H / 2 - k * y,
  });
}
