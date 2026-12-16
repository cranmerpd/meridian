import { layerColor } from "@/lib/atlas/color";
import { stageRoster, type AccountLine } from "@/lib/atlas/roster";
import { byFips, placed, projectPoint, STATE_NAME } from "@/lib/atlas/geo";
import { parseNumber } from "@/lib/atlas/parse";
import { lookupZip, zip5 } from "@/lib/atlas/zips";
import { parseWktPolygons, polygonContains } from "@/lib/atlas/wkt";
import { pathForPolygons } from "@/lib/atlas/territory-path";
import type {
  Agg,
  AtlasLayer,
  ClassMode,
  CountyLayer,
  DrawMode,
  Pin,
  PinIcon,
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
  const placeCol = findHeader(columns, (key) => /^(store|store number|store #)$/.test(key));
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
  idCol: string;
  orderCol: string;
  activeOnly: boolean;
  geometryCol: string;
  nameCol: string;
  outline: boolean;
  ramp: RampId;
  pinRamp: RampId;
  classMode: ClassMode;
  classes: 5 | 7;
};

export type BuildOptions = {
  places?: Record<string, string>;
};

export function guessGeometryColumn(columns: string[], rows: Record<string, string>[]): string {
  const named = findHeader(
    columns,
    (key) => key === "wkt" || key === "geometry" || key === "geom" || key.includes("kml"),
  );
  if (named) return named;
  for (const column of columns) {
    const sample = rows[0]?.[column] ?? "";
    if (/POLYGON|GEOMETRYCOLLECTION|MULTIPOLYGON/i.test(sample.slice(0, 120))) return column;
  }
  return "";
}

export function guessNameColumn(columns: string[]): string {
  return findHeader(columns, (key) => /^(name|market|territory|local market|region)$/.test(key));
}

export function guessIdColumn(columns: string[]): string {
  return findHeader(columns, (key) => /^(customer id|account id|acct id|cust id)$/.test(key));
}

export function guessOrderColumn(columns: string[]): string {
  return findHeader(columns, (key) => /last order|last purchase/.test(key));
}

export function guessSalesColumn(columns: string[]): string {
  const matches = columns.filter((column) => {
    const key = headerKey(column);
    return /sale|revenue/.test(key) && !/var|percent|%/.test(key);
  });
  matches.sort((a, b) => salesRank(headerKey(b)) - salesRank(headerKey(a)));
  return matches[0] ?? "";
}

function salesRank(key: string): number {
  let rank = 0;
  if (/ytd/.test(key)) rank += 4;
  if (/\bcy\b|current/.test(key)) rank += 3;
  if (/\bly\b|prior|last year/.test(key)) rank -= 2;
  return rank;
}

export function accountId(raw: string): string {
  const digits = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  return digits;
}

export function anchorTime(rows: Record<string, string>[], orderCol: string): number {
  let max = 0;
  for (const row of rows) {
    const time = Date.parse(row[orderCol] ?? "");
    if (Number.isFinite(time) && time > max) max = time;
  }
  return max || Date.now();
}

export function boughtRecently(raw: string, anchor: number): boolean {
  const time = Date.parse(raw);
  if (!Number.isFinite(time)) return false;
  if (new Date(time).getUTCFullYear() < 2002) return false;
  const year = 366 * 24 * 60 * 60 * 1000;
  return time <= anchor + 24 * 60 * 60 * 1000 && anchor - time <= year;
}

type Acc = { sum: number; max: number; n: number; valued: number };

function rowZip(draft: JoinDraft, row: Record<string, string>): string | null {
  const direct = draft.zipCol ? zip5(row[draft.zipCol] ?? "") : null;
  if (direct) return direct;
  for (const [key, value] of Object.entries(row)) {
    const header = headerKey(key);
    if (!/zip|postal/.test(header)) continue;
    const zip = zip5(value);
    if (zip) return zip;
  }
  for (const [key, value] of Object.entries(row)) {
    if (!/address/.test(headerKey(key))) continue;
    const match = String(value).match(/\b(\d{5})(?:-\d{4})?\b/);
    if (match) return zip5(match[1] ?? "");
  }
  return null;
}

function locateRow(
  draft: JoinDraft,
  row: Record<string, string>,
  places?: Record<string, string>,
): PlacedCounty | "ambiguous" | null {
  if (draft.fipsCol || draft.countyCol) {
    const hit = matchCounty(
      draft.fipsCol ? (row[draft.fipsCol] ?? "") : "",
      draft.countyCol ? (row[draft.countyCol] ?? "") : "",
      draft.stateCol ? (row[draft.stateCol] ?? "") : "",
    );
    if (hit) return hit;
  }
  const zip = rowZip(draft, row);
  if (zip) {
    const found = lookupZip(zip);
    const placed = found ? byFips.get(found.fips) : null;
    if (placed) return placed;
  }
  if (draft.idCol && places) {
    const fips = places[accountId(row[draft.idCol] ?? "")];
    if (fips) return byFips.get(fips) ?? null;
  }
  return null;
}

function cityOf(row: Record<string, string>): string {
  for (const [key, value] of Object.entries(row)) {
    if (headerKey(key) === "city") return value.trim();
  }
  return "";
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
  if (keys.some((key) => /\buser\b/.test(key))) return "Users";
  if (keys.some((key) => key.includes("customer"))) return "Customers";
  if (keys.some((key) => key.includes("store"))) return "Stores";
  return "Rows";
}

function coverCounties(
  draft: JoinDraft,
  rows: Record<string, string>[],
): { layers: AtlasLayer[]; error: string | null; learned: Record<string, string> } {
  const categories: Record<string, string> = {};
  const values: Record<string, number> = {};
  const paths: string[] = [];
  let empty = 0;
  for (const row of rows) {
    const name = (row[draft.nameCol] || row[draft.labelCol] || "").trim();
    const wkt = row[draft.geometryCol] ?? "";
    if (!name || !wkt) {
      empty += 1;
      continue;
    }
    const polygons = parseWktPolygons(wkt);
    if (polygons.length === 0) {
      empty += 1;
      continue;
    }
    const drawn = pathForPolygons(polygons);
    if (drawn) paths.push(drawn);
    let hits = 0;
    for (const county of placed) {
      if (categories[county.fips]) continue;
      for (const polygon of polygons) {
        if (!polygonContains(polygon, county.lon, county.lat)) continue;
        categories[county.fips] = name;
        values[county.fips] = 1;
        hits += 1;
        break;
      }
    }
    if (hits === 0) empty += 1;
  }
  if (Object.keys(categories).length === 0) {
    return {
      layers: [],
      learned: {},
      error: "None of those boundaries crossed a continental county.",
    };
  }
  const issues: string[] = [];
  if (empty > 0) issues.push(`${empty} rows had no boundary that landed on the map.`);
  const layer: CountyLayer = {
    id: crypto.randomUUID(),
    kind: "counties",
    name: draft.name,
    visible: true,
    fileName: draft.fileName,
    createdAt: Date.now(),
    ramp: draft.ramp,
    issues,
    values,
    categories,
    colorBy: "category",
    outline: true,
    outlineColor: layerColor(draft.name),
    outlinePath: paths.join("") || undefined,
    matchedRows: Object.keys(categories).length,
    unmatchedRows: empty,
    rowCount: rows.length,
    agg: "count",
    valueLabel: "Counties",
    mode: draft.classMode,
    classes: draft.classes,
  };
  return { layers: [layer], learned: {}, error: null };
}

function iconFor(name: string): PinIcon {
  const text = name.toLowerCase();
  if (/church|parish|chapel|ministry|worship/.test(text)) return "church";
  if (/school|academy|college|campus/.test(text)) return "school";
  if (/store|retail|office|depot|business|location/.test(text)) return "store";
  if (/home|house|residence/.test(text)) return "home";
  return "pin";
}

function pinColorFor(name: string): string {
  const text = name.toLowerCase();
  if (/church|parish|chapel|ministry|worship/.test(text)) return "#6b3f73";
  if (/store|retail|office|depot/.test(text)) return "#0e6b68";
  if (/school|academy|college/.test(text)) return "#2f5e9e";
  return "#a33b4a";
}

function pinTitle(row: Record<string, string>): string | null {
  let store = "";
  let city = "";
  let banner = "";
  for (const [key, value] of Object.entries(row)) {
    const header = headerKey(key);
    if (!value) continue;
    if (header === "store" || header === "store number") store = value.replace(/\.0$/, "");
    else if (header === "city") city = value;
    else if (header === "banner") banner = value;
  }
  if (!store) return null;
  return [banner, store, city].filter(Boolean).join(" · ");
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
  options: BuildOptions = {},
): { layers: AtlasLayer[]; error: string | null; learned: Record<string, string> } {
  const layers: AtlasLayer[] = [];
  const stamp = Date.now();
  const learned: Record<string, string> = {};
  if (draft.geometryCol && draft.outline) return coverCounties(draft, rows);
  if (draft.idCol && (draft.zipCol || draft.fipsCol || draft.countyCol)) {
    for (const row of rows) {
      const hit = locateRow(draft, row);
      if (!hit || hit === "ambiguous") continue;
      const id = accountId(row[draft.idCol] ?? "");
      if (id) learned[id] = hit.fips;
    }
  }
  const anchor = draft.orderCol ? anchorTime(rows, draft.orderCol) : 0;
  let skippedInactive = 0;
  const source: Record<string, string>[] = [];
  for (const row of rows) {
    if (draft.activeOnly && draft.orderCol && !boughtRecently(row[draft.orderCol] ?? "", anchor)) {
      skippedInactive += 1;
      continue;
    }
    source.push(row);
  }
  const wantCounties = draft.mode === "counties" || draft.mode === "both";
  const wantPins = draft.mode === "pins" || draft.mode === "both";

  if (wantCounties) {
    const canPlace = Boolean(
      draft.fipsCol ||
        draft.countyCol ||
        draft.zipCol ||
        (draft.idCol && options.places && Object.keys(options.places).length > 0),
    );
    if (!canPlace) {
      return {
        layers: [],
        learned,
        error: draft.idCol
          ? "This sheet has account numbers but no ZIP or address. Upload the sheet that includes ZIP codes, and these rows will use those counties."
          : "This sheet has no ZIP, city, or address, so it cannot be placed on the map.",
      };
    }
    const grouped = new Map<string, Acc>();
    const lines = new Map<string, AccountLine[]>();
    const cats = new Map<string, Map<string, { n: number; leaders: Set<string> }>>();
    const issues: string[] = [];
    if (skippedInactive > 0) {
      issues.push(
        `${skippedInactive.toLocaleString()} had no purchase in the year before this report and were left off.`,
      );
    }
    let unmatched = 0;
    let matched = 0;
    let ambiguous = 0;
    for (const row of source) {
      const hit = locateRow(draft, row, options.places);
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
      if (draft.idCol) {
        const id = accountId(row[draft.idCol] ?? "");
        if (id) learned[id] = hit.fips;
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
      if (!draft.outline) {
        const list = lines.get(hit.fips);
        const line: AccountLine = {
          name: rowLabel(draft, row) || "Account",
          zip: draft.zipCol ? (zip5(row[draft.zipCol] ?? "") ?? "") : "",
          city: cityOf(row),
          value,
        };
        if (list) {
          if (list.length < 800) list.push(line);
        } else {
          lines.set(hit.fips, [line]);
        }
      }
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
        learned,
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
    if (draft.outline && Object.keys(categories).length === 0) {
      return {
        layers: [],
        learned,
        error: "Outline needs a column that names the group, such as market or territory.",
      };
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
      colorBy: draft.outline ? "category" : "value",
      outline: draft.outline,
      outlineColor: draft.outline ? layerColor(draft.name) : undefined,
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
    if (!draft.outline && lines.size > 0) {
      const rowsByFips: Record<string, AccountLine[]> = {};
      for (const [fips, list] of lines) rowsByFips[fips] = list;
      stageRoster(layer.id, rowsByFips);
    }
    layers.push(layer);
  }

  if (wantPins) {
    const zipPins = Boolean(draft.zipCol) && !(draft.latCol && draft.lonCol);
    if ((!draft.latCol || !draft.lonCol) && !draft.zipCol) {
      if (layers.length === 0) {
        return { layers: [], learned, error: "Pick latitude and longitude, or a ZIP column, for pins." };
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
          label: pinTitle(row) ?? rowLabel(draft, row),
          value,
        });
      }
      if (pins.length === 0 && layers.length === 0) {
        return {
          layers: [],
          learned,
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
          icon: iconFor(draft.fileName),
          pinColor: pinColorFor(draft.fileName),
        };
        layers.push(layer);
      }
    }
  }

  if (layers.length === 0) return { layers: [], learned, error: "Nothing in that sheet could be mapped." };
  return { layers, learned, error: null };
}

export function countyLabel(county: PlacedCounty): string {
  const state = STATE_NAME[county.state] ?? county.state;
  return `${county.name}, ${state}`;
}
