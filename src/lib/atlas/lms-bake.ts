import { buildLayers, type JoinDraft } from "@/lib/atlas/join";
import { parseCsv } from "@/lib/atlas/parse";
import { consumeStaged, type AccountLine } from "@/lib/atlas/roster";
import type { AtlasLayer, RampId } from "@/lib/atlas/types";
import { ensureZips } from "@/lib/atlas/zips";

export type BakedPack = {
  layers: AtlasLayer[];
  rosters: Record<string, Record<string, AccountLine[]>>;
};

function draft(partial: JoinDraft): JoinDraft {
  return partial;
}

export async function bakeLocalMarkets(input: {
  active: Record<string, string>[];
  zero: Record<string, string>[];
  retail: Record<string, string>[];
  territoriesText: string;
}): Promise<BakedPack> {
  await ensureZips();
  const territories = parseCsv(input.territoriesText).rows;
  const jobs: { id: string; rows: Record<string, string>[]; draft: JoinDraft; visible: boolean }[] = [
    {
      id: "lms-active",
      rows: input.active,
      visible: true,
      draft: draft({
        name: "Active Customers",
        fileName: "Local Market Strategies- 03_Active_Customers.csv.csv",
        mode: "counties",
        fipsCol: "",
        countyCol: "",
        stateCol: "State",
        zipCol: "ZIP",
        categoryCol: "Grandparent Name",
        leaderCol: "",
        valueCol: "LY Sales",
        agg: "sum",
        latCol: "",
        lonCol: "",
        labelCol: "Shipto Name",
        pinValueCol: "",
        idCol: "",
        orderCol: "",
        activeOnly: false,
        geometryCol: "",
        nameCol: "",
        outline: false,
        ramp: "tide" satisfies RampId,
        pinRamp: "ink",
        classMode: "quantile",
        classes: 7,
      }),
    },
    {
      id: "lms-zero",
      rows: input.zero,
      visible: false,
      draft: draft({
        name: "Zero Dollar Customers",
        fileName: "Local Market Strategies- 04_Zero_Dollar_Customers.csv.csv",
        mode: "counties",
        fipsCol: "",
        countyCol: "",
        stateCol: "State",
        zipCol: "ZIP",
        categoryCol: "Grandparent Name",
        leaderCol: "",
        valueCol: "CY Sales",
        agg: "sum",
        latCol: "",
        lonCol: "",
        labelCol: "Shipto Name",
        pinValueCol: "",
        idCol: "",
        orderCol: "",
        activeOnly: false,
        geometryCol: "",
        nameCol: "",
        outline: false,
        ramp: "copper",
        pinRamp: "ink",
        classMode: "quantile",
        classes: 7,
      }),
    },
    {
      id: "lms-retail",
      rows: input.retail,
      visible: true,
      draft: draft({
        name: "Retail Locations",
        fileName: "Local Market Strategies- 01_Office_Depot_Retail_Locations.csv.csv",
        mode: "pins",
        fipsCol: "",
        countyCol: "",
        stateCol: "STATE",
        zipCol: "ZIP",
        categoryCol: "",
        leaderCol: "",
        valueCol: "",
        agg: "count",
        latCol: "",
        lonCol: "",
        labelCol: "STORE",
        pinValueCol: "",
        idCol: "",
        orderCol: "",
        activeOnly: false,
        geometryCol: "",
        nameCol: "",
        outline: false,
        ramp: "ink",
        pinRamp: "ink",
        classMode: "quantile",
        classes: 7,
      }),
    },
    {
      id: "lms-territories",
      rows: territories,
      visible: true,
      draft: draft({
        name: "Territories",
        fileName: "Local Market Strategies- OD Business Local Market Territories.csv",
        mode: "counties",
        fipsCol: "",
        countyCol: "",
        stateCol: "",
        zipCol: "",
        categoryCol: "",
        leaderCol: "",
        valueCol: "",
        agg: "count",
        latCol: "",
        lonCol: "",
        labelCol: "",
        pinValueCol: "",
        idCol: "",
        orderCol: "",
        activeOnly: false,
        geometryCol: "WKT",
        nameCol: "name",
        outline: true,
        ramp: "tide",
        pinRamp: "ink",
        classMode: "quantile",
        classes: 7,
      }),
    },
  ];

  const layers: AtlasLayer[] = [];
  const rosters: Record<string, Record<string, AccountLine[]>> = {};
  for (const job of jobs) {
    const result = buildLayers(job.draft, job.rows);
    if (result.error || result.layers.length === 0) {
      throw new Error(`${job.id}: ${result.error ?? "no layer"}`);
    }
    const staged = consumeStaged();
    const layer = result.layers[0]!;
    layer.id = job.id;
    layer.visible = job.visible;
    layer.createdAt = 1;
    layers.push(layer);
    if (staged) rosters[job.id] = staged.rows;
    if (result.layers.length > 1) {
      throw new Error(`${job.id}: expected one layer, got ${result.layers.length}`);
    }
  }
  return { layers, rosters };
}
