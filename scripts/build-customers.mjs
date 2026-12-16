import { readFileSync, writeFileSync } from "node:fs";
import { geoAlbers } from "d3-geo";
import readXlsxFile from "read-excel-file/node";

const zips = JSON.parse(readFileSync("src/data/zips.json", "utf8"));
const states = JSON.parse(readFileSync("src/data/states.json", "utf8"));
const projection = geoAlbers().fitExtent(
  [
    [16, 14],
    [984, 606],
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

function money(value) {
  const number = typeof value === "number" ? value : Number(String(value ?? "").replace(/[$,]/g, ""));
  return Number.isFinite(number) ? number : null;
}

const book = await readXlsxFile("attachments/TMP Pin Drop - 121426.xlsx");
const sheet = [...book].sort((a, b) => b.data.length - a.data.length)[0];
const [header, ...rows] = sheet.data;
const col = Object.fromEntries(header.map((name, index) => [String(name).trim().toLowerCase(), index]));
const at = (row, name) => row[col[name]];

const counties = new Map();
const stacks = new Map();
let matched = 0;
let missed = 0;
let off = 0;

for (const row of rows) {
  const zip = zip5(at(row, "zip code"));
  const hit = zip ? zips[zip] : null;
  if (!hit) {
    missed += 1;
    continue;
  }
  const group = cell(at(row, "grandparent name")) || "Unassigned";
  const sales = money(at(row, "cy net sales ytd")) ?? 0;
  const bucket = counties.get(hit[0]) ?? { sales: 0, n: 0, groups: new Map() };
  bucket.sales += sales;
  bucket.n += 1;
  const slot = bucket.groups.get(group) ?? { sales: 0, n: 0 };
  slot.sales += sales;
  slot.n += 1;
  bucket.groups.set(group, slot);
  counties.set(hit[0], bucket);
  const list = stacks.get(zip) ?? [];
  list.push({
    id: cell(at(row, "customer id")) || String(matched),
    name: cell(at(row, "customer name")) || "Customer",
    city: cell(at(row, "city")),
    state: cell(at(row, "state")),
    zip,
    group,
    sales,
    lat: hit[1],
    lon: hit[2],
  });
  stacks.set(zip, list);
  matched += 1;
}

const pins = [];
for (const stack of stacks.values()) {
  stack.forEach((item, index) => {
    const angle = (index / stack.length) * Math.PI * 2;
    const radius = stack.length > 1 ? 0.03 : 0;
    const point = projectPoint(item.lon + Math.cos(angle) * radius, item.lat + Math.sin(angle) * radius);
    if (!point) {
      off += 1;
      return;
    }
    const where = [item.city, item.state, item.zip].filter(Boolean).join(" ");
    pins.push({
      id: `customer-${item.id}-${index}`,
      lat: Math.round((item.lat + Math.sin(angle) * radius) * 1e4) / 1e4,
      lon: Math.round((item.lon + Math.cos(angle) * radius) * 1e4) / 1e4,
      x: point[0],
      y: point[1],
      label: item.name,
      value: Math.round(item.sales * 100) / 100,
      note: `${where} · ${item.group}`,
    });
  });
}

const values = {};
const categories = {};
const details = {};
for (const [fips, bucket] of counties) {
  values[fips] = Math.round(bucket.sales * 100) / 100;
  const ranked = [...bucket.groups.entries()].sort((a, b) => b[1].sales - a[1].sales || b[1].n - a[1].n);
  categories[fips] = ranked[0][0];
  details[fips] = ranked
    .slice(0, 3)
    .map(([name, slot]) => `${name} (${slot.n})`)
    .join(" · ");
}

const stamp = 1766000000000;
const layers = [
  {
    id: "customers-sales",
    kind: "counties",
    name: "Customer sales",
    visible: true,
    fileName: "Active customers",
    createdAt: stamp,
    ramp: "tide",
    issues: [
      missed > 0 ? `${missed} accounts had no ZIP in the lower 48.` : "",
      "This year net sales, summed by county. Pins are the accounts.",
    ].filter(Boolean),
    values,
    categories,
    details,
    colorBy: "value",
    matchedRows: matched,
    unmatchedRows: missed,
    rowCount: rows.length,
    agg: "sum",
    valueLabel: "CY Net Sales YTD",
    mode: "quantile",
    classes: 5,
  },
  {
    id: "customers-pins",
    kind: "pins",
    name: "Active customers",
    visible: true,
    fileName: "Active customers",
    createdAt: stamp + 1,
    ramp: "ink",
    issues: [
      off > 0 ? `${off} accounts fell outside the map.` : "One pin per account, on the ZIP center.",
    ],
    pins,
    skipped: missed,
    offMap: off,
    valueLabel: "CY Net Sales YTD",
  },
];

writeFileSync("public/customers.json", JSON.stringify(layers));
console.log(
  JSON.stringify(
    {
      rows: rows.length,
      matched,
      missed,
      off,
      counties: Object.keys(values).length,
      pins: pins.length,
      bytes: Buffer.byteLength(JSON.stringify(layers)),
      groups: [...new Set(Object.values(categories))].sort(),
    },
    null,
    2,
  ),
);
