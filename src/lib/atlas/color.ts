import type { ClassMode, RampId } from "@/lib/atlas/types";

export const QUIET = "var(--color-quiet)";

export const RAMPS: Record<RampId, { name: string; stops: string[] }> = {
  tide: {
    name: "Tide",
    stops: ["#5eead4", "#14b8a6", "#0f766e", "#115e59", "#042f2e"],
  },
  ink: {
    name: "Ink",
    stops: ["#f6d48a", "#e09a2b", "#b45309", "#7c3f12", "#431407"],
  },
  copper: {
    name: "Copper",
    stops: ["#fdba74", "#f97316", "#c2410c", "#9a3412", "#431407"],
  },
  pine: {
    name: "Pine",
    stops: ["#86efac", "#22c55e", "#15803d", "#166534", "#052e16"],
  },
  steel: {
    name: "Steel",
    stops: ["#93c5fd", "#3b82f6", "#1d4ed8", "#1e3a8a", "#172554"],
  },
  berry: {
    name: "Berry",
    stops: ["#f9a8d4", "#ec4899", "#be185d", "#9d174d", "#500724"],
  },
  violet: {
    name: "Violet",
    stops: ["#c4b5fd", "#8b5cf6", "#6d28d9", "#4c1d95", "#2e1065"],
  },
  wine: {
    name: "Wine",
    stops: ["#fca5a5", "#ef4444", "#b91c1c", "#7f1d1d", "#450a0a"],
  },
};

export const RAMP_IDS = Object.keys(RAMPS) as RampId[];

export const PIN_COLORS = [
  "#0e6b68",
  "#c56a34",
  "#2f5e9e",
  "#a33b4a",
  "#6b3f73",
  "#2a6234",
  "#1c1915",
  "#b8860b",
];

export function layerColor(name: string, chosen?: string): string {
  if (chosen) return chosen;
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) hash = (hash * 33 + name.charCodeAt(index)) >>> 0;
  return PIN_COLORS[hash % PIN_COLORS.length]!;
}

export const CATEGORY_COLORS = [
  "#0e6b68",
  "#c56a34",
  "#2f5e9e",
  "#6b3f73",
  "#2a6234",
  "#a33b4a",
  "#8d7044",
  "#1f6f8a",
  "#5c4a8a",
  "#8a4b2f",
  "#3d6b58",
  "#6e4a3a",
];

export function categoryPalette(labels: Iterable<string>): Map<string, string> {
  const unique = [...new Set(labels)].filter(Boolean).sort((a, b) => a.localeCompare(b));
  const map = new Map<string, string>();
  unique.forEach((label, index) => {
    map.set(label, CATEGORY_COLORS[index % CATEGORY_COLORS.length]!);
  });
  return map;
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.slice(1);
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function channel(n: number) {
  return Math.round(n).toString(16).padStart(2, "0");
}

export function mixStops(stops: string[], t: number): string {
  const clamped = Math.min(1, Math.max(0, t));
  if (stops.length === 1) return stops[0]!;
  const scaled = clamped * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(scaled));
  const fraction = scaled - index;
  const a = hexToRgb(stops[index]!);
  const b = hexToRgb(stops[index + 1]!);
  return `#${channel(a[0] + (b[0] - a[0]) * fraction)}${channel(a[1] + (b[1] - a[1]) * fraction)}${channel(a[2] + (b[2] - a[2]) * fraction)}`;
}

export type Scale = {
  min: number;
  max: number;
  breaks: number[];
};

export function buildScale(values: number[], mode: ClassMode, classes: number): Scale {
  if (values.length === 0) return { min: 0, max: 0, breaks: [] };
  const sorted = [...values].sort((a, b) => a - b);
  const min = sorted[0]!;
  const max = sorted[sorted.length - 1]!;
  if (mode === "continuous" || min === max) return { min, max, breaks: [] };
  const breaks: number[] = [];
  if (mode === "equal") {
    for (let step = 1; step < classes; step++) {
      breaks.push(min + ((max - min) * step) / classes);
    }
    return { min, max, breaks };
  }
  for (let step = 1; step < classes; step++) {
    const index = Math.min(sorted.length - 1, Math.floor((sorted.length * step) / classes));
    breaks.push(sorted[index]!);
  }
  return { min, max, breaks };
}

export function colorFor(
  value: number | undefined,
  scale: Scale,
  ramp: RampId,
  _mode: ClassMode,
  _classes: number,
): string {
  if (value == null || Number.isNaN(value)) return QUIET;
  const stops = RAMPS[ramp].stops;
  if (scale.max === scale.min) return stops[Math.min(2, stops.length - 1)]!;
  const raw = (value - scale.min) / (scale.max - scale.min);
  const eased = 0.55 + 0.45 * Math.sqrt(Math.min(1, Math.max(0, raw)));
  return mixStops(stops, eased);
}

export function mixWeighted(parts: { hex: string; weight: number }[]): string {
  let red = 0;
  let green = 0;
  let blue = 0;
  let weight = 0;
  let remain = 1;
  for (const part of parts) {
    const share = Math.min(1, Math.max(0, part.weight));
    if (share <= 0) continue;
    const [r, g, b] = hexToRgb(part.hex);
    red += r * share;
    green += g * share;
    blue += b * share;
    weight += share;
    remain *= 1 - share;
  }
  if (weight <= 0) return "transparent";
  const alpha = Math.round((1 - remain) * 255);
  return `#${channel(red / weight)}${channel(green / weight)}${channel(blue / weight)}${channel(alpha)}`;
}

export function formatNum(value: number): string {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
}
