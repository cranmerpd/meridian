import type { JoinDraft } from "@/lib/atlas/join";

type HeldSheet = {
  draft: JoinDraft;
  rows: Record<string, string>[];
};

let held: HeldSheet | null = null;

export function holdSheet(sheet: HeldSheet) {
  held = sheet;
}

export function takeHeld(): HeldSheet | null {
  const sheet = held;
  held = null;
  return sheet;
}
