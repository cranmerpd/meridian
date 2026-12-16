import raw from "@/data/lms.json";
import type { AccountLine } from "@/lib/atlas/roster";
import type { AtlasLayer } from "@/lib/atlas/types";

const data = raw as {
  layers: AtlasLayer[];
  rosters: Record<string, Record<string, AccountLine[]>>;
};

export const LMS_KEY = "meridian.lms.v2";

export function bundledLayers(): AtlasLayer[] {
  return structuredClone(data.layers);
}

export function bundledRosters(): Record<string, Record<string, AccountLine[]>> {
  return data.rosters;
}
