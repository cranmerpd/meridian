export type RampId = "tide" | "ink" | "copper" | "pine" | "steel" | "berry" | "violet" | "wine";

export type ClassMode = "continuous" | "quantile" | "equal";

export type Agg = "sum" | "avg" | "count" | "max";

export type County = {
  fips: string;
  name: string;
  state: string;
  lat: number;
  lon: number;
};

export type PlacedCounty = County & { x: number; y: number };

export type PinIcon = "church" | "store" | "pin" | "school" | "home" | "star" | "dot";

export type Pin = {
  id: string;
  lat: number;
  lon: number;
  x: number;
  y: number;
  label: string;
  value: number | null;
  note?: string;
};

type LayerBase = {
  id: string;
  name: string;
  visible: boolean;
  fileName: string;
  createdAt: number;
  ramp: RampId;
  issues: string[];
  opacity?: number;
};

export type CountyLayer = LayerBase & {
  kind: "counties";
  values: Record<string, number>;
  categories?: Record<string, string>;
  details?: Record<string, string>;
  colorBy?: "value" | "category";
  outline?: boolean;
  outlineColor?: string;
  /** Projected SVG path of the real boundary. County strokes are only a fallback. */
  outlinePath?: string;
  matchedRows: number;
  unmatchedRows: number;
  rowCount: number;
  agg: Agg;
  valueLabel: string;
  mode: ClassMode;
  classes: 5 | 7;
};

export type PinLayer = LayerBase & {
  kind: "pins";
  pins: Pin[];
  skipped: number;
  offMap: number;
  valueLabel: string;
  icon?: PinIcon;
  pinColor?: string;
};

export type AtlasLayer = CountyLayer | PinLayer;

export type TableSheet = {
  name: string;
  rows: Record<string, string>[];
};

export type DrawMode = "counties" | "pins" | "both";
