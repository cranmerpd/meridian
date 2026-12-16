import { byFips, placed, projectPoint, STATE_NAME } from "@/lib/atlas/geo";
import { parseNumber } from "@/lib/atlas/parse";
import { lookupZip, zip5 } from "@/lib/atlas/zips";
import type {
  Agg,
  AtlasLayer,
  ClassMode,
  CountyLayer,
  DrawMode,
  Pin,
  PinLayer,
  PlacedCounty,
  RampId,
} from "@/lib/atlas/types";

const STATE_BY_NAME: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  "district of columbia": "DC",
  "washington dc": "DC",
  "washington d c": "DC",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
};

const USPS = new Set(Object.values(STATE_BY_NAME));
const STATE_FIPS: Record<string, string> = {};
for (const county of placed) {
  STATE_FIPS[county.state] = county.fips.slice(0, 2);
}

export function normalizeState(raw: string): string | null {
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ");
  if (!text) return null;
  if (text.length === 2 && USPS.has(text.toUpperCase())) return text.toUpperCase();
  return STATE_BY_NAME[text] ?? null;
}

export function normCounty(raw: string): string {
  let text = raw.normalize("NFD").replace(/\p{Diacritic}/gu, "");
  text = text.toLowerCase().replace(/\./g, "").replace(/'/g, "");
  text = text.replace(/\bsaint\b/g, "st");
  text = text.replace(
    /\b(county|parish|borough|census area|municipality|city and borough|municipio|city)\b/g,
    " ",
  );
  return text.replace(/[^a-z0-9]+/g, "");
}

const buckets = new Map<string, PlacedCounty[]>();
for (const county of placed) {
  const key = `${county.state}|${normCounty(county.name)}`;
  const list = buckets.get(key);
  if (list) list.push(county);
  else buckets.set(key, [county]);
}

function pickCandidate(list: PlacedCounty[], raw: string): PlacedCounty | "ambiguous" | null {
  if (list.length === 0) return null;
  if (list.length === 1) return list[0]!;
  const wantsCity = /\bcity\b/i.test(raw);
  const wantsCounty = /\b(county|parish|borough)\b/i.test(raw);
  if (wantsCity) {
    const cities = list.filter((county) => /\bcity\b/i.test(county.name));
    if (cities.length === 1) return cities[0]!;
  }
  if (wantsCounty) {
    const counties = list.filter((county) => /\b(county|parish|borough)\b/i.test(county.name));
    if (counties.length === 1) return counties[0]!;
  }
  const counties = list.filter((county) => /\b(county|parish|borough)\b/i.test(county.name));
  if (!wantsCity && counties.length === 1) return counties[0]!;
  return "ambiguous";
}

export function matchCounty(
  fipsRaw: string,
  countyRaw: string,
  stateRaw: string,
): PlacedCounty | "ambiguous" | null {
  const fipsDigits = fipsRaw.replace(/\D/g, "");
  if (fipsDigits) {
    if (fipsDigits.length >= 4) {
      const fips = fipsDigits.padStart(5, "0").slice(-5);
      return byFips.get(fips) ?? null;
    }
    const state = normalizeState(stateRaw);
    if (state && STATE_FIPS[state]) {
      const fips = `${STATE_FIPS[state]}${fipsDigits.padStart(3, "0")}`;
      return byFips.get(fips) ?? null;
    }
  }

  let countyName = countyRaw.trim();
  let state = normalizeState(stateRaw);
  if (!state && countyName.includes(",")) {
    const [left, right] = countyName.split(",").map((part) => part.trim());
    const rightState = normalizeState(right ?? "");
    const leftState = normalizeState(left ?? "");
    if (rightState && left) {
      countyName = left;
      state = rightState;
    } else if (leftState && right) {
      countyName = right;
      state = leftState;
    }
  }
  if (!state || !countyName) return null;
  const list = buckets.get(`${state}|${normCounty(countyName)}`) ?? [];
  return pickCandidate(list, countyRaw);
}

function headerKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[_./#-]+/g, " ")
    .replace(/\s+/g, " ");
}

function findHeader(
  columns: string[],
  test: (key: string) => boolean,
): string {
  return columns.find((column) => test(headerKey(column))) ?? "";
}

function numericRatio(rows: Record<string, string>[], column: string): number {
  let seen = 0;
  let hits = 0;
  for (const row of rows.slice(0, 300)) {
    const raw = row[column];
    if (!raw) continue;
    seen += 1;
    if (parseNumber(raw) != null) hits += 1;
  }
  if (seen < 2) return 0;
  return hits / seen;
}

export type ColumnGuess = {
  fipsCol: string;
  countyCol: string;
  stateCol: string;
  zipCol: string;
  categoryCol: string;
  leaderCol: string;
  valueCol: string;
  latCol: string;
  lonCol: string;
  labelCol: string;
  pinValueCol: string;
  mode: DrawMode;
};

const VALUE_HINT =
  /sale|revenue|amount|total|value|customer|account|qty|quantity|spend|order|score|demand|population|count|church|volume|units/;

function valueRank(column: string): number {
  const key = headerKey(column);
  let rank = VALUE_HINT.test(key) ? 10 : 0;
  if (/\bcy\b/.test(key)) rank += 8;
  if (/\bly\b/.test(key)) rank -= 6;
  if (/var|percent|%/.test(key)) rank -= 8;
  if (/ytd/.test(key)) rank += 2;
  return rank;
}

export function guessColumns(columns: string[], rows: Record<string, string>[]): ColumnGuess {
  const fipsCol = findHeader(columns, (key) =>
    /^(fips|geoid|geo id|county fips|county code|countyfips|fips code)$/.test(key),
  );
  const countyCol = findHeader(
    columns,
    (key) =>
      key !== headerKey(fipsCol) &&
      (/^(county|county name|parish|borough|jurisdiction|county parish)$/.test(key) ||
        key.includes("county name")),
  );
  const stateCol = findHeader(columns, (key) =>
    /^(state|state name|state abbr|state code|usps|st)$/.test(key),
  );
  const latCol = findHeader(columns, (key) => /^(lat|latitude|y)$/.test(key));
  const lonCol = findHeader(columns, (key) => /^(lon|lng|long|longitude|x)$/.test(key));
  const zipCol = findHeader(columns, (key) => /^(zip|zip code|zipcode|postal|postal code|postcode)$/.test(key));
  const categoryCol = findHeader(columns, (key) => {
    if (
      !/^(local market|market|territory|sales territory|category|group|banner|brand|grandparent name)$/.test(
        key,
      )
    ) {
      return false;
    }
    return numericRatio(rows, columns.find((column) => headerKey(column) === key) ?? "") < 0.5;
  });
  const leaderCol = findHeader(columns, (key) => /^(local leader|leader|rep|owner)$/.test(key));
  const reserved = new Set(
    [fipsCol, countyCol, stateCol, latCol, lonCol, zipCol, categoryCol, leaderCol].filter(Boolean).map(headerKey),
  );
  const labelCol =
    findHeader(columns, (key) => /^(customer name|account name|shipto name|header name)$/.test(key)) ||
    findHeader(
      columns,
      (key) =>
        !reserved.has(key) &&
        /^(name|label|customer|account|site|location|office|city|store|gm name)$/.test(key),
    ) ||
    categoryCol ||
    countyCol;

  const numeric = columns.filter((column) => {
    const key = headerKey(column);
    if (reserved.has(key)) return false;
    if (/zip|postal|phone|fips/.test(key)) return false;
    return numericRatio(rows, column) >= 0.65;
  });
  numeric.sort((a, b) => valueRank(b) - valueRank(a));
  const valueCol = numeric[0] ?? "";
  const pinValueCol = valueCol;
  const canCounties = Boolean(fipsCol || countyCol || zipCol);
  const canPins = Boolean((latCol && lonCol) || zipCol);
  const placeCol = findHeader(columns, (key) => /^(store|store number|address)$/.test(key));
  const mode: DrawMode =
    latCol && lonCol && (fipsCol || countyCol || zipCol)
      ? "both"
      : placeCol && zipCol
        ? "both"
        : canPins && !canCounties
          ? "pins"
          : canCounties && canPins && !fipsCol && !countyCol && !placeCol
            ? "counties"
            : canCounties
              ? "counties"
              : "pins";
  return {
    fipsCol,
    countyCol,
    stateCol,
    zipCol,
    categoryCol,
    leaderCol,
    valueCol,
    latCol,
    lonCol,
    labelCol,
    pinValueCol,
    mode,
  };
}

export type JoinDraft = {
  name: string;
  fileName: string;
  mode: DrawMode;
  fipsCol: string;
  countyCol: string;
  stateCol: string;
  zipCol: string;
  categoryCol: string;
  leaderCol: string;
  valueCol: string;
  agg: Agg;
  latCol: string;
  lonCol: string;
  labelCol: string;
  pinValueCol: string;
  ramp: RampId;
  pinRamp: RampId;
  classMode: ClassMode;
  classes: 5 | 7;
};

type Acc = { sum: number; max: number; n: number; valued: number };

function locateRow(
  draft: JoinDraft,
  row: Record<string, string>,
): PlacedCounty | "ambiguous" | null {
  if (draft.fipsCol || draft.countyCol) {
    const hit = matchCounty(
      draft.fipsCol ? (row[draft.fipsCol] ?? "") : "",
      draft.countyCol ? (row[draft.countyCol] ?? "") : "",
      draft.stateCol ? (row[draft.stateCol] ?? "") : "",
    );
    if (hit) return hit;
  }
  if (!draft.zipCol) return null;
  const zip = zip5(row[draft.zipCol] ?? "");
  if (!zip) return null;
  const found = lookupZip(zip);
  if (!found) return null;
  return byFips.get(found.fips) ?? null;
}

function rowLabel(draft: JoinDraft, row: Record<string, string>): string {
  const named = draft.labelCol ? (row[draft.labelCol] ?? "").trim() : "";
  if (named) return named;
  const zip = draft.zipCol ? zip5(row[draft.zipCol] ?? "") : null;
  const place = [row[draft.countyCol], row[draft.stateCol]].filter(Boolean).join(", ");
  return place || zip || "Pin";
}

function countNoun(rows: Record<string, string>[]): string {
  const keys = Object.keys(rows[0] ?? {}).map((column) => headerKey(column));
  if (keys.some((key) => key.includes("customer"))) return "Customers";
  if (keys.some((key) => key.includes("store"))) return "Stores";
  return "Rows";
}

function finish(acc: Acc, agg: Agg): number {
  if (agg === "count") return acc.n;
  if (agg === "avg") return acc.valued ? acc.sum / acc.valued : 0;
  if (agg === "max") return acc.max;
  return acc.sum;
}

export function buildLayers(
  draft: JoinDraft,
  rows: Record<string, string>[],
): { layers: AtlasLayer[]; error: string | null } {
  const layers: AtlasLayer[] = [];
  const stamp = Date.now();
  const wantCounties = draft.mode === "counties" || draft.mode === "both";
  const wantPins = draft.mode === "pins" || draft.mode === "both";

  if (wantCounties) {
    if (!draft.fipsCol && !draft.countyCol && !draft.zipCol) {
      return { layers: [], error: "Pick a county, FIPS, or ZIP column." };
    }
    const grouped = new Map<string, Acc>();
    const cats = new Map<string, Map<string, { n: number; leaders: Set<string> }>>();
    const issues: string[] = [];
    let unmatched = 0;
    let matched = 0;
    let ambiguous = 0;
    for (const row of rows) {
      const hit = locateRow(draft, row);
      if (hit === "ambiguous") {
        ambiguous += 1;
        unmatched += 1;
        if (issues.length < 8) {
          const label = `${row[draft.countyCol] ?? ""}, ${row[draft.stateCol] ?? ""}`.replace(
            /^,\s*|,\s*$/g,
            "",
          );
          issues.push(`${label || "A row"} matches both a city and a county. Add “city” or “county”.`);
        }
        continue;
      }
      if (!hit) {
        unmatched += 1;
        if (issues.length < 8) {
          const zip = draft.zipCol ? zip5(row[draft.zipCol] ?? "") : null;
          const label = [row[draft.countyCol], row[draft.stateCol], row[draft.fipsCol], zip]
            .filter(Boolean)
            .join(", ");
          if (label) issues.push(`No match for ${label}`);
        }
        continue;
      }
      const value = draft.valueCol ? parseNumber(row[draft.valueCol] ?? "") : null;
      if (draft.agg !== "count" && value == null) {
        unmatched += 1;
        continue;
      }
      matched += 1;
      const acc = grouped.get(hit.fips) ?? { sum: 0, max: Number.NEGATIVE_INFINITY, n: 0, valued: 0 };
      acc.n += 1;
      if (value != null) {
        acc.sum += value;
        acc.valued += 1;
        acc.max = Math.max(acc.max, value);
      }
      grouped.set(hit.fips, acc);
      const category = draft.categoryCol ? (row[draft.categoryCol] ?? "").trim() : "";
      if (category && !/^(grand total|\(blank\))$/i.test(category)) {
        const bucket = cats.get(hit.fips) ?? new Map();
        const slot = bucket.get(category) ?? { n: 0, leaders: new Set<string>() };
        slot.n += 1;
        const leader = draft.leaderCol ? (row[draft.leaderCol] ?? "").trim() : "";
        if (leader && !leader.includes("@")) slot.leaders.add(leader);
        bucket.set(category, slot);
        cats.set(hit.fips, bucket);
      }
    }
    if (grouped.size === 0) {
      return {
        layers: [],
        error: "No continental counties matched. Check the ZIP, state, and county columns, or use a 5-digit FIPS code.",
      };
    }
    const values: Record<string, number> = {};
    for (const [fips, acc] of grouped) values[fips] = finish(acc, draft.agg);
    const categories: Record<string, string> = {};
    const details: Record<string, string> = {};
    if (cats.size > 0) {
      for (const [fips, bucket] of cats) {
        const ranked = [...bucket.entries()].sort((a, b) => b[1].n - a[1].n);
        const top = ranked[0];
        if (!top) continue;
        categories[fips] = top[0];
        details[fips] = ranked
          .slice(0, 3)
          .map(([label, slot]) => {
            const who = [...slot.leaders].slice(0, 2).join(", ");
            return who ? `${label} · ${who} (${slot.n})` : `${label} (${slot.n})`;
          })
          .join(" · ");
      }
    }
    if (ambiguous > 0 && !issues.some((issue) => issue.includes("city and a county"))) {
      issues.unshift(`${ambiguous} rows were ambiguous.`);
    }
    const layer: CountyLayer = {
      id: crypto.randomUUID(),
      kind: "counties",
      name: draft.name,
      visible: true,
      fileName: draft.fileName,
      createdAt: stamp,
      ramp: draft.ramp,
      issues,
      values,
      categories: Object.keys(categories).length > 0 ? categories : undefined,
      details: Object.keys(details).length > 0 ? details : undefined,
      colorBy:
        draft.valueCol && /sale|revenue|spend|amount/.test(headerKey(draft.valueCol))
          ? "value"
          : new Set(Object.values(categories)).size >= 3
            ? "category"
            : "value",
      matchedRows: matched,
      unmatchedRows: unmatched,
      rowCount: rows.length,
      agg: draft.agg,
      valueLabel:
        draft.agg === "count" || !draft.valueCol
          ? countNoun(rows)
          : draft.valueCol,
      mode: draft.classMode,
      classes: draft.classes,
    };
    layers.push(layer);
  }

  if (wantPins) {
    const zipPins = Boolean(draft.zipCol) && !(draft.latCol && draft.lonCol);
    if ((!draft.latCol || !draft.lonCol) && !draft.zipCol) {
      if (layers.length === 0) {
        return { layers: [], error: "Pick latitude and longitude, or a ZIP column, for pins." };
      }
    } else {
      const pins: Pin[] = [];
      let skipped = 0;
      let offMap = 0;
      const zipTotals = new Map<string, number>();
      if (zipPins) {
        for (const row of rows) {
          const zip = zip5(row[draft.zipCol] ?? "");
          if (zip) zipTotals.set(zip, (zipTotals.get(zip) ?? 0) + 1);
        }
      }
      const zipUsed = new Map<string, number>();
      for (const row of rows) {
        let lat = draft.latCol ? parseNumber(row[draft.latCol] ?? "") : null;
        let lon = draft.lonCol ? parseNumber(row[draft.lonCol] ?? "") : null;
        if ((lat == null || lon == null) && draft.zipCol) {
          const zip = zip5(row[draft.zipCol] ?? "");
          const found = zip ? lookupZip(zip) : null;
          if (found) {
            const total = zipTotals.get(zip!) ?? 1;
            const index = zipUsed.get(zip!) ?? 0;
            zipUsed.set(zip!, index + 1);
            if (total > 1) {
              const angle = (index / total) * Math.PI * 2;
              lon = found.lon + Math.cos(angle) * 0.045;
              lat = found.lat + Math.sin(angle) * 0.045;
            } else {
              lat = found.lat;
              lon = found.lon;
            }
          }
        }
        if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          skipped += 1;
          continue;
        }
        const point = projectPoint(lon, lat);
        if (!point) {
          offMap += 1;
          continue;
        }
        const value = draft.pinValueCol ? parseNumber(row[draft.pinValueCol] ?? "") : null;
        pins.push({
          id: crypto.randomUUID(),
          lat,
          lon,
          x: point[0],
          y: point[1],
          label: rowLabel(draft, row),
          value,
        });
      }
      if (pins.length === 0 && layers.length === 0) {
        return {
          layers: [],
          error: "No pins landed on the continental map. Use decimal degrees, or a ZIP in the lower 48.",
        };
      }
      if (pins.length > 0) {
        const issues: string[] = [];
        if (offMap > 0) issues.push(`${offMap} pins sit outside the lower 48 and were left off.`);
        if (skipped > 0) issues.push(`${skipped} rows had no usable coordinates.`);
        const layer: PinLayer = {
          id: crypto.randomUUID(),
          kind: "pins",
          name: draft.mode === "both" ? `${draft.name} · pins` : draft.name,
          visible: true,
          fileName: draft.fileName,
          createdAt: stamp,
          ramp: draft.pinRamp,
          issues,
          pins,
          skipped,
          offMap,
          valueLabel: draft.pinValueCol || "Pin",
        };
        layers.push(layer);
      }
    }
  }

  if (layers.length === 0) return { layers: [], error: "Nothing in that sheet could be mapped." };
  return { layers, error: null };
}

export function countyLabel(county: PlacedCounty): string {
  const state = STATE_NAME[county.state] ?? county.state;
  return `${county.name}, ${state}`;
}
