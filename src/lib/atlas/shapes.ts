import * as d3 from "d3-geo";
import { feature } from "topojson-client";
import { byFips, projection } from "@/lib/atlas/geo";

export type CountyShape = { fips: string; d: string };

type CountyFeature = {
  id?: string | number;
  geometry: object | null;
  bbox: [number, number, number, number];
};

const geoContains = (d3 as unknown as { geoContains: (feature: object, point: [number, number]) => boolean }).geoContains;

let shapes: CountyShape[] | null = null;
let features: CountyFeature[] | null = null;
let loading: Promise<void> | null = null;

export function ensureCountyShapes(): Promise<void> {
  if (shapes) return Promise.resolve();
  if (!loading) loading = load();
  return loading;
}

export function countyShapes(): CountyShape[] | null {
  return shapes;
}

export function countyAt(lon: number, lat: number): string | null {
  if (!features) return null;
  const point: [number, number] = [lon, lat];
  for (const item of features) {
    if (!item.geometry) continue;
    const [west, south, east, north] = item.bbox;
    if (lon < west || lon > east || lat < south || lat > north) continue;
    if (geoContains(item, point)) return String(item.id ?? "").padStart(5, "0");
  }
  return null;
}

async function load(): Promise<void> {
  const mod = (await import("@/data/counties-10m.json")) as {
    default: { objects: { counties: object } };
  };
  const collection = feature(mod.default, mod.default.objects.counties);
  const path = d3.geoPath(projection);
  const nextShapes: CountyShape[] = [];
  const nextFeatures: CountyFeature[] = [];
  for (const item of collection.features) {
    const fips = String(item.id ?? "").padStart(5, "0");
    if (!byFips.has(fips)) continue;
    const d = path(item as never);
    if (!d) continue;
    const [[west, south], [east, north]] = (
      d3 as unknown as { geoBounds: (feature: object) => [[number, number], [number, number]] }
    ).geoBounds(item as never);
    nextShapes.push({ fips, d });
    nextFeatures.push({ ...item, bbox: [west, south, east, north] });
  }
  shapes = nextShapes;
  features = nextFeatures;
}
