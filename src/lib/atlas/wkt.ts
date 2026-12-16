export type Ring = [number, number][];

export type Polygon = {
  rings: Ring[];
  bbox: [number, number, number, number];
};

export function parseWktPolygons(wkt: string): Polygon[] {
  const polygons: Polygon[] = [];
  const upper = wkt.toUpperCase();
  let index = 0;
  while (index < wkt.length) {
    const found = upper.indexOf("POLYGON", index);
    if (found < 0) break;
    index = found + "POLYGON".length;
    while (index < wkt.length && wkt[index] !== "(") index += 1;
    if (wkt[index] !== "(") break;
    const parsed = readPolygon(wkt, index);
    index = parsed.next;
    if (parsed.rings.length > 0) polygons.push(toPolygon(parsed.rings));
  }
  return polygons;
}

function readPolygon(wkt: string, open: number): { rings: Ring[]; next: number } {
  const rings: Ring[] = [];
  let index = open + 1;
  while (index < wkt.length) {
    while (index < wkt.length && /\s/.test(wkt[index]!)) index += 1;
    if (wkt[index] === "(") {
      const ring = readRing(wkt, index);
      index = ring.next;
      if (ring.points.length > 2) rings.push(ring.points);
      continue;
    }
    if (wkt[index] === ")") return { rings, next: index + 1 };
    index += 1;
  }
  return { rings, next: index };
}

function readRing(wkt: string, open: number): { points: Ring; next: number } {
  const points: Ring = [];
  let index = open + 1;
  let number = "";
  const flush = () => {
    if (!number) return;
    const value = Number(number);
    number = "";
    if (Number.isFinite(value)) pending.push(value);
  };
  const pending: number[] = [];
  while (index < wkt.length) {
    const char = wkt[index]!;
    if (char === ")") {
      flush();
      if (pending.length >= 2) points.push([pending[pending.length - 2]!, pending[pending.length - 1]!]);
      return { points, next: index + 1 };
    }
    if (char === "," || /\s/.test(char)) {
      flush();
      if (char === "," && pending.length >= 2) {
        points.push([pending[0]!, pending[1]!]);
        pending.length = 0;
      }
      index += 1;
      continue;
    }
    number += char;
    index += 1;
  }
  return { points, next: index };
}

function toPolygon(rings: Ring[]): Polygon {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of rings[0] ?? []) {
    if (lon < minLon) minLon = lon;
    if (lat < minLat) minLat = lat;
    if (lon > maxLon) maxLon = lon;
    if (lat > maxLat) maxLat = lat;
  }
  return { rings, bbox: [minLon, minLat, maxLon, maxLat] };
}

function ringContains(ring: Ring, lon: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    const crosses = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

export function polygonContains(polygon: Polygon, lon: number, lat: number): boolean {
  const [minLon, minLat, maxLon, maxLat] = polygon.bbox;
  if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) return false;
  if (!ringContains(polygon.rings[0]!, lon, lat)) return false;
  for (let index = 1; index < polygon.rings.length; index += 1) {
    if (ringContains(polygon.rings[index]!, lon, lat)) return false;
  }
  return true;
}
