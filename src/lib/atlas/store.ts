import { create } from "zustand";
import type { Gap } from "@/lib/atlas/gap";
import { bundledLayers, bundledRosters, LMS_KEY } from "@/lib/atlas/lms";
import { bundledTerritoryCategories } from "@/lib/atlas/territory-path";
import { forgetRoster, keepStaged, rememberRosters, restoreRosters } from "@/lib/atlas/roster";
import { sampleCountyLayer, samplePinLayer } from "@/lib/atlas/sample";
import type { Agg, AtlasLayer, ClassMode, CountyLayer, PinIcon, RampId } from "@/lib/atlas/types";

const STORAGE_KEY = "meridian.atlas.v2";

export type ViewState = { x: number; y: number; k: number };

type Persisted = {
  layers: AtlasLayer[];
  paintId: string | null;
  focusId: string | null;
  showStates: boolean;
  showLabels: boolean;
  dotScale: number;
  pinScale: number;
  gap: Gap;
  asCounties: boolean;
  places: Record<string, string>;
};

type AtlasState = Persisted & {
  hydrated: boolean;
  selectedFips: string | null;
  view: ViewState;
  rank: "high" | "low";
  hydrate: () => void;
  setView: (view: ViewState) => void;
  setDotScale: (dotScale: number) => void;
  setPinScale: (pinScale: number) => void;
  setGap: (gap: Gap) => void;
  setAsCounties: (asCounties: boolean) => void;
  setShowStates: (showStates: boolean) => void;
  setShowLabels: (showLabels: boolean) => void;
  setRank: (rank: "high" | "low") => void;
  select: (fips: string | null) => void;
  addLayers: (layers: AtlasLayer[]) => void;
  removeLayer: (id: string) => void;
  toggleLayer: (id: string) => void;
  setPaint: (id: string) => void;
  setFocus: (id: string) => void;
  patchCounty: (
    id: string,
    patch: Partial<Pick<CountyLayer, "ramp" | "mode" | "classes" | "agg" | "colorBy" | "outlineColor">>,
  ) => void;
  patchRamp: (id: string, ramp: RampId) => void;
  patchPin: (id: string, patch: { icon?: PinIcon; pinColor?: string }) => void;
  setOpacity: (id: string, opacity: number) => void;
  mergePlaces: (extra: Record<string, string>) => void;
  loadSample: () => void;
  loadView: (next: Persisted) => void;
  notice: string | null;
  setNotice: (notice: string | null) => void;
  clearNotice: () => void;
};

function soleGradient(layers: AtlasLayer[], preferredId: string | null): { layers: AtlasLayer[]; turnedOff: string[] } {
  const visible = layers.filter((layer) => layer.kind === "counties" && !layer.outline && layer.visible);
  if (visible.length <= 1) return { layers, turnedOff: [] };
  const keep = visible.find((layer) => layer.id === preferredId)?.id ?? visible[0]!.id;
  const turnedOff: string[] = [];
  return {
    turnedOff,
    layers: layers.map((layer) => {
      if (layer.kind !== "counties" || layer.outline || !layer.visible || layer.id === keep) return layer;
      turnedOff.push(layer.name);
      return { ...layer, visible: false };
    }),
  };
}

