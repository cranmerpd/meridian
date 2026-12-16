import { readFileSync, writeFileSync } from "node:fs";
import { geoAlbers } from "d3-geo";
import readXlsxFile from "read-excel-file/node";

const counties = JSON.parse(readFileSync("src/data/counties.json", "utf8"));
const states = JSON.parse(readFileSync("src/data/states.json", "utf8"));
const byFips = new Map(counties.map((county) => [county.fips, county]));
const stateFips = new Map();
for (const county of counties) stateFips.set(county.state, county.fips.slice(0, 2));

const groups = new Map();
const stray = new Map();
const text = readFileSync("/tmp/zips/US.txt", "utf8");
for (const line of text.split("\n")) {
  if (!line) continue;
  const parts = line.split("\t");
  const zip = String(parts[1] ?? "").padStart(5, "0");
  const state = parts[4];
  const county3 = parts[6];
  const lat = Number(parts[9]);
  const lon = Number(parts[10]);
  if (!/^\d{5}$/.test(zip) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
  const prefix = stateFips.get(state);
  const fips = prefix && /^\d{3}$/.test(county3) ? `${prefix}${county3}` : "";
  if (fips && byFips.has(fips)) {
    const list = groups.get(zip) ?? [];
    list.push({ fips, lat, lon });
    groups.set(zip, list);
    continue;
  }
  if (lat > 24 && lat < 50 && lon > -125 && lon < -66) {
    const list = stray.get(zip) ?? [];
    list.push({ lat, lon });
    stray.set(zip, list);
  }
}

function nearestFips(lat, lon) {
  let best = null;
  let bestDistance = Infinity;
  for (const county of counties) {
    const distance = (county.lat - lat) ** 2 + (county.lon - lon) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = county.fips;
    }
  }
  return best;
}

const table = {};
for (const [zip, list] of groups) {
  const counts = new Map();
  for (const item of list) counts.set(item.fips, (counts.get(item.fips) ?? 0) + 1);
  let fips = list[0].fips;
  let best = -1;
  for (const [code, count] of counts) {
    if (count > best) {
      best = count;
      fips = code;
    }
  }
  const same = list.filter((item) => item.fips === fips);
  const lat = same.reduce((sum, item) => sum + item.lat, 0) / same.length;
  const lon = same.reduce((sum, item) => sum + item.lon, 0) / same.length;
  table[zip] = [fips, Math.round(lat * 1e4) / 1e4, Math.round(lon * 1e4) / 1e4];
}

let rescued = 0;
for (const [zip, list] of stray) {
  if (table[zip]) continue;
  const lat = list.reduce((sum, item) => sum + item.lat, 0) / list.length;
  const lon = list.reduce((sum, item) => sum + item.lon, 0) / list.length;
  const fips = nearestFips(lat, lon);
  if (!fips) continue;
  table[zip] = [fips, Math.round(lat * 1e4) / 1e4, Math.round(lon * 1e4) / 1e4];
  rescued += 1;
}

writeFileSync("src/data/zips.json", JSON.stringify(table));

const projection = geoAlbers().fitExtent(
  [
    [16, 14],
    [1000 - 16, 620 - 14],
  ],
  states,
);

function projectPoint(lon, lat) {
  const point = projection([lon, lat]);
  if (!point) return null;
  if (point[0] < -40 || point[0] > 1040 || point[1] < -40 || point[1] > 660) return null;
  return [Math.round(point[0] * 100) / 100, Math.round(point[1] * 100) / 100];
}

function zip5(raw) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return null;
  return digits.padStart(5, "0").slice(0, 5);
}

function cell(value) {
  if (value == null) return "";
  return String(value).trim();
}

function jitter(seed, nth, total) {
  if (total < 2) return [0, 0];
  const angle = (nth / total) * Math.PI * 2;
  const radius = 0.045;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
}

async function sheetRows(path) {
  const book = await readXlsxFile(path);
  if (Array.isArray(book) && book[0] && Array.isArray(book[0].data)) {
    const sheet = [...book].sort((a, b) => b.data.length - a.data.length)[0];
    return sheet.data;
  }
  return book;
}

const marketRows = await sheetRows("attachments/Local_market_zips_by_market_leaders_101926.xlsx");
const storeRows = await sheetRows("attachments/Office Depot Retail Tracker - 2026.xlsx");

const markets = new Map();
let marketRowsUsed = 0;
let marketMiss = 0;
const missedZips = [];
for (const row of marketRows.slice(1)) {
  const market = cell(row[0]);
  const leader = cell(row[1]);
  const zip = zip5(row[3]);
  if (!market || !zip || /^grand total$/i.test(market) || /^\(blank\)$/i.test(market)) continue;
  const hit = table[zip];
  if (!hit || !byFips.has(hit[0])) {
    marketMiss += 1;
    if (missedZips.length < 12) missedZips.push(zip);
    continue;
  }
  marketRowsUsed += 1;
  const bucket = markets.get(hit[0]) ?? new Map();
  const slot = bucket.get(market) ?? { n: 0, leaders: new Set() };
  slot.n += 1;
  if (leader) slot.leaders.add(leader);
  bucket.set(market, slot);
  markets.set(hit[0], bucket);
}

