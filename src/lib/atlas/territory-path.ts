import countyJson from "@/data/lms-territory-counties.json";

export function bundledTerritoryCategories(): Record<string, string> {
  return countyJson as Record<string, string>;
}
