export type AccountLine = {
  name: string;
  zip: string;
  city: string;
  value: number | null;
};

const ROSTER_KEY = "meridian.roster.v1";

const kept = new Map<string, Record<string, AccountLine[]>>();
let staged: { id: string; rows: Record<string, AccountLine[]> } | null = null;

function writeRosters(): void {
  try {
    const payload: Record<string, Record<string, AccountLine[]>> = {};
    for (const [id, rows] of kept) payload[id] = rows;
    localStorage.setItem(ROSTER_KEY, JSON.stringify(payload));
  } catch {
    /* The points stay for this visit if storage is full. */
  }
}

export function restoreRosters(): void {
  try {
    const raw = localStorage.getItem(ROSTER_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, Record<string, AccountLine[]>>;
    for (const [id, rows] of Object.entries(parsed)) {
      if (rows && typeof rows === "object") kept.set(id, rows);
    }
  } catch {
    /* A bad save just means the next upload plots again. */
  }
}

export function stageRoster(id: string, rows: Record<string, AccountLine[]>): void {
  staged = { id, rows };
}

export function consumeStaged(): { id: string; rows: Record<string, AccountLine[]> } | null {
  const current = staged;
  staged = null;
  return current;
}

export function rememberRosters(entries: Record<string, Record<string, AccountLine[]>>): void {
  let changed = false;
  for (const [id, rows] of Object.entries(entries)) {
    if (!rows || kept.has(id)) continue;
    const copy: Record<string, AccountLine[]> = {};
    for (const [fips, lines] of Object.entries(rows)) {
      if (!Array.isArray(lines)) continue;
      copy[fips] = lines.map((line) => ({
        name: String(line.name ?? ""),
        zip: String(line.zip ?? ""),
        city: String(line.city ?? ""),
        value: typeof line.value === "number" && Number.isFinite(line.value) ? line.value : null,
      }));
    }
    kept.set(id, copy);
    changed = true;
  }
  if (changed) writeRosters();
}

export function keepStaged(ids: string[]): void {
  if (staged && ids.includes(staged.id)) kept.set(staged.id, staged.rows);
  staged = null;
  writeRosters();
}

export function forgetRoster(id: string): void {
  if (!kept.delete(id)) return;
  writeRosters();
}

export function hasRoster(layerId: string): boolean {
  return kept.has(layerId);
}

export function rosterFor(layerId: string, fips: string): AccountLine[] | null {
  const rows = kept.get(layerId);
  if (!rows) return null;
  return rows[fips] ?? [];
}