function turnedOffNote(names: string[]): string | null {
  if (names.length === 0) return null;
  if (names.length === 1) return `${names[0]} turned off`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} turned off`;
}

function paintFrom(layers: AtlasLayer[], current: string | null): string | null {
  const counties = layers.filter(
    (layer): layer is CountyLayer => layer.kind === "counties" && !layer.outline && layer.visible,
  );
  if (current && counties.some((layer) => layer.id === current)) return current;
  return counties[0]?.id ?? null;
}

export function shownPaint(layers: AtlasLayer[], paintId: string | null): CountyLayer | undefined {
  const id = paintFrom(layers, paintId);
  return layers.find((layer): layer is CountyLayer => layer.kind === "counties" && layer.id === id);
}

function repairTerritories(layers: AtlasLayer[]): AtlasLayer[] {
  const categories = bundledTerritoryCategories();
  const values: Record<string, number> = {};
  for (const fips of Object.keys(categories)) values[fips] = 1;
  const count = Object.keys(categories).length;
  return layers.map((layer) => {
    if (layer.kind !== "counties" || layer.id !== "lms-territories") return layer;
    return { ...layer, categories, values, matchedRows: count, unmatchedRows: 0 };
  });
}

function freshSample(): Persisted {
  const layers = repairTerritories(bundledLayers());
  return {
    layers,
    paintId: "lms-active",
    focusId: "lms-active",
    showStates: true,
    showLabels: false,
    dotScale: 1,
    pinScale: 1,
    gap: "all",
    asCounties: false,
    places: {},
  };
}

function load(): Persisted | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Persisted;
    if (!Array.isArray(parsed.layers)) return null;
    return {
      layers: parsed.layers,
      paintId: paintFrom(parsed.layers, parsed.paintId ?? null),
      focusId:
        typeof parsed.focusId === "string" && parsed.layers.some((layer) => layer.id === parsed.focusId)
          ? parsed.focusId
          : paintFrom(parsed.layers, parsed.paintId ?? null),
      showStates: parsed.showStates !== false,
      showLabels: Boolean(parsed.showLabels),
      dotScale: typeof parsed.dotScale === "number" ? parsed.dotScale : 1,
      pinScale: typeof parsed.pinScale === "number" ? parsed.pinScale : 0.85,
      gap: parsed.gap === "inside" || parsed.gap === "outside" ? parsed.gap : "all",
      asCounties: Boolean(parsed.asCounties),
      places: parsed.places && typeof parsed.places === "object" ? parsed.places : {},
    };
  } catch {
    return null;
  }
}

function persist(state: AtlasState) {
  const payload: Persisted = {
    layers: state.layers,
    paintId: state.paintId,
    focusId: state.focusId,
    showStates: state.showStates,
    showLabels: state.showLabels,
    dotScale: state.dotScale,
    pinScale: state.pinScale,
    gap: state.gap,
    asCounties: state.asCounties,
    places: state.places,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* Quota: the session still holds the sheets. */
  }
}

export const useAtlas = create<AtlasState>((set, get) => ({
  ...freshSample(),
  hydrated: false,
  notice: null,
  selectedFips: null,
  view: { x: 0, y: 0, k: 1 },
  rank: "high",
  hydrate: () => {
    if (get().hydrated) return;
    restoreRosters();
    rememberRosters(bundledRosters());
    const saved = load();
    let stamped = false;
    try {
      stamped = localStorage.getItem(LMS_KEY) === "1";
    } catch {
      stamped = false;
    }
    if (saved && !stamped) {
      try {
        localStorage.setItem(LMS_KEY, "1");
      } catch {
        /* the sheets still load for this visit */
      }
      set({
        ...saved,
        layers: repairTerritories(bundledLayers()),
        paintId: "lms-active",
        focusId: "lms-active",
        notice: null,
        hydrated: true,
      });
      return;
    }
    if (!stamped) {
      try {
        localStorage.setItem(LMS_KEY, "1");
      } catch {
        /* next visit will load the same built-in sheets */
      }
    }
    if (!saved) {
      set({ hydrated: true, notice: null });
      return;
    }
    const sole = soleGradient(repairTerritories(saved.layers), saved.paintId);
    set({
      ...saved,
      layers: sole.layers,
      paintId: paintFrom(sole.layers, saved.paintId),
      notice: null,
      hydrated: true,
    });
  },
  setView: (view) => set({ view }),
  setDotScale: (dotScale) => set({ dotScale }),
  setPinScale: (pinScale) => set({ pinScale }),
  setGap: (gap) => set({ gap }),
  setAsCounties: (asCounties) => set({ asCounties }),
  setShowStates: (showStates) => set({ showStates }),
  setShowLabels: (showLabels) => set({ showLabels }),
  setRank: (rank) => set({ rank }),
  select: (selectedFips) => set({ selectedFips }),
  addLayers: (incoming) => {
    keepStaged(incoming.map((layer) => layer.id));
    set((state) => {
      const added = incoming.find((layer) => layer.kind === "counties" && !layer.outline);
      let layers = [
        ...incoming,
        ...state.layers.map((layer) =>
          layer.fileName === "sample" ? { ...layer, visible: false } : layer,
        ),
      ];
      let notice: string | null = null;
      if (added) {
        const sole = soleGradient(layers, added.id);
        layers = sole.layers;
        notice = turnedOffNote(sole.turnedOff);
      }
      return {
        layers,
        paintId: added?.id ?? paintFrom(layers, state.paintId),
        focusId: incoming[0]?.id ?? state.focusId,
        notice,
      };
    });
  },
  removeLayer: (id) => {
    forgetRoster(id);
    set((state) => {
      const layers = state.layers.filter((layer) => layer.id !== id);
      return {
        layers,
        paintId: state.paintId === id ? paintFrom(layers, null) : state.paintId,
        focusId: state.focusId === id ? (layers[0]?.id ?? null) : state.focusId,
      };
    });
  },
  toggleLayer: (id) =>
    set((state) => {
      const target = state.layers.find((layer) => layer.id === id);
      if (!target) return {};
      const turningOn = !target.visible && target.kind === "counties" && !target.outline;
      let layers = state.layers.map((layer) =>
        layer.id === id ? { ...layer, visible: !layer.visible } : layer,
      );
      let notice: string | null = null;
      if (turningOn) {
        const sole = soleGradient(layers, id);
        layers = sole.layers;
        notice = turnedOffNote(sole.turnedOff);
      }
      return {
        layers,
        paintId: turningOn ? id : paintFrom(layers, state.paintId),
        focusId: turningOn ? id : state.focusId,
        notice,
      };
    }),
  clearNotice: () => set({ notice: null }),
  setNotice: (notice) => set({ notice }),
  setPaint: (id) => set({ paintId: id, focusId: id }),
  setFocus: (id) => set({ focusId: id }),
  patchCounty: (id, patch) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.id === id && layer.kind === "counties" ? { ...layer, ...patch } : layer,
      ),
    })),
  patchRamp: (id, ramp) =>
    set((state) => ({
      layers: state.layers.map((layer) => (layer.id === id ? { ...layer, ramp } : layer)),
    })),
  patchPin: (id, patch) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.id === id && layer.kind === "pins" ? { ...layer, ...patch } : layer,
      ),
    })),
  setOpacity: (id, opacity) =>
    set((state) => ({
      layers: state.layers.map((layer) => (layer.id === id ? { ...layer, opacity } : layer)),
    })),
  mergePlaces: (extra) => set((state) => ({ places: { ...state.places, ...extra } })),
  loadSample: () =>
    set((state) => {
      const additions: AtlasLayer[] = [];
      if (!state.layers.some((layer) => layer.id === "sample-demand")) additions.push(sampleCountyLayer());
      if (!state.layers.some((layer) => layer.id === "sample-pins")) additions.push(samplePinLayer());
      if (additions.length === 0) {
        return {
          layers: state.layers.map((layer) =>
            layer.fileName === "sample" ? { ...layer, visible: true } : layer,
          ),
          paintId: state.layers.some((layer) => layer.id === "sample-demand")
            ? "sample-demand"
            : state.paintId,
        };
      }
      return {
        layers: [...additions, ...state.layers],
        paintId: additions.find((layer) => layer.kind === "counties")?.id ?? state.paintId,
      };
    }),
  loadView: (next) =>
    set({
      layers: next.layers,
      paintId: paintFrom(next.layers, next.paintId),
      focusId:
        next.focusId && next.layers.some((layer) => layer.id === next.focusId)
          ? next.focusId
          : paintFrom(next.layers, next.paintId),
      showStates: next.showStates !== false,
      showLabels: Boolean(next.showLabels),
      dotScale: typeof next.dotScale === "number" ? next.dotScale : 1,
      pinScale: typeof next.pinScale === "number" ? next.pinScale : 1,
      gap: next.gap === "inside" || next.gap === "outside" ? next.gap : "all",
      asCounties: Boolean(next.asCounties),
      places: next.places && typeof next.places === "object" ? next.places : {},
      selectedFips: null,
    }),
}));

useAtlas.subscribe((state) => {
  if (!state.hydrated) return;
  persist(state);
});

export type { Agg, ClassMode, RampId };
