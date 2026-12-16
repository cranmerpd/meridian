import type { AtlasLayer, CountyLayer } from "@/lib/atlas/types";

export type Gap = "all" | "inside" | "outside";

export function coveredSet(layers: AtlasLayer[]): Set<string> {
  const set = new Set<string>();
  for (const layer of layers) {
    if (layer.kind !== "counties" || !layer.outline || !layer.visible) continue;
    for (const fips of Object.keys(layer.categories ?? {})) set.add(fips);
    for (const fips of Object.keys(layer.values)) set.add(fips);
  }
  return set;
}

export function visibleValues(layer: CountyLayer, covered: Set<string>, gap: Gap): Record<string, number> {
  if (gap === "all" || layer.outline || covered.size === 0) return layer.values;
  const next: Record<string, number> = {};
  for (const [fips, value] of Object.entries(layer.values)) {
    const inside = covered.has(fips);
    if (gap === "inside" ? inside : !inside) next[fips] = value;
  }
  return next;
}

export function marketName(layers: AtlasLayer[], fips: string): string | null {
  for (const layer of layers) {
    if (layer.kind !== "counties" || !layer.outline || !layer.visible) continue;
    const name = layer.categories?.[fips];
    if (name) return name;
  }
  return null;
}
