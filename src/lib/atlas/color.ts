import type { ClassMode, RampId } from "@/lib/atlas/types";

export const QUIET = "var(--color-quiet)";

export const RAMPS: Record<RampId, { name: string; stops: string[] }> = {
  tide: {
    name: "Tide",
    stops: ["#1f7a74", "#14615c", "#0e4844", "#0a302e", "#041614"],
  },
  ink: {
    name: "Ink",
    stops: ["#8a6840", "#6b4e2e", "#4a3520", "#2e2114", "#1a120c"],
  },
  copper: {
    name: "Copper",
    stops: ["#b85a28", "#8f4218", "#6a2e10", "#451c0a", "#241006"],
  },
  pine: {
    name: "Pine",
    stops: ["#3d7a32", "#2c5c24", "#1e4018", "#122810", "#081408"],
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
  mode: ClassMode,
  classes: number,
): string {
  if (value == null || Number.isNaN(value)) return QUIET;
  const stops = RAMPS[ramp].stops;
  if (scale.max === scale.min) return stops[Math.floor(stops.length / 2)]!;
  if (mode === "continuous") {
    return mixStops(stops, (value - scale.min) / (scale.max - scale.min));
  }
  let bin = 0;
  for (const edge of scale.breaks) {
    if (value > edge) bin += 1;
    else break;
  }
  const last = Math.max(1, classes - 1);
  return mixStops(stops, bin / last);
}

export function formatNum(value: number): string {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
}