const marketValues = {};
const marketCategories = {};
const marketDetails = {};
for (const [fips, bucket] of markets) {
  const ranked = [...bucket.entries()].sort((a, b) => b[1].n - a[1].n);
  const [name, top] = ranked[0];
  marketValues[fips] = [...bucket.values()].reduce((sum, slot) => sum + slot.n, 0);
  marketCategories[fips] = name;
  marketDetails[fips] = ranked
    .slice(0, 3)
    .map(([label, slot]) => {
      const who = [...slot.leaders].slice(0, 2).join(", ");
      return who ? `${label} · ${who} (${slot.n})` : `${label} (${slot.n})`;
    })
    .join(" · ");
  void top;
}

const storesByCounty = new Map();
const pins = [];
let storeMiss = 0;
let storeOff = 0;
const zipStacks = new Map();
const pending = [];
for (const row of storeRows.slice(1)) {
  const banner = cell(row[0]);
  const store = cell(row[1]);
  const city = cell(row[5]);
  const state = cell(row[6]);
  const zip = zip5(row[7]);
  const gm = cell(row[8]);
  if (!store || !zip) continue;
  const hit = table[zip];
  if (!hit) {
    storeMiss += 1;
    continue;
  }
  const county = byFips.get(hit[0]);
  if (!county) {
    storeOff += 1;
    continue;
  }
  storesByCounty.set(hit[0], (storesByCounty.get(hit[0]) ?? 0) + 1);
  const key = zip;
  const stack = zipStacks.get(key) ?? [];
  stack.push({ banner, store, city, state, zip, gm, lat: hit[1], lon: hit[2] });
  zipStacks.set(key, stack);
  pending.push(stack.length - 1);
}

for (const stack of zipStacks.values()) {
  stack.forEach((item, index) => {
    const [dLon, dLat] = jitter(item.store, index, stack.length);
    const point = projectPoint(item.lon + dLon, item.lat + dLat);
    if (!point) {
      storeOff += 1;
      return;
    }
    const banner = item.banner || "Store";
    pins.push({
      id: `store-${item.banner}-${item.store}`,
      lat: Math.round((item.lat + dLat) * 1e4) / 1e4,
      lon: Math.round((item.lon + dLon) * 1e4) / 1e4,
      x: point[0],
      y: point[1],
      label: `${banner} ${item.store}`,
      value: null,
      note: [item.city, item.state, item.zip].filter(Boolean).join(" ") + (item.gm ? ` · ${item.gm}` : ""),
    });
  });
}

const storeValues = Object.fromEntries(storesByCounty);
const stamp = 1765900000000;
const partner = [
  {
    id: "partner-markets",
    kind: "counties",
    name: "Local markets",
    visible: true,
    fileName: "Local market ZIPs",
    createdAt: stamp,
    ramp: "tide",
    issues:
      marketMiss > 0
        ? [`${marketMiss} ZIP rows had no continental county (sample ${missedZips.join(", ")}).`]
        : [],
    values: marketValues,
    categories: marketCategories,
    details: marketDetails,
    colorBy: "category",
    matchedRows: marketRowsUsed,
    unmatchedRows: marketMiss,
    rowCount: marketRowsUsed + marketMiss,
    agg: "count",
    valueLabel: "ZIPs",
    mode: "continuous",
    classes: 5,
  },
  {
    id: "partner-stores",
    kind: "counties",
    name: "Stores by county",
    visible: true,
    fileName: "Retail tracker 2026",
    createdAt: stamp + 1,
    ramp: "copper",
    issues: [],
    values: storeValues,
    colorBy: "value",
    matchedRows: pins.length,
    unmatchedRows: storeMiss + storeOff,
    rowCount: pins.length + storeMiss + storeOff,
    agg: "count",
    valueLabel: "Stores",
    mode: "quantile",
    classes: 5,
  },
  {
    id: "partner-pins",
    kind: "pins",
    name: "Retail stores",
    visible: true,
    fileName: "Retail tracker 2026",
    createdAt: stamp + 2,
    ramp: "copper",
    issues: [
      storeMiss + storeOff > 0
        ? `${storeMiss + storeOff} stores had no ZIP center inside the lower 48.`
        : "Pins sit on ZIP centers, spread slightly when several stores share a ZIP.",
    ].filter(Boolean),
    pins,
    skipped: storeMiss,
    offMap: storeOff,
    valueLabel: "Store",
  },
];

writeFileSync("src/data/partner.json", JSON.stringify(partner));
console.log(
  JSON.stringify(
    {
      zips: Object.keys(table).length,
      rescued,
      zipsBytes: Buffer.byteLength(JSON.stringify(table)),
      marketCounties: Object.keys(marketValues).length,
      marketRowsUsed,
      marketMiss,
      missedZips,
      storeCounties: Object.keys(storeValues).length,
      pins: pins.length,
      storeMiss,
      storeOff,
      partnerBytes: Buffer.byteLength(JSON.stringify(partner)),
      markets: [...new Set(Object.values(marketCategories))].sort(),
    },
    null,
    2,
  ),
);
