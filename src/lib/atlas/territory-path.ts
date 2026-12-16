import pathJson from "@/data/lms-territory-path.json";
import countyJson from "@/data/lms-territory-counties.json";
import { projection } from "@/lib/atlas/geo";
import type { Polygon, Ring } from "@/lib/atlas/wkt";

const TOLERANCE = 0.4;

function ringPath(ring: Ring): string {
  const pts: [number, number][] = [];
  for (const coord of ring) {
    const point = projection(coord);
    if (!point) continue;
    const last = pts[pts.length - 1];
    if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) < TOLERANCE) continue;
    pts.push(point);
  }
  if (pts.length < 3) return "";
  const first = pts[0]!;
  const end = pts[pts.length - 1]!;
  if (Math.hypot(first[0] - end[0], first[1] - end[1]) > 0.2) pts.push(first);
  return pts.map((p, index) => `${index === 0 ? "M" : "L"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("") + "Z";
}

/** SVG outline of the real territory polygons, with shared ZIP edges already gone. */
export function pathForPolygons(polygons: Polygon[]): string {
  let d = "";
  for (const polygon of polygons) {
    for (const ring of polygon.rings) d += ringPath(ring);
  }
  return d;
}

export function bundledTerritoryPath(id: string): string {
  if (id !== "lms-territories") return "";
  return (pathJson as { d: string }).d;
}

export function bundledTerritoryCategories(): Record<string, string> {
  return countyJson as Record<string, string>;
}
