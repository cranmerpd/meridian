import type { TableSheet } from "@/lib/atlas/types";

export function parseNumber(raw: string): number | null {
  if (raw == null) return null;
  let text = String(raw).trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  if (lower === "na" || lower === "n/a" || lower === "null" || lower === "-" || lower === "—") {
    return null;
  }
  const negative = /^\(.*\)$/.test(text);
  text = text.replace(/[$,%\s]/g, "").replace(/[()]/g, "").replace(/,/g, "");
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

function cellToString(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    return String(value);
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value).trim();
}

export function parseCsv(text: string, delimiter?: string): TableSheet {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const firstLine = source.split("\n").find((line) => line.trim()) ?? "";
  const sep =
    delimiter ??
    (firstLine.split("\t").length > firstLine.split(",").length ? "\t" : ",");
  const rows: string[][] = [];
  let current = "";
  let row: string[] = [];
  let inQuotes = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index]!;
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      continue;
    }
    if (char === sep) {
      row.push(current.trim());
      current = "";
      continue;
    }
    if (char === "\n") {
      row.push(current.trim());
      current = "";
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      continue;
    }
    current += char;
  }
  row.push(current.trim());
  if (row.some((cell) => cell !== "")) rows.push(row);
  return { name: "Sheet", rows: rowsToRecords(rows) };
}

function headerScore(cells: string[]): number {
  const filled = cells.map((cell) => cell.trim()).filter(Boolean);
  if (filled.length < 3) return 0;
  let score = filled.length;
  for (const cell of filled) {
    const key = cell.toLowerCase();
    if (cell.length > 80) score -= 6;
    if (/zip|city|state|address|county|fips|customer|account|order|sale|date|name|user/.test(key)) {
      score += 3;
    }
    if (parseNumber(cell) != null && !/zip|id|fips|phone|year/.test(key)) score -= 2;
  }
  return score;
}

function rowsToRecords(matrix: string[][]): Record<string, string>[] {
  if (matrix.length === 0) return [];
  let headerIndex = 0;
  let best = 0;
  const limit = Math.min(matrix.length, 20);
  for (let index = 0; index < limit; index += 1) {
    const score = headerScore(matrix[index] ?? []);
    if (score > best) {
      best = score;
      headerIndex = index;
    }
  }
  const header = matrix[headerIndex] ?? [];
  const seen = new Map<string, number>();
  const keys = header.map((cell, index) => {
    const base = cell.trim() || `Column ${index + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base} ${count + 1}`;
  });
  const records: Record<string, string>[] = [];
  for (const line of matrix.slice(headerIndex + 1)) {
    const record: Record<string, string> = {};
    let any = false;
    keys.forEach((key, index) => {
      const value = (line[index] ?? "").trim();
      record[key] = value;
      if (value) any = true;
    });
    if (any) records.push(record);
  }
  return records;
}

export async function parseSpreadsheet(file: File): Promise<TableSheet[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".tsv") || name.endsWith(".txt")) {
    const text = await file.text();
    const sheet = parseCsv(text, name.endsWith(".tsv") ? "\t" : undefined);
    const base = file.name.replace(/\.[^.]+$/, "");
    return [{ name: base || "Sheet", rows: sheet.rows }];
  }
  if (!name.endsWith(".xlsx")) {
    throw new Error("Use a .csv or .xlsx file.");
  }
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const sheets = await readXlsxFile(file, { worker: false, trim: true });
  const parsed = sheets
    .map((sheet) => {
      const matrix = sheet.data.map((row) => row.map((cell) => cellToString(cell)));
      return { name: sheet.sheet || "Sheet", rows: rowsToRecords(matrix) };
    })
    .filter((sheet) => sheet.rows.length > 0);
  if (parsed.length === 0) throw new Error("That workbook has no rows.");
  return parsed;
}

export function sheetColumns(rows: Record<string, string>[]): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const row of rows.slice(0, 40)) {
    for (const key of Object.keys(row)) {
      if (seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

export const COUNTY_TEMPLATE = `state,county,value
Texas,Harris,128
Georgia,Fulton,96
Virginia,Fairfax,74
Tennessee,Davidson,61
North Carolina,Mecklenburg,58
Iowa,Polk,33
California,Los Angeles,22
`;

export const PIN_TEMPLATE = `label,latitude,longitude,value
Atlanta desk,33.749,-84.388,18
Dallas desk,32.7767,-96.797,14
Richmond desk,37.5407,-77.436,9
`;

export function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
