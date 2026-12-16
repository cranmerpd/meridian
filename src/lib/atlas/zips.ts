type ZipRow = [string, number, number];

let table: Record<string, ZipRow> | null = null;

export async function ensureZips(): Promise<void> {
  if (table) return;
  const mod = await import("@/data/zips.json");
  table = mod.default as unknown as Record<string, ZipRow>;
}

export type ZipHit = { fips: string; lat: number; lon: number };

export function zip5(raw: string): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return null;
  return digits.padStart(5, "0").slice(0, 5);
}

export function lookupZip(raw: string): ZipHit | null {
  const zip = zip5(raw);
  if (!zip || !table) return null;
  const row = table[zip];
  if (!row) return null;
  return { fips: row[0], lat: row[1], lon: row[2] };
}
