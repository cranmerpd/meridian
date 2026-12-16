import partner from "@/data/partner.json";
import type { AtlasLayer } from "@/lib/atlas/types";

export function partnerLayers(): AtlasLayer[] {
  return partner as AtlasLayer[];
}
