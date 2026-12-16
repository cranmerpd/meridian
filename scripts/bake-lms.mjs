import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";

const root = new URL("..", import.meta.url).pathname;
const dir = `${root}attachments/`;
const files = {
  active: "Local Market Strategies- 03_Active_Customers.csv.csv",
  zero: "Local Market Strategies- 04_Zero_Dollar_Customers.csv.csv",
  retail: "Local Market Strategies- 01_Office_Depot_Retail_Locations.csv.csv",
  territories: "Local Market Strategies- OD Business Local Market Territories.csv",
};

function readCsv(name) {
  const text = readFileSync(`${dir}${name}`, "utf8").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quotes = false;
      } else cell += char;
      continue;
    }
    if (char === '"') {
      quotes = true;
      continue;
    }
    if (char === ",") {
      row.push(cell.trim());
      cell = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      cell = "";
      if (row.some((part) => part !== "")) rows.push(row);
      row = [];
      continue;
    }
    cell += char;
  }
  if (cell || row.length) {
    row.push(cell.trim());
    if (row.some((part) => part !== "")) rows.push(row);
  }
  return rows;
}

function money(raw) {
  const value = Number(String(raw ?? "").replace(/[$,\s]/g, ""));
  return Number.isFinite(value) ? String(value) : "0";
}

function repairCustomers(matrix) {
  const records = [];
  for (const row of matrix.slice(1)) {
    if (row.length < 8) continue;
    const [account, , name, , address, city, state, zip] = row;
    const target = `${address}, ${city}, ${state} ${zip}`.replace(/[^a-z0-9]+/gi, "").toLowerCase();
    let joined = "";
    let cursor = 0;
    const rest = row.slice(8);
    for (; cursor < rest.length; cursor += 1) {
      joined = joined ? `${joined},${rest[cursor]}` : rest[cursor];
      if (joined.replace(/[^a-z0-9]+/gi, "").toLowerCase() === target) {
        cursor += 1;
        break;
      }
    }
    const tail = cursor < rest.length ? rest.slice(cursor) : rest;
    let ly = "0";
    let cy = "0";
    const scan = row;
    for (let index = 0; index < scan.length - 3; index += 1) {
      if (
        /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i.test(scan[index].trim()) &&
        /^\d{4}$/.test(scan[index + 1].trim())
      ) {
        ly = money(scan[index + 2]);
        cy = money(scan[index + 3]);
        break;
      }
    }
    records.push({
      "Account ID": account,
      "Shipto Name": name,
      State: state,
      City: city.trim(),
      ZIP: zip,
      "Grandparent Name": (tail[0] ?? "").trim(),
      "LY Sales": ly,
      "CY Sales": cy,
    });
  }
  return records;
}

function repairRetail(matrix) {
  const records = [];
  let missed = 0;
  for (const row of matrix.slice(1)) {
    let stateIndex = -1;
    for (let index = 3; index < row.length - 1; index += 1) {
      if (/^[A-Za-z]{2}$/.test(row[index].trim()) && /^\d{5}/.test(row[index + 1].trim())) {
        stateIndex = index;
        break;
      }
    }
    if (stateIndex < 3) {
      missed += 1;
      continue;
    }
    records.push({
      STORE: row[0].replace(/\.0$/, ""),
      BANNER: row[1],
      ADDRESS: row.slice(2, stateIndex - 1).join(", ").trim(),
      CITY: row[stateIndex - 1].trim(),
      STATE: row[stateIndex].trim().toUpperCase(),
      ZIP: row[stateIndex + 1].trim().slice(0, 5),
    });
  }
  return { records, missed };
}

const active = repairCustomers(readCsv(files.active));
const zero = repairCustomers(readCsv(files.zero));
const retail = repairRetail(readCsv(files.retail));
const territoriesText = readFileSync(`${dir}${files.territories}`, "utf8");
console.log(
  JSON.stringify({
    active: active.length,
    zero: zero.length,
    retail: retail.records.length,
    retailMissed: retail.missed,
    activeSample: active[0],
    zeroSample: zero[0],
  }),
);

const server = await createServer({
  configFile: false,
  root,
  resolve: { alias: { "@": `${root}src` } },
  plugins: [react()],
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true },
  logLevel: "error",
});

try {
  const mod = await server.ssrLoadModule("/src/lib/atlas/lms-bake.ts");
  const packed = await mod.bakeLocalMarkets({
    active,
    zero,
    retail: retail.records,
    territoriesText,
  });
  for (const layer of packed.layers) {
    const extra =
      layer.kind === "pins"
        ? `${layer.pins.length} pins`
        : `${Object.keys(layer.values).length} counties, matched ${layer.matchedRows}, missed ${layer.unmatchedRows}`;
    console.log(layer.id, layer.name, layer.visible ? "on" : "off", extra);
  }
  for (const [id, rows] of Object.entries(packed.rosters)) {
    const lines = Object.values(rows).reduce((sum, list) => sum + list.length, 0);
    console.log("roster", id, Object.keys(rows).length, "counties", lines, "accounts");
  }
  writeFileSync(`${root}src/data/lms.json`, `${JSON.stringify(packed)}\n`);
} finally {
  await server.close();
}
