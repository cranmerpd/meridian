export type AccountLine = {
  name: string;
  zip: string;
  city: string;
  value: number | null;
};

const kept = new Map<string, Record<string, AccountLine[]>>();
let staged: { id: string; rows: Record<string, AccountLine[]> } | null = null;

export function stageRoster(id: string, rows: Record<string, AccountLine[]>): void {
  staged = { id, rows };
}

export function keepStaged(ids: string[]): void {
  if (staged && ids.includes(staged.id)) kept.set(staged.id, staged.rows);
  staged = null;
}

export function forgetRoster(id: string): void {
  kept.delete(id);
}

export function hasRoster(layerId: string): boolean {
  return kept.has(layerId);
}

export function rosterFor(layerId: string, fips: string): AccountLine[] | null {
  const rows = kept.get(layerId);
  if (!rows) return null;
  return rows[fips] ?? [];
}
