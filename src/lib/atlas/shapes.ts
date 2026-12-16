import * as d3 from "d3-geo";
import { feature, mesh } from "topojson-client";
import { byFips, projection } from "@/lib/atlas/geo";

export type CountyShape = { fips: string; d: string; bounds: [number, number, number, number] };
export type CountyBorders = { lines: string; coast: string; states: string };

type Geom = { id?: string | number };
type CountyFeature = {
  id?: string | number;
  geometry: object | null;
  bbox: [number, number, number, number];
};

const geoContains = (d3 as unknown as { geoContains: (feature: object, point: [number, number]) => boolean }).geoContains;

let shapes: CountyShape[] | null = null;
let borders: CountyBorders | null = null;
let features: CountyFeature[] | null = null;
let topo: { objects: { counties: { geometries: Geom[] } } } | null = null;
let subset: { type: "GeometryCollection"; geometries: Geom[] } | null = null;
let draw: ((object: object) => string | null) | null = null;
let loading: Promise<void> | null = null;

export function ensureCountyShapes(): Promise<void> {
  if (shapes && borders) return Promise.resolve();
  if (!loading) loading = load();
  return loading;
}

export function countyShapes(): CountyShape[] | null {
  return shapes;
}

export function countyBorders(): CountyBorders | null {
  return borders;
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

function fipsOf(geom: Geom | null | undefined): string | null {
  if (!geom || geom.id == null) return null;
  return String(geom.id).padStart(5, "0");
}

/** Outer edge of a territory. Shared borders between member counties are dropped. */
export function territoryOutline(member: (fips: string) => boolean): string {
  if (!topo || !subset || !draw) return "";
  const line = mesh(topo, subset, (a, b) => {
    const left = fipsOf(a);
    if (!left) return false;
    if (a === b) return member(left);
    const right = fipsOf(b);
    return member(left) !== (right ? member(right) : false);
  });
  return draw(line as never) ?? "";
}

function stateOf(geom: Geom | null | undefined): string | null {
  const fips = fipsOf(geom);
  return fips ? fips.slice(0, 2) : null;
}

async function load(): Promise<void> {
  const mod = (await import("@/data/counties-10m.json")) as {
    default: { objects: { counties: { geometries: Geom[] } } };
  };
  const kept = mod.default.objects.counties.geometries.filter((geom) => {
    const fips = geom.id == null ? "" : String(geom.id).padStart(5, "0");
    return byFips.has(fips);
  });
  const collection = feature(mod.default, { type: "GeometryCollection", geometries: kept });
  const path = d3.geoPath(projection);
  topo = mod.default;
  subset = { type: "GeometryCollection", geometries: kept };
  draw = (object) => path(object as never);
  const boundsOf = (d3 as unknown as { geoBounds: (feature: object) => [[number, number], [number, number]] }).geoBounds;
  const nextShapes: CountyShape[] = [];
  const nextFeatures: CountyFeature[] = [];
  for (const item of collection.features) {
    const fips = String(item.id ?? "").padStart(5, "0");
    const d = path(item as never);
    if (!d) continue;
    const [[x0, y0], [x1, y1]] = (
      path as unknown as { bounds: (feature: object) => [[number, number], [number, number]] }
    ).bounds(item as never);
    const [[west, south], [east, north]] = boundsOf(item as never);
    nextShapes.push({ fips, d, bounds: [x0, y0, x1, y1] });
    nextFeatures.push({ ...item, bbox: [west, south, east, north] });
  }
  const countyLines = mesh(mod.default, subset, (a, b) => a !== b && stateOf(a) === stateOf(b));
  const coastLines = mesh(mod.default, subset, (a, b) => a === b);
  const stateLines = mesh(mod.default, subset, (a, b) => a !== b && stateOf(a) !== stateOf(b));
  shapes = nextShapes;
  features = nextFeatures;
  borders = {
    lines: path(countyLines as never) ?? "",
    coast: path(coastLines as never) ?? "",
    states: path(stateLines as never) ?? "",
  };
}
